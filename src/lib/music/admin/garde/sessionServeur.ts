// ============================================================
// Garde Music Admin — adaptateur de session (contrat v3 §2.5, v3.1 R2)
// ============================================================
// Seule source de preuve de session active : le serveur Supabase Auth,
// interrogé par GET /auth/v1/user avec le jeton (clé publique anon,
// aucune persistance, aucun renouvellement, aucun cookie).
// Garantie démontrée sur banc local (Auth v2.197.0) ; INCONNUE sur
// l'hébergé tant que le relevé n'est pas fait.

import { createClient } from '@supabase/supabase-js'
import type { ResultatSession } from './contrat'

type Fetch = typeof fetch

export type OptionsVerificateurSession = Readonly<{
  urlProjet: string
  cleAnon: string
  fetch?: Fetch
  delaiMs?: number
  horlogeMs?: () => number
  /** Appelé quand le serveur rejette un jeton (réserve R2 : purge du cache JWKS). */
  surRejetJeton?: () => void
}>

export function creerVerificateurSession(options: OptionsVerificateurSession) {
  const delaiMs = options.delaiMs ?? 3000
  const horloge = options.horlogeMs ?? (() => Date.now())
  const fetchBase: Fetch = options.fetch ?? fetch
  const fetchAvecDelai: Fetch = (entree, init) =>
    fetchBase(entree, { ...(init ?? {}), signal: AbortSignal.timeout(delaiMs) })

  const client = createClient(options.urlProjet, options.cleAnon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchAvecDelai },
  })

  async function verifierSessionServeur(jeton: string): Promise<ResultatSession> {
    let resultat: Awaited<ReturnType<typeof client.auth.getUser>>
    try {
      resultat = await client.auth.getUser(jeton)
    } catch {
      return { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' }
    }
    const { data, error } = resultat
    if (error) {
      const statut = typeof error.status === 'number' ? error.status : 0
      // La bibliothèque convertit la réponse serveur 403 `session_not_found` en
      // AuthSessionMissingError (auth-js 2.105.1, lib/fetch.js) ; le jeton étant
      // toujours fourni ici, cette erreur ne peut venir que du serveur.
      if (error.code === 'session_not_found' || error.name === 'AuthSessionMissingError') {
        options.surRejetJeton?.()
        return { ok: false, motif: 'SESSION_REVOQUEE' }
      }
      if (statut === 0 || statut === 429 || statut >= 500) return { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' }
      options.surRejetJeton?.()
      return { ok: false, motif: 'SIGNATURE_INVALIDE' }
    }
    const user = data?.user
    if (!user || typeof user.id !== 'string') return { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' }
    const bannieJusqua = (user as { banned_until?: unknown }).banned_until
    const banni =
      typeof bannieJusqua === 'string' && bannieJusqua.length > 0 && Date.parse(bannieJusqua) > horloge()
    return { ok: true, userId: user.id.toLowerCase(), banni }
  }

  return { verifierSessionServeur }
}
