// ============================================================
// Music Admin Web V0 — jetons et liens privés (D1)
// ============================================================
// SERVEUR UNIQUEMENT (node:crypto). Même règle que scripts/music-v0/admin.mjs
// et src/lib/music/jeton.ts (D-058) : 32 octets aléatoires cryptographiques,
// base64url (43 caractères) ; seule l'empreinte SHA-256 est envoyée à la base.
// Le lien complet n'est renvoyé qu'une fois à l'opérateur : jamais journalisé,
// jamais placé dans une URL de page, jamais mis en cache.

import { randomBytes } from 'node:crypto'
import { empreinteJeton, jetonBienForme } from '../jeton'

export const OCTETS_JETON = 32
export const BASE_PAR_DEFAUT = 'https://www.coachredo.app'

export type SourceAlea = (n: number) => Buffer

export function genererJeton(source: SourceAlea = randomBytes): string {
  const octets = source(OCTETS_JETON)
  if (!Buffer.isBuffer(octets) || octets.length < OCTETS_JETON) throw new Error('ALEA_INSUFFISANT')
  const jeton = octets.subarray(0, OCTETS_JETON).toString('base64url')
  if (!jetonBienForme(jeton)) throw new Error('JETON_MAL_FORME')
  return jeton
}

export { empreinteJeton }

/**
 * Base des liens : https obligatoire, sauf http://localhost ou http://127.0.0.1
 * (banc local). Sans chemin, paramètre ni fragment. Valeur invalide → base par défaut refusée
 * explicitement (exception) : on ne fabrique jamais un lien vers un hôte inattendu.
 */
export function baseLiens(valeur: string | undefined): string {
  const v = (valeur ?? BASE_PAR_DEFAUT).trim().replace(/\/+$/, '')
  let u: URL
  try { u = new URL(v) } catch { throw new Error('BASE_LIEN_INVALIDE') }
  const local = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
  if (!(u.protocol === 'https:' || local)) throw new Error('BASE_LIEN_INVALIDE')
  if ((u.pathname !== '/' && u.pathname !== '') || u.search || u.hash || u.username || u.password) throw new Error('BASE_LIEN_INVALIDE')
  return u.origin
}

/** Lien du questionnaire : le jeton est dans le fragment (#t=), jamais envoyé au serveur par le navigateur. */
export function lienQuestionnaire(base: string | undefined, jeton: string): string {
  return baseLiens(base) + '/fr/music/questionnaire#t=' + jeton
}

/** Lien du résumé (brief) à valider par le client. */
export function lienResume(base: string | undefined, jeton: string): string {
  return baseLiens(base) + '/fr/music/resume#t=' + jeton
}
