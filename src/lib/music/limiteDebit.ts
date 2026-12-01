// ============================================================
// Music V0 — limitation de débit de POST /api/music/commandes (MUSIC-LAUNCH-08)
// ============================================================
// Fonctions pures (aucun réseau). Le comptage partagé et atomique est fait en base
// (RPC music_limite_debit_verifier) : jamais de compteur en mémoire locale.

/** 5 requêtes par 600 secondes et par adresse IP (arbitrage QG APP 5, MUSIC-LAUNCH-08). */
export const LIMITE_COMMANDES = 5
export const FENETRE_COMMANDES_S = 600
/** Délai maximal d'attente du stockage partagé avant de répondre « indisponible ». */
export const DELAI_LIMITE_MS = 2000
/** Délai suggéré au client quand le stockage est indisponible. */
export const REESSAYER_SI_INDISPONIBLE_S = 60

export type ResultatLimite =
  | { autorise: true }
  | { autorise: false; reessayerDans: number }
  | { indisponible: true }

const RE_IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const RE_IPV6 = /^[0-9a-f:]{2,39}$/i

/**
 * Adresse du client, lue UNIQUEMENT dans `x-forwarded-for`, que Vercel réécrit pour empêcher l'usurpation
 * (documentation Vercel « Request headers »). Première valeur seulement, syntaxe IPv4 / IPv6 stricte.
 * Valeur absente ou invalide → null : la base la regroupe sous une clé unique, jamais exemptée de limitation.
 * `x-real-ip` et `x-vercel-forwarded-for` ne sont pas utilisés (aucune garantie documentée contre l'usurpation).
 */
export function adresseClient(enTetes: { get(nom: string): string | null }): string | null {
  const brut = enTetes.get('x-forwarded-for')
  if (!brut) return null
  const premiere = brut.split(',')[0].trim()
  if (RE_IPV4.test(premiere)) return premiere
  if (RE_IPV6.test(premiere) && premiere.includes(':')) return premiere.toLowerCase()
  return null
}
