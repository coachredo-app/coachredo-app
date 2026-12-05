// ============================================================
// Garde Music Admin — adaptateur WebCrypto / JWKS (contrat v3 §2.4, v3.1 §2)
// ============================================================
// Vérification cryptographique locale ES256 uniquement, avec la clé
// publique du JWKS de l'émetteur configuré. Seule requête réseau :
// GET urlJwks. Refus par défaut : toute anomalie donne un motif de refus.
// Ce module ne prouve PAS que la session est active (voir sessionServeur).

import type { ResultatJwt } from './contrat'

type Fetch = (url: string, init?: { method?: string; signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Response>

export type OptionsVerificateurJwt = Readonly<{
  urlJwks: string
  fetch: Fetch
  horlogeMs?: () => number
  delaiMs?: number
  ttlS?: number
  rafraichissementMinS?: number
  alerte?: (code: 'JWKS_CLE_PRIVEE' | 'JWKS_INVALIDE') => void
}>

type EntreeCle = { etat: 'COMPATIBLE'; cle: CryptoKey } | { etat: 'INCOMPATIBLE' } | { etat: 'AMBIGU' }
type Cache = { cles: Map<string, EntreeCle>; chargeAMs: number }

const B64URL = /^[A-Za-z0-9_-]*$/
const CHAMPS_PRIVES = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k']

function decoderB64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!B64URL.test(s) || s.length % 4 === 1) return null
  return new Uint8Array(Buffer.from(s, 'base64url'))
}

function decoderJsonObjet(s: string): Record<string, unknown> | null {
  const octets = decoderB64url(s)
  if (!octets || octets.length === 0) return null
  try {
    const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(octets))
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function kidValide(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 1 && v.length <= 256
}

function estEntierFini(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v)
}

/** Clé compatible au sens du contrat (hors import WebCrypto). */
function formeCompatible(k: Record<string, unknown>): boolean {
  if (k.kty !== 'EC' || k.crv !== 'P-256') return false
  if (k.alg !== undefined && k.alg !== 'ES256') return false
  if (k.use !== undefined && k.use !== 'sig') return false
  if (k.key_ops !== undefined) {
    if (!Array.isArray(k.key_ops) || k.key_ops.length === 0) return false
    if (!k.key_ops.every((o) => o === 'verify')) return false
  }
  if (typeof k.x !== 'string' || typeof k.y !== 'string') return false
  const x = decoderB64url(k.x)
  const y = decoderB64url(k.y)
  return !!x && !!y && x.length === 32 && y.length === 32
}

export function creerVerificateurJwt(options: OptionsVerificateurJwt) {
  const horloge = options.horlogeMs ?? (() => Date.now())
  const delaiMs = options.delaiMs ?? 3000
  const ttlMs = (options.ttlS ?? 600) * 1000
  const rafraichissementMinMs = (options.rafraichissementMinS ?? 60) * 1000
  let cache: Cache | null = null
  let dernierChargementMs = Number.NEGATIVE_INFINITY

  /** Charge et valide le JWKS. Retourne false si indisponible ou invalide (cache alors vidé). */
  async function charger(): Promise<boolean> {
    dernierChargementMs = horloge()
    try {
      const reponse = await options.fetch(options.urlJwks, {
        method: 'GET',
        signal: AbortSignal.timeout(delaiMs),
        headers: { accept: 'application/json' },
      })
      if (reponse.status !== 200) throw new Error('statut')
      const doc: unknown = await reponse.json()
      if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) throw new Error('document')
      const cles = (doc as Record<string, unknown>).keys
      if (!Array.isArray(cles) || cles.length < 1 || cles.length > 10) throw new Error('document')
      if (cles.some((c) => typeof c !== 'object' || c === null || Array.isArray(c))) throw new Error('document')
      const entrees = cles as Record<string, unknown>[]
      if (entrees.some((c) => CHAMPS_PRIVES.some((champ) => champ in c))) {
        options.alerte?.('JWKS_CLE_PRIVEE')
        cache = null
        return false
      }
      const compte = new Map<string, number>()
      for (const c of entrees) if (kidValide(c.kid)) compte.set(c.kid, (compte.get(c.kid) ?? 0) + 1)
      const resultat = new Map<string, EntreeCle>()
      for (const c of entrees) {
        if (!kidValide(c.kid)) continue
        if ((compte.get(c.kid) ?? 0) > 1) {
          resultat.set(c.kid, { etat: 'AMBIGU' })
          continue
        }
        if (!formeCompatible(c)) {
          resultat.set(c.kid, { etat: 'INCOMPATIBLE' })
          continue
        }
        try {
          const cle = await crypto.subtle.importKey(
            'jwk',
            { kty: 'EC', crv: 'P-256', x: c.x as string, y: c.y as string, ext: true },
            { name: 'ECDSA', namedCurve: 'P-256' },
            false,
            ['verify'],
          )
          resultat.set(c.kid, { etat: 'COMPATIBLE', cle })
        } catch {
          resultat.set(c.kid, { etat: 'INCOMPATIBLE' })
        }
      }
      cache = { cles: resultat, chargeAMs: dernierChargementMs }
      return true
    } catch {
      options.alerte?.('JWKS_INVALIDE')
      cache = null
      return false
    }
  }

  async function verifierJwt(jeton: string, maintenantS: number): Promise<ResultatJwt> {
    const segments = jeton.split('.')
    if (segments.length !== 3) return { ok: false, motif: 'JETON_MALFORME' }
    const entete = decoderJsonObjet(segments[0])
    const contenu = decoderJsonObjet(segments[1])
    const signature = decoderB64url(segments[2])
    if (!entete || !contenu || !signature) return { ok: false, motif: 'JETON_MALFORME' }
    if (entete.typ !== undefined && entete.typ !== 'JWT') return { ok: false, motif: 'JETON_MALFORME' }
    if (entete.crit !== undefined) return { ok: false, motif: 'JETON_MALFORME' }
    // Algorithme refusé AVANT toute recherche de clé (aucune requête JWKS).
    if (entete.alg !== 'ES256') return { ok: false, motif: 'ALGORITHME_REFUSE' }
    if (!kidValide(entete.kid)) return { ok: false, motif: 'SIGNATURE_INVALIDE' }
    const kid = entete.kid

    // Cache absent ou expiré : chargement obligatoire ; échec = indisponible (aucun cache périmé).
    if (!cache || horloge() - cache.chargeAMs >= ttlMs) {
      if (!(await charger())) return { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' }
    }
    let entree = cache?.cles.get(kid)
    // kid inconnu : un rafraîchissement forcé, au plus une fois par fenêtre.
    if (!entree && horloge() - dernierChargementMs >= rafraichissementMinMs) {
      if (!(await charger())) return { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' }
      entree = cache?.cles.get(kid)
    }
    if (!entree || entree.etat !== 'COMPATIBLE') return { ok: false, motif: 'SIGNATURE_INVALIDE' }
    if (signature.length !== 64) return { ok: false, motif: 'SIGNATURE_INVALIDE' }

    const valide = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      entree.cle,
      signature,
      new TextEncoder().encode(segments[0] + '.' + segments[1]),
    )
    if (!valide) return { ok: false, motif: 'SIGNATURE_INVALIDE' }

    if (!estEntierFini(contenu.exp)) return { ok: false, motif: 'JETON_MALFORME' }
    if (contenu.exp <= maintenantS) return { ok: false, motif: 'JETON_EXPIRE' }
    for (const champ of ['iat', 'nbf'] as const) {
      const v = contenu[champ]
      if (v !== undefined && (!estEntierFini(v) || v > maintenantS + 5)) return { ok: false, motif: 'JETON_MALFORME' }
    }
    return { ok: true, claims: Object.freeze({ ...contenu }) }
  }

  /** Vide le cache JWKS (réserve R2 : rejet par le serveur d'un jeton localement valide). */
  function purgerCache(): void {
    cache = null
    dernierChargementMs = Number.NEGATIVE_INFINITY
  }

  return { verifierJwt, purgerCache }
}
