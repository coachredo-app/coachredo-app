import { createClient, createServiceClient } from '@/lib/supabase/server'

export async function requireAdminService() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.email !== process.env.ADMIN_EMAIL) {
    throw new Error('Accès admin requis')
  }
  return createServiceClient()
}

/**
 * Additive, ne remplace jamais `requireAdminService()` ci-dessus. Renvoie en
 * plus `adminUserId` — toujours `user.id` de la session Supabase vérifiée
 * ici même, jamais un identifiant transmis par le navigateur. Destinée aux
 * gestes qui doivent attribuer une action à un opérateur précis (ex. RPC
 * `p_operateur_id` de la migration 027) — réutilisable par tout module
 * admin (MFR, Music, ...), pas spécifique à l'un d'eux.
 */
export async function requireAdminServiceWithUser() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.email !== process.env.ADMIN_EMAIL) {
    throw new Error('Accès admin requis')
  }
  return { service: createServiceClient(), adminUserId: user.id }
}

// ============================================================
// AAL2/TOTP — garde admin renforcée (mission QG APP-ADMIN-AAL2-01)
// ============================================================
// Additive : `requireAdminService()`/`requireAdminServiceWithUser()`
// ci-dessus restent inchangées et continuent de protéger exactement ce
// qu'elles protègent déjà aujourd'hui — cette section n'y touche pas.
// Réutilise l'authentification Supabase existante (le client créé par
// `createClient()`, déjà câblé sur les cookies de session réels) —
// aucun second système d'authentification, aucune nouvelle variable
// d'environnement : le niveau AAL vient exclusivement de
// `supabase.auth.mfa.getAuthenticatorAssuranceLevel()`, qui lit le
// claim `aal` du JWT de session déjà émis par Supabase Auth.

export type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>

export type GardeAdminAal2Echec =
  | 'NON_AUTHENTIFIE'
  | 'NON_ADMIN'
  | 'AAL2_REQUIS'

export type GardeAdminAal2Resultat =
  | { readonly ok: true; readonly supabase: SupabaseServerClient; readonly adminUserId: string }
  | { readonly ok: false; readonly raison: GardeAdminAal2Echec }

/**
 * Seam d'injection — même discipline que `orchestration/*.ts` (MFR) :
 * `creerClient` par défaut appelle le vrai `createClient()` (jamais
 * modifié pour un appelant réel), uniquement substitué par les tests
 * offline de ce fichier pour simuler un client Supabase fictif.
 */
export interface RequireAdminAal2Deps {
  readonly creerClient?: () => Promise<SupabaseServerClient>
}

/**
 * Garde serveur réutilisable (CoachRedo APP et Music) : authentification,
 * droits administrateur (même identité `ADMIN_EMAIL` que
 * `requireAdminService()` — jamais une seconde notion d'admin) ET
 * niveau AAL2 RÉELLEMENT atteint pour la session en cours. Ne lève
 * jamais — la page appelante décide de la redirection appropriée
 * (`NON_AUTHENTIFIE`/`NON_ADMIN` → hors de l'espace admin ;
 * `AAL2_REQUIS` → `/{locale}/admin/mfa`), et une Server Action
 * appelante doit utiliser `requireAdminAal2Service()` ci-dessous,
 * jamais ce discriminant directement (voir sa documentation).
 *
 * Une session expirée ou un refresh token invalide se traduit par
 * `getUser()` sans utilisateur — remonté ici comme `NON_AUTHENTIFIE`,
 * jamais une exception non gérée.
 */
export async function requireAdminAal2(deps: RequireAdminAal2Deps = {}): Promise<GardeAdminAal2Resultat> {
  const supabase = await (deps.creerClient ?? createClient)()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { ok: false, raison: 'NON_AUTHENTIFIE' }
  }
  if (user.email !== process.env.ADMIN_EMAIL) {
    return { ok: false, raison: 'NON_ADMIN' }
  }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (!aal || aal.currentLevel !== 'aal2') {
    return { ok: false, raison: 'AAL2_REQUIS' }
  }

  return { ok: true, supabase, adminUserId: user.id }
}

/**
 * Variante « throw », pour les Server Actions administratives
 * sensibles — même discipline et même message générique que
 * `requireAdminService()`/`requireAdminServiceWithUser()` : un appel
 * direct à une Server Action protégée (en dehors de toute UI, par ex.
 * une requête HTTP construite à la main avec un cookie de session
 * volé ou encore AAL1) ne doit JAMAIS pouvoir distinguer, depuis
 * l'extérieur, laquelle des trois raisons d'échec s'est produite —
 * `NON_AUTHENTIFIE`/`NON_ADMIN`/`AAL2_REQUIS` sont toutes remontées
 * sous la même erreur générique. C'est la protection structurelle
 * demandée contre le contournement par appel direct : l'intégralité
 * du contrôle (identité, email admin, AAL) est recalculée ici, depuis
 * la session serveur réelle — jamais depuis une donnée transmise par
 * l'appelant, qui n'a donc aucune prise sur le résultat.
 */
export async function requireAdminAal2Service(deps: RequireAdminAal2Deps = {}): Promise<{
  readonly service: ReturnType<typeof createServiceClient>
  readonly adminUserId: string
}> {
  const resultat = await requireAdminAal2(deps)
  if (!resultat.ok) {
    throw new Error('Accès admin requis')
  }
  return { service: createServiceClient(), adminUserId: resultat.adminUserId }
}

export type GardeAdminAuthentifieResultat =
  | { readonly ok: true; readonly supabase: SupabaseServerClient; readonly adminUserId: string }
  | { readonly ok: false }

/**
 * Variante délibérément SANS exigence AAL2 — réservée EXCLUSIVEMENT au
 * parcours d'inscription/vérification MFA lui-même
 * (`/{locale}/admin/mfa` et ses Server Actions), qui doit rester
 * atteignable par un admin authentifié mais encore AAL1 — sinon boucle
 * de redirection avec `requireAdminAal2()` (AAL2_REQUIS → /admin/mfa →
 * AAL2_REQUIS → ...). Vérifie strictement la même identité
 * (authentification + email admin) que les autres gardes de ce
 * fichier, sans rien de plus.
 *
 * NE JAMAIS utiliser cette variante pour protéger une action
 * administrative sensible autre que l'inscription/vérification MFA
 * elle-même — c'est précisément ce que `requireAdminAal2()` existe
 * pour empêcher.
 */
export async function requireAdminAuthentifie(deps: RequireAdminAal2Deps = {}): Promise<GardeAdminAuthentifieResultat> {
  const supabase = await (deps.creerClient ?? createClient)()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.email !== process.env.ADMIN_EMAIL) {
    return { ok: false }
  }
  return { ok: true, supabase, adminUserId: user.id }
}
