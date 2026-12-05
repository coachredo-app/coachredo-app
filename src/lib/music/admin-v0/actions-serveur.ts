// ============================================================
// Music Admin Web V0 — logique des Server Actions (D2)
// ============================================================
// Module SANS dépendance Next : reçoit les champs du formulaire et un
// fournisseur de contexte (garde admin incluse), renvoie un EtatAction.
// Testable hors ligne. Le fichier Next `actions.ts` ne fait que l'appeler.
//
// Ordre IMMUABLE pour chaque action :
//   1. référence normalisée, puis contexte(action, référence) : arrêt d'urgence +
//      garde AAL2 P3 de l'action (récence TOTP ≤ 300 s) ; refus → aucun appel ;
//   2. verrou (action, référence) contre les doubles soumissions ;
//   3. opération V0 (validation des entrées avant tout appel SQL) ;
//   4. EtatAction : message expurgé ; lien rendu une seule fois.

import type { Contexte } from './operations'
import * as op from './operations'
import type { EtatAction } from './types'
import { messageErreur } from './erreurs'
import { normaliserReference } from './validation'
import { Verrous } from './verrou'

/** Actions sensibles de la garde P3 (contrat v3), une par opération d'écriture. */
export type ActionGardee = 'CONFIRMER' | 'REGENERER' | 'REVOQUER' | 'ANNULER' | 'BRIEF_ENREGISTRER' | 'BRIEF_ENVOYER'

/** Contexte autorisé, ou refus (avec besoin éventuel d'une nouvelle vérification TOTP). */
export type FournisseurContexte = (action: ActionGardee, reference: string) => Promise<
  { ok: true; ctx: Contexte } | { ok: false; reauthentification: boolean }
>

const refus = (code: string): EtatAction => ({ ok: false, message: messageErreur(code) })
const champ = (f: FormData, nom: string): string | undefined => {
  const v = f.get(nom)
  return typeof v === 'string' ? v : undefined
}

export function creerActions(contexte: FournisseurContexte, verrous: Verrous = new Verrous()) {
  async function executer(action: string, garde: ActionGardee, f: FormData, corps: (ctx: Contexte, reference: string) => Promise<EtatAction>): Promise<EtatAction> {
    const reference = normaliserReference(champ(f, 'reference'))
    if (!reference) return refus('REFERENCE_INVALIDE')
    const acces = await contexte(garde, reference)
    if (!acces.ok) return acces.reauthentification ? { ...refus('VERIFICATION_TOTP_REQUISE'), reauth: true } : refus('ACCES_REFUSE')
    return verrous.sous(action + ':' + reference, () => corps(acces.ctx, reference), () => refus('OPERATION_EN_COURS'))
  }

  return {
    async confirmerPaiement(_: EtatAction, f: FormData): Promise<EtatAction> {
      return executer('confirmer', 'CONFIRMER', f, async (ctx, reference) => {
        const r = await op.confirmerPaiement(ctx, { reference, refWave: champ(f, 'ref_wave'), confirmation: champ(f, 'confirmation') })
        return r.ok
          ? { ok: true, message: 'Paiement confirmé. Transmettez ce lien privé du questionnaire au client maintenant : il ne sera plus affiché.', lien: r.valeur.lien, expireLe: r.valeur.expire_le }
          : { ok: false, message: r.message }
      })
    },

    async regenererLien(_: EtatAction, f: FormData): Promise<EtatAction> {
      return executer('lien', 'REGENERER', f, async (ctx, reference) => {
        if (champ(f, 'confirmation') !== 'on') return refus('CONFIRMATION_REQUISE')
        const r = await op.regenererLien(ctx, { reference })
        return r.ok
          ? { ok: true, message: 'Nouveau lien généré. L’ancien lien ne fonctionne plus. Transmettez celui-ci maintenant : il ne sera plus affiché.', lien: r.valeur.lien, expireLe: r.valeur.expire_le }
          : { ok: false, message: r.message }
      })
    },

    async revoquerLien(_: EtatAction, f: FormData): Promise<EtatAction> {
      return executer('lien', 'REVOQUER', f, async (ctx, reference) => {
        const r = await op.revoquerLien(ctx, { reference, confirmation: champ(f, 'confirmation') })
        return r.ok ? { ok: true, message: 'Lien révoqué : le client ne peut plus ouvrir le questionnaire.', lienInvalide: 'questionnaire' } : { ok: false, message: r.message }
      })
    },

    async annulerCommande(_: EtatAction, f: FormData): Promise<EtatAction> {
      return executer('annuler', 'ANNULER', f, async (ctx, reference) => {
        const r = await op.annulerCommande(ctx, { reference, motif: champ(f, 'motif'), confirmation: champ(f, 'confirmation') })
        return r.ok ? { ok: true, message: 'Commande annulée.', lienInvalide: 'questionnaire' } : { ok: false, message: r.message }
      })
    },

    async enregistrerResume(_: EtatAction, f: FormData): Promise<EtatAction> {
      return executer('resume', 'BRIEF_ENREGISTRER', f, async (ctx, reference) => {
        const champs: Record<string, unknown> = {}
        for (const [k, v] of f.entries()) if (k.startsWith('section_')) champs[k.slice('section_'.length)] = v
        const r = await op.enregistrerBrief(ctx, { reference, champs })
        if (r.ok) return { ok: true, message: 'Version ' + r.valeur.version + ' enregistrée (brouillon interne, non envoyée au client).', version: r.valeur.version }
        const erreurs = 'erreurs' in r ? r.erreurs.map((e) => e.titre + ' : ' + (e.code === 'requis' ? 'obligatoire' : e.code === 'longueur' ? 'trop longue' : 'format invalide')) : undefined
        return { ok: false, message: r.message, ...(erreurs ? { erreurs } : {}) }
      })
    },

    async envoyerResume(_: EtatAction, f: FormData): Promise<EtatAction> {
      return executer('resume', 'BRIEF_ENVOYER', f, async (ctx, reference) => {
        const r = await op.envoyerBrief(ctx, { reference, confirmation: champ(f, 'confirmation') })
        return r.ok
          ? { ok: true, message: (r.valeur.reenvoi ? 'Résumé renvoyé' : 'Résumé envoyé') + ' (version ' + r.valeur.version + '). Transmettez ce lien privé au client maintenant : il ne sera plus affiché ; tout lien précédent ne fonctionne plus.', lien: r.valeur.lien, expireLe: r.valeur.expire_le, version: r.valeur.version }
          : { ok: false, message: r.message }
      })
    },
  }
}

/** Recherche : renvoie la référence normalisée (la redirection est faite par Next), ou un refus. */
export function referenceRecherchee(f: FormData): { ok: true; reference: string } | { ok: false; etat: EtatAction } {
  const reference = normaliserReference(champ(f, 'reference'))
  return reference ? { ok: true, reference } : { ok: false, etat: refus('REFERENCE_INVALIDE') }
}
