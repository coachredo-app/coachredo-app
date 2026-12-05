// ============================================================
// Music Admin Web V0 — appels aux fonctions SQL V0 existantes (D1)
// ============================================================
// SERVEUR UNIQUEMENT. Chaque opération :
//   1. valide ses entrées (aucun appel si elles sont invalides) ;
//   2. appelle UNE fonction SQL V0 existante, avec sa signature exacte
//      (migrations 020 et 022 ; droits : service_role seulement) ;
//   3. traduit le résultat en code connu + message lisible ;
//   4. journalise au plus { action, référence, code } : jamais de donnée
//      personnelle, de référence Wave, de motif, de lien ni de jeton.
// Le client est injecté (createServiceClient() après la garde admin, ou un
// faux client en test). Aucune lecture directe de table.

import type { ActionAdmin, ClientRpc, EvenementJournal, QuestionnaireAdmin, Resultat, Suivi } from './types'
import { codeSur, messageErreur, statutAffichable } from './erreurs'
import { normaliserReference, verifierMotif, verifierRefWave, confirmationCochee } from './validation'
import { baseLiens, empreinteJeton, genererJeton, lienQuestionnaire, lienResume, type SourceAlea } from './lien'
import { analyserFormulaire, type ErreurSection } from './brief'

export interface Contexte {
  client: ClientRpc
  /** Base des liens (MUSIC_BASE_URL), validée par baseLiens. */
  base?: string
  /** Source d'aléa injectable (tests) ; crypto.randomBytes par défaut. */
  alea?: SourceAlea
  /** Journal serveur minimal (facultatif). */
  journal?: (e: EvenementJournal) => void
}

type Obj = Record<string, unknown>
const estObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function echec<T>(code: string, extra: { statut?: unknown; champ?: unknown } = {}): Resultat<T> {
  const c = codeSur(code)
  const statut = c === 'STATUT_INCOMPATIBLE' ? statutAffichable(extra.statut) : undefined
  const champ = c === 'CONTENU_INVALIDE' && typeof extra.champ === 'string' && /^[a-z_]+(:[a-z]+)?$/.test(extra.champ) ? extra.champ : undefined
  return { ok: false, code: c, message: messageErreur(c, extra.statut), ...(statut ? { statut } : {}), ...(champ ? { champ } : {}) }
}

/** Prépare un lien privé AVANT tout appel SQL : base validée et jeton généré, sinon aucun appel. */
function preparerJeton(ctx: Contexte): { ok: true; base: string; jeton: string } | { ok: false } {
  try {
    return { ok: true, base: baseLiens(ctx.base), jeton: genererJeton(ctx.alea) }
  } catch {
    return { ok: false }
  }
}

function noter(ctx: Contexte, action: ActionAdmin, reference: string, resultat: string): void {
  try { ctx.journal?.({ action, reference, resultat }) } catch { /* le journal ne bloque jamais l'opération */ }
}

/** Appel SQL protégé : toute exception ou erreur technique devient ERREUR_TECHNIQUE (rien de brut). */
async function appeler(ctx: Contexte, nom: string, params: Obj): Promise<{ ok: true; data: Obj } | { ok: false; res: Resultat<never> }> {
  let rep: { data: unknown; error: unknown }
  try {
    rep = await ctx.client.rpc(nom, params)
  } catch {
    return { ok: false, res: echec('ERREUR_TECHNIQUE') }
  }
  if (rep.error) return { ok: false, res: echec('ERREUR_TECHNIQUE') }
  if (!estObj(rep.data)) return { ok: false, res: echec('REPONSE_INATTENDUE') }
  if (typeof rep.data.error === 'string') return { ok: false, res: echec(rep.data.error, { statut: rep.data.statut, champ: rep.data.champ }) }
  return { ok: true, data: rep.data }
}

function finir<T>(ctx: Contexte, action: ActionAdmin, reference: string, r: Resultat<T>): Resultat<T> {
  noter(ctx, action, reference, r.ok ? 'ok' : r.code)
  return r
}

const dateOuNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)

// ── 2 + 3. Paiement et lien du questionnaire (020) ──

export interface LienPrive { lien: string; expire_le: string | null }

/** music_confirmer_paiement(p_reference text, p_ref_wave text, p_empreinte text). */
export async function confirmerPaiement(ctx: Contexte, entree: { reference: unknown; refWave: unknown; confirmation: unknown }): Promise<Resultat<LienPrive>> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  if (!confirmationCochee(entree.confirmation)) return finir(ctx, 'confirmer_paiement', reference, echec('CONFIRMATION_REQUISE'))
  const w = verifierRefWave(entree.refWave)
  if (!w.ok) return finir(ctx, 'confirmer_paiement', reference, echec(w.code))
  const p = preparerJeton(ctx)
  if (!p.ok) return finir(ctx, 'confirmer_paiement', reference, echec('ERREUR_TECHNIQUE'))
  const r = await appeler(ctx, 'music_confirmer_paiement', { p_reference: reference, p_ref_wave: w.valeur, p_empreinte: empreinteJeton(p.jeton) })
  if (!r.ok) return finir(ctx, 'confirmer_paiement', reference, r.res)
  return finir(ctx, 'confirmer_paiement', reference, { ok: true, valeur: { lien: lienQuestionnaire(p.base, p.jeton), expire_le: dateOuNull(r.data.expire_le) } })
}

/** music_regenerer_lien_questionnaire(p_reference text, p_empreinte text). */
export async function regenererLien(ctx: Contexte, entree: { reference: unknown }): Promise<Resultat<LienPrive>> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  const p = preparerJeton(ctx)
  if (!p.ok) return finir(ctx, 'regenerer_lien', reference, echec('ERREUR_TECHNIQUE'))
  const r = await appeler(ctx, 'music_regenerer_lien_questionnaire', { p_reference: reference, p_empreinte: empreinteJeton(p.jeton) })
  if (!r.ok) return finir(ctx, 'regenerer_lien', reference, r.res)
  return finir(ctx, 'regenerer_lien', reference, { ok: true, valeur: { lien: lienQuestionnaire(p.base, p.jeton), expire_le: dateOuNull(r.data.expire_le) } })
}

/** music_revoquer_lien_questionnaire(p_reference text). */
export async function revoquerLien(ctx: Contexte, entree: { reference: unknown; confirmation: unknown }): Promise<Resultat<true>> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  if (!confirmationCochee(entree.confirmation)) return finir(ctx, 'revoquer_lien', reference, echec('CONFIRMATION_REQUISE'))
  const r = await appeler(ctx, 'music_revoquer_lien_questionnaire', { p_reference: reference })
  return finir(ctx, 'revoquer_lien', reference, r.ok ? { ok: true, valeur: true } : r.res)
}

/** music_annuler_commande(p_reference text, p_motif text default null) — EN_ATTENTE_PAIEMENT ou PAYÉE seulement (règle SQL). */
export async function annulerCommande(ctx: Contexte, entree: { reference: unknown; motif: unknown; confirmation: unknown }): Promise<Resultat<true>> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  if (!confirmationCochee(entree.confirmation)) return finir(ctx, 'annuler_commande', reference, echec('CONFIRMATION_REQUISE'))
  const m = verifierMotif(entree.motif)
  if (!m.ok) return finir(ctx, 'annuler_commande', reference, echec(m.code))
  const r = await appeler(ctx, 'music_annuler_commande', { p_reference: reference, p_motif: m.valeur })
  return finir(ctx, 'annuler_commande', reference, r.ok ? { ok: true, valeur: true } : r.res)
}

// ── 1 + 4 à 7. Consultation, questionnaire, résumé (022) ──

/** music_admin_questionnaire(p_reference text). */
export async function lireQuestionnaire(ctx: Contexte, entree: { reference: unknown }): Promise<Resultat<QuestionnaireAdmin>> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  const r = await appeler(ctx, 'music_admin_questionnaire', { p_reference: reference })
  if (!r.ok) return finir(ctx, 'lire_questionnaire', reference, r.res)
  const d = r.data
  if (d.reference !== reference || !estObj(d.responses)) return finir(ctx, 'lire_questionnaire', reference, echec('REPONSE_INATTENDUE'))
  return finir(ctx, 'lire_questionnaire', reference, { ok: true, valeur: d as unknown as QuestionnaireAdmin })
}

/** music_admin_brief_suivi(p_reference text). */
export async function lireSuivi(ctx: Contexte, entree: { reference: unknown }): Promise<Resultat<Suivi>> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  const r = await appeler(ctx, 'music_admin_brief_suivi', { p_reference: reference })
  if (!r.ok) return finir(ctx, 'lire_suivi', reference, r.res)
  const d = r.data
  if (d.reference !== reference || typeof d.statut !== 'string') return finir(ctx, 'lire_suivi', reference, echec('REPONSE_INATTENDUE'))
  const suivi: Suivi = {
    reference, statut: d.statut, paye_le: dateOuNull(d.paye_le), questionnaire_envoye_le: dateOuNull(d.questionnaire_envoye_le),
    brief: estObj(d.brief) ? (d.brief as unknown as Suivi['brief']) : null,
    versions: Array.isArray(d.versions) ? (d.versions as Suivi['versions']) : [],
    nature: d.nature === 'commerciale' || d.nature === 'recette' ? d.nature : null,
    paiement_nature: d.paiement_nature === 'reel' || d.paiement_nature === 'simule' ? d.paiement_nature : null,
    vente_reelle: typeof d.vente_reelle === 'boolean' ? d.vente_reelle : null,
    encaissement_ouvert: typeof d.encaissement_ouvert === 'boolean' ? d.encaissement_ouvert : null,
  }
  return finir(ctx, 'lire_suivi', reference, { ok: true, valeur: suivi })
}

export type ResultatEnregistrement = Resultat<{ version: number }> | { ok: false; code: 'RESUME_INVALIDE'; message: string; erreurs: ErreurSection[] }

/**
 * music_admin_brief_enregistrer(p_reference text, p_contenu jsonb).
 * Règle SQL : brouillon non envoyé → même version remplacée ; version déjà
 * envoyée → nouvelle version (historique conservé dans music_brief_versions).
 */
export async function enregistrerBrief(ctx: Contexte, entree: { reference: unknown; champs: Record<string, unknown> }): Promise<ResultatEnregistrement> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  const a = analyserFormulaire(entree.champs ?? {})
  if (!a.ok) {
    noter(ctx, 'enregistrer_brief', reference, 'RESUME_INVALIDE')
    return { ok: false, code: 'RESUME_INVALIDE', message: messageErreur('RESUME_INVALIDE'), erreurs: a.erreurs }
  }
  const r = await appeler(ctx, 'music_admin_brief_enregistrer', { p_reference: reference, p_contenu: a.contenu })
  if (!r.ok) return finir(ctx, 'enregistrer_brief', reference, r.res)
  if (typeof r.data.version !== 'number') return finir(ctx, 'enregistrer_brief', reference, echec('REPONSE_INATTENDUE'))
  return finir(ctx, 'enregistrer_brief', reference, { ok: true, valeur: { version: r.data.version } })
}

export interface EnvoiResume { lien: string; version: number; expire_le: string | null; reenvoi: boolean }

/** music_admin_brief_envoyer(p_reference text, p_empreinte text). */
export async function envoyerBrief(ctx: Contexte, entree: { reference: unknown; confirmation: unknown }): Promise<Resultat<EnvoiResume>> {
  const reference = normaliserReference(entree.reference)
  if (!reference) return echec('REFERENCE_INVALIDE')
  if (!confirmationCochee(entree.confirmation)) return finir(ctx, 'envoyer_brief', reference, echec('CONFIRMATION_REQUISE'))
  const p = preparerJeton(ctx)
  if (!p.ok) return finir(ctx, 'envoyer_brief', reference, echec('ERREUR_TECHNIQUE'))
  const r = await appeler(ctx, 'music_admin_brief_envoyer', { p_reference: reference, p_empreinte: empreinteJeton(p.jeton) })
  if (!r.ok) return finir(ctx, 'envoyer_brief', reference, r.res)
  // La base a enregistré l'envoi : le lien est rendu même si un champ annexe manque (version inconnue → 0, signalée à l'écran).
  return finir(ctx, 'envoyer_brief', reference, {
    ok: true,
    valeur: { lien: lienResume(p.base, p.jeton), version: typeof r.data.version === 'number' ? r.data.version : 0, expire_le: dateOuNull(r.data.expire_le), reenvoi: r.data.reenvoi === true },
  })
}
