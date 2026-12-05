// ============================================================
// Garde Music Admin — configuration (contrat v3 §2.2)
// ============================================================
// Source autoritative du rôle : variable serveur MUSIC_ADMIN_USER_ID
// (identifiant UUID), jamais l'adresse e-mail. Émetteur : variable
// MUSIC_AUTH_EMETTEUR, comparée à l'égalité stricte avec `iss`.

import type { ConfigurationGarde } from './contrat'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function estUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v)
}

function emetteurValide(v: unknown): v is string {
  if (typeof v !== 'string' || v.length === 0 || v.length > 512 || v.endsWith('/')) return false
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'))
  } catch {
    return false
  }
}

/** Construit la configuration à partir de valeurs serveur ; null si invalide (refus CONFIG_INVALIDE). */
export function construireConfiguration(valeurs: {
  MUSIC_ADMIN_USER_ID?: string
  MUSIC_AUTH_EMETTEUR?: string
}): ConfigurationGarde | null {
  const adminUserId = valeurs.MUSIC_ADMIN_USER_ID
  const emetteur = valeurs.MUSIC_AUTH_EMETTEUR
  if (!estUuid(adminUserId) || !emetteurValide(emetteur)) return null
  return Object.freeze({
    adminUserId: adminUserId.toLowerCase(),
    emetteur,
    urlJwks: emetteur + '/.well-known/jwks.json',
    audience: 'authenticated',
    algorithme: 'ES256',
    fenetreTotpS: 300,
    toleranceFuturS: 5,
    delaiDependanceMs: 3000,
    ttlJwksS: 600,
    rafraichissementMinS: 60,
  } as const)
}

/** Vérifie qu'une configuration reçue respecte exactement le contrat. */
export function configurationValide(c: unknown): c is ConfigurationGarde {
  if (typeof c !== 'object' || c === null) return false
  const k = c as Record<string, unknown>
  return (
    estUuid(k.adminUserId) &&
    emetteurValide(k.emetteur) &&
    k.urlJwks === String(k.emetteur) + '/.well-known/jwks.json' &&
    k.audience === 'authenticated' &&
    k.algorithme === 'ES256' &&
    k.fenetreTotpS === 300 &&
    k.toleranceFuturS === 5 &&
    k.delaiDependanceMs === 3000 &&
    k.ttlJwksS === 600 &&
    k.rafraichissementMinS === 60
  )
}
