'use server'

// ============================================================
// /admin/mfa — Server Actions d'inscription/vérification TOTP
// (mission QG APP-ADMIN-AAL2-01)
// ============================================================
// Gardées par `requireAdminAuthentifie()` (AAL-agnostique, volontaire :
// ce parcours EST le moyen d'atteindre AAL2, il doit rester accessible
// à un admin encore AAL1 — jamais `requireAdminAal2()` ici, qui
// provoquerait une boucle de redirection). Réutilise exclusivement
// `supabase.auth.mfa.*` (Supabase Auth déjà en place) — aucun second
// système d'authentification, aucune donnée TOTP persistée par ce
// dépôt (le secret/QR ne transitent jamais par une table applicative).
//
// Discipline de confidentialité (mission : « ne pas exposer de secrets
// ou de données TOTP dans les logs ») — reprise du commentaire du SDK
// Supabase lui-même (« Avoid logging this value to the console ») :
// AUCUN `console.*` n'apparaît dans ce fichier, et aucune erreur
// capturée n'inclut jamais `code`, `secret`, `qr_code` ou `uri` dans
// son message — uniquement un libellé générique, fixe, indépendant de
// la cause technique réelle.

import { headers } from 'next/headers'
import { requireAdminAuthentifie } from '@/lib/admin'
import { createServiceClient } from '@/lib/supabase/server'
import { creerLimiteTotp } from '@/lib/music/admin/limiteTotp'
import { adresseClient } from '@/lib/music/limiteDebit'
import { LIMITE_MFA_IP, FENETRE_MFA_IP_S, cleMfaIp } from '@/lib/music/limiteDebitMfa'

const MESSAGE_GENERIQUE = 'Une erreur est survenue. Réessaie, ou reconnecte-toi si le problème persiste.'

export type DemarrerInscriptionTotpResultat =
  | { readonly ok: true; readonly factorId: string; readonly qrCode: string; readonly secret: string }
  | { readonly ok: false; readonly erreur: string }

/**
 * Démarre (ou reprend) l'inscription TOTP pour l'admin authentifié.
 * Si un facteur TOTP déjà VÉRIFIÉ existe, refuse explicitement — cette
 * action ne sert jamais à ajouter un second facteur, et la page ne
 * doit normalement jamais l'appeler dans ce cas (garde redondante,
 * jamais la seule ligne de défense). Si un facteur NON vérifié existe
 * (inscription précédemment abandonnée), il est désinscrit avant d'en
 * créer un nouveau — Supabase ne permet pas de récupérer une seconde
 * fois le secret/QR d'un enroll() déjà consommé, repartir à neuf est
 * le seul chemin sûr.
 */
export async function demarrerInscriptionTotpAction(): Promise<DemarrerInscriptionTotpResultat> {
  const garde = await requireAdminAuthentifie()
  if (!garde.ok) {
    return { ok: false, erreur: MESSAGE_GENERIQUE }
  }

  const { data: facteurs } = await garde.supabase.auth.mfa.listFactors()
  const tousTotp = (facteurs?.all ?? []).filter(f => f.factor_type === 'totp')

  if (tousTotp.some(f => f.status === 'verified')) {
    return { ok: false, erreur: 'Une authentification à deux facteurs est déjà active sur ce compte.' }
  }

  for (const stale of tousTotp.filter(f => f.status === 'unverified')) {
    await garde.supabase.auth.mfa.unenroll({ factorId: stale.id })
  }

  const { data, error } = await garde.supabase.auth.mfa.enroll({ factorType: 'totp' })
  if (error || !data) {
    return { ok: false, erreur: MESSAGE_GENERIQUE }
  }

  return { ok: true, factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
}

export type VerifierCodeTotpResultat =
  | { readonly ok: true }
  | { readonly ok: false; readonly erreur: string }

const CODE_TOTP_REGEX = /^[0-9]{6}$/

/**
 * Vérifie un code TOTP à 6 chiffres contre le facteur indiqué — sert
 * À LA FOIS à finaliser une inscription (facteur encore non vérifié,
 * devient vérifié ET fait passer la session en AAL2 au premier succès)
 * ET à une reprise de session (facteur déjà vérifié d'une session
 * antérieure, simple step-up vers AAL2 pour la session courante) :
 * `challengeAndVerify` traite les deux cas de façon identique côté
 * Supabase, aucune branche différente n'est nécessaire ici.
 *
 * `factorId` n'est jamais une donnée sensible en elle-même (un
 * identifiant d'enregistrement, pas un secret) — mais reste toujours
 * revérifié côté Supabase (le facteur doit appartenir à la session
 * authentifiée courante) : aucune confiance accordée à une valeur
 * simplement transmise par le client au-delà de ce que Supabase
 * valide lui-même.
 */
export async function verifierCodeTotpAction(factorId: string, code: string): Promise<VerifierCodeTotpResultat> {
  const garde = await requireAdminAuthentifie()
  if (!garde.ok) {
    return { ok: false, erreur: MESSAGE_GENERIQUE }
  }

  if (typeof factorId !== 'string' || factorId.length === 0 || !CODE_TOTP_REGEX.test(code)) {
    return { ok: false, erreur: 'Code invalide — saisis les 6 chiffres affichés par ton application d\'authentification.' }
  }

  // N7 (ADMIN-02) : limitation des tentatives AVANT tout envoi du code à Supabase Auth.
  // Plafonds par administrateur INCHANGÉS (5/15 min, 50/24 h — limiteTotp.ts, non modifié).
  const appelerRpc = async (nom: string, params: Record<string, unknown>) => await createServiceClient().rpc(nom, params)
  const limite = await creerLimiteTotp(appelerRpc)(garde.adminUserId)
  if (!limite.autorise) {
    const minutes = limite.reessayerDansS ? Math.ceil(limite.reessayerDansS / 60) : null
    return {
      ok: false,
      erreur: minutes
        ? `Trop de tentatives. Réessaie dans ${minutes} minute${minutes > 1 ? 's' : ''}.`
        : 'Vérification momentanément indisponible. Réessaie plus tard.',
    }
  }

  // N7 — couche complémentaire PAR IP (mission QG APP-ADMIN-B1-P3-N7-01, additive
  // uniquement, ne remplace jamais le plafond par administrateur ci-dessus).
  const adresse = adresseClient(await headers())
  const limiteIp = await appelerRpc('music_limite_debit_verifier', { p_adresse: cleMfaIp(adresse), p_limite: LIMITE_MFA_IP, p_fenetre_s: FENETRE_MFA_IP_S })
  const dIp = limiteIp.data as { autorise?: unknown } | null
  if (limiteIp.error || !dIp || dIp.autorise !== true) {
    return { ok: false, erreur: 'Vérification momentanément indisponible. Réessaie plus tard.' }
  }

  const { error } = await garde.supabase.auth.mfa.challengeAndVerify({ factorId, code })
  if (error) {
    return { ok: false, erreur: 'Code invalide ou expiré. Réessaie avec le code actuel de ton application d\'authentification.' }
  }

  return { ok: true }
}
