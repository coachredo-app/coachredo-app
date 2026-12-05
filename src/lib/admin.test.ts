// ============================================================
// Tests OFFLINE — garde admin AAL2/TOTP (mission QG APP-ADMIN-AAL2-01)
// ============================================================
// Script plain, même discipline que le reste du dépôt. Couvre
// uniquement les fonctions ajoutées par ce chantier
// (`requireAdminAal2`, `requireAdminAal2Service`,
// `requireAdminAuthentifie`) — `requireAdminService()`/
// `requireAdminServiceWithUser()` restent inchangées et non retestées
// ici (hors périmètre, aucune modification de leur comportement).
//
// `ADMIN_EMAIL` positionné pour la durée de cette suite UNIQUEMENT
// (processus Node isolé, jamais un fichier `.env`), restauré en fin
// d'exécution (y compris si une assertion lève).

import { requireAdminAal2, requireAdminAal2Service, requireAdminAuthentifie, type SupabaseServerClient } from './admin'

let total = 0
let echecs = 0
function verifier(nom: string, condition: boolean, detail?: string): void {
  total += 1
  if (condition) {
    console.log(`PASS  ${nom}`)
  } else {
    echecs += 1
    console.log(`FAIL  ${nom}${detail ? ` — ${detail}` : ''}`)
  }
}

const ADMIN_EMAIL = 'admin@test.invalid'
const AUTRE_EMAIL = 'quelquun-dautre@test.invalid'

interface Jeu {
  readonly user: { readonly id: string; readonly email: string } | null
  readonly currentLevel: 'aal1' | 'aal2' | null
}

const ADMIN_USER_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff'

function fakeClient(jeu: Jeu): SupabaseServerClient {
  return {
    auth: {
      getUser: async () => ({ data: { user: jeu.user } }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({
          data: jeu.currentLevel ? { currentLevel: jeu.currentLevel, nextLevel: 'aal2', currentAuthenticationMethods: [] } : null,
        }),
      },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any
}

async function main(): Promise<void> {
  const original = process.env.ADMIN_EMAIL
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  try {
    process.env.ADMIN_EMAIL = ADMIN_EMAIL
    // `requireAdminAal2Service()` appelle le vrai `createServiceClient()`
    // sur son chemin de succès (jamais injecté — c'est volontairement le
    // client service réel, jamais substitué, même sur le chemin AAL2
    // validé) : valeurs fictives, juste assez valides pour que le SDK
    // construise l'objet client sans réseau — aucun appel Supabase réel
    // n'est jamais déclenché par ce test.
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fictif.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fictif-service-role-key'

    // ── requireAdminAal2 ──────────────────────────────────────────
    {
      const r = await requireAdminAal2({ creerClient: async () => fakeClient({ user: null, currentLevel: null }) })
      verifier('aucune session => NON_AUTHENTIFIE', !r.ok && r.raison === 'NON_AUTHENTIFIE')
    }
    {
      const r = await requireAdminAal2({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: AUTRE_EMAIL }, currentLevel: 'aal2' }) })
      verifier(
        'authentifié mais pas ADMIN_EMAIL (même en AAL2) => NON_ADMIN, jamais un accès accordé par l\'AAL seul',
        !r.ok && r.raison === 'NON_ADMIN'
      )
    }
    {
      const r = await requireAdminAal2({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL }, currentLevel: 'aal1' }) })
      verifier('admin mais AAL1 seulement => AAL2_REQUIS', !r.ok && r.raison === 'AAL2_REQUIS')
    }
    {
      const r = await requireAdminAal2({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL }, currentLevel: null }) })
      verifier('admin mais niveau AAL indisponible (data null) => AAL2_REQUIS, jamais un accès par défaut', !r.ok && r.raison === 'AAL2_REQUIS')
    }
    {
      const r = await requireAdminAal2({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL }, currentLevel: 'aal2' }) })
      verifier('admin + AAL2 réel => accès accordé', r.ok === true)
    }

    // ── requireAdminAal2Service (variante throw, message générique) ──
    {
      let leve = false
      let message: string | undefined
      try {
        await requireAdminAal2Service({ creerClient: async () => fakeClient({ user: null, currentLevel: null }) })
      } catch (e) {
        leve = true
        message = e instanceof Error ? e.message : undefined
      }
      verifier('Service : aucune session => lève une exception', leve)
      verifier('Service : message générique "Accès admin requis"', message === 'Accès admin requis')
    }
    {
      let leve = false
      let message: string | undefined
      try {
        await requireAdminAal2Service({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL }, currentLevel: 'aal1' }) })
      } catch (e) {
        leve = true
        message = e instanceof Error ? e.message : undefined
      }
      verifier('Service : admin AAL1 seulement => lève aussi (jamais un contournement)', leve)
      verifier(
        'Service : même message générique pour AAL2_REQUIS que pour NON_AUTHENTIFIE — aucune fuite d\'information sur la raison exacte',
        message === 'Accès admin requis'
      )
    }
    {
      const r = await requireAdminAal2Service({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL }, currentLevel: 'aal2' }) })
      verifier('Service : admin + AAL2 réel => renvoie le vrai adminUserId de la session, jamais un identifiant transmis par l\'appelant', r.adminUserId === ADMIN_USER_ID)
      verifier('Service : renvoie un objet "service" exploitable', 'service' in r)
    }

    // ── requireAdminAuthentifie (AAL-agnostique, réservée à /admin/mfa) ──
    {
      const r = await requireAdminAuthentifie({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL }, currentLevel: 'aal1' }) })
      verifier('admin AAL1 => accès accordé (sinon boucle de redirection avec /admin/mfa)', r.ok === true)
    }
    {
      const r = await requireAdminAuthentifie({ creerClient: async () => fakeClient({ user: { id: ADMIN_USER_ID, email: AUTRE_EMAIL }, currentLevel: 'aal2' }) })
      verifier('non-admin, même en AAL2 => toujours refusé (l\'AAL ne remplace jamais l\'identité)', r.ok === false)
    }
    {
      const r = await requireAdminAuthentifie({ creerClient: async () => fakeClient({ user: null, currentLevel: null }) })
      verifier('aucune session => refusé', r.ok === false)
    }
  } finally {
    if (original === undefined) delete process.env.ADMIN_EMAIL
    else process.env.ADMIN_EMAIL = original
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl
    if (originalServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey
  }

  console.log(`\n${total - echecs}/${total} vérifications passées.`)
  if (echecs > 0) {
    console.log(`${echecs} ÉCHEC(S).`)
    process.exitCode = 1
  } else {
    console.log('Toutes les vérifications sont passées.')
  }
}

main()
