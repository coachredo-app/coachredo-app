// ============================================================
// Music Admin — limitation de débit complémentaire PAR IP (N7)
// ============================================================
// CORRECTION DU 23/12 (C-3, revue indépendante) : la limitation PAR ADMINISTRATEUR
// (5/15 min ET 50/24 h) existe déjà, pleinement conçue et qualifiée sur cette branche
// (`music/admin-web-v1-production`, commit `23b9ae0`, `src/lib/music/admin/limiteTotp.ts`,
// matrice B1/P3 C2-12/C2-13, test T-1). Ce fichier ne la duplique PAS — il fournit
// UNIQUEMENT la couche complémentaire PAR IP, additive, jamais un remplacement des
// deux fenêtres déjà qualifiées. Intégration réelle : `src/app/[locale]/(platform)/
// admin/mfa/actions.ts`, qui appelle TOUJOURS `creerLimiteTotp` (plafond administrateur)
// avant la clé `cleMfaIp` de ce fichier — aucun fichier `server/limiteDebitMfa.ts`
// séparé n'existe dans ce candidat (orchestration inline dans `actions.ts`).
//
// Réutilise le même RPC music_limite_debit_verifier. Clé préfixée `b1-mfa-ip:`,
// isolée de `mfa-totp:` (limiteTotp.ts) ET de l'adresse IP brute (compteur commercial).

/** 5 tentatives par 300 secondes, par adresse IP — couche complémentaire, PAS un plafond
 *  de remplacement (le plafond par administrateur reste celui de `limiteTotp.ts`). */
export const LIMITE_MFA_IP = 5
export const FENETRE_MFA_IP_S = 300
export const DELAI_LIMITE_MFA_MS = 2000

export type ResultatLimiteMfa =
  | { autorise: true }
  | { autorise: false; reessayerDans: number }
  | { indisponible: true }

/**
 * Clé de limitation par IP — réutilise la même adresse que `adresseClient` (lecture
 * `x-forwarded-for`, réécrit par Vercel, cf. `limiteDebit.ts`). `null` regroupé sous une
 * clé unique, jamais exempté de limitation. Isolée par le préfixe `b1-mfa-ip:`.
 */
export function cleMfaIp(adresse: string | null): string {
  return `b1-mfa-ip:${adresse ?? 'inconnue'}`
}
