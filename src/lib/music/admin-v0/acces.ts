// ============================================================
// Music Admin Web — adaptateur d'accès administrateur (ADMIN-02)
// ============================================================
// SERVEUR UNIQUEMENT. Remplace la garde V0 (requireAdminService : e-mail
// seul, AAL1) par la garde AAL2 P3 (src/lib/music/admin/branchement.ts) :
//   - consultation (pages) : ES256/JWKS, claims, session active vérifiée par
//     le serveur d'authentification, MUSIC_ADMIN_USER_ID, aal2, une entrée TOTP ;
//   - action sensible : même chaîne + récence TOTP ≤ 300 s.
// Le client service_role n'est créé QU'APRÈS une décision « autorise »,
// côté serveur, et n'est jamais transmis au navigateur.
// Arrêt d'urgence : MUSIC_ADMIN_WEB_ENABLED (absente ou ≠ « true » → 404).

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { creerBranchement, type AccesDemande, type RefusAcces } from '@/lib/music/admin/branchement'
import { journalServeur } from './journal'
import type { Contexte } from './operations'
import type { ClientRpc } from './types'

const branchement = creerBranchement({
  env: process.env,
  lireJeton: async () => {
    // Jeton lu dans le cookie de session ; il n'est PAS considéré comme vérifié :
    // la garde le vérifie (signature ES256, claims) puis interroge le serveur.
    const supabase = await createClient()
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token ?? null
  },
})

export type Acces =
  | { ok: true; client: ClientRpc }
  | { ok: false; decision: RefusAcces }

/** Décision de la garde puis, seulement si elle autorise, client privilégié côté serveur. */
export async function accesMusicAdmin(acces: AccesDemande, reference: string | null): Promise<Acces> {
  const decision = await branchement.decider(acces, reference)
  if (!decision.autorise) return { ok: false, decision }
  return { ok: true, client: createServiceClient() as unknown as ClientRpc }
}

/** Base des liens privés (MUSIC_BASE_URL), validée par baseLiens au moment de l'usage. */
export function baseLiensConfiguree(): string | undefined {
  return process.env.MUSIC_BASE_URL || undefined
}

/** Contexte des opérations après autorisation de la garde. */
export function contexteDepuis(client: ClientRpc): Contexte {
  return { client, base: baseLiensConfiguree(), journal: journalServeur }
}

/** Adresse de la page de vérification TOTP (récence), ramenant ensuite à `retour` (chemin admin interne). */
export function adresseVerification(locale: string, retour: string): string {
  return `/${locale}/admin/music/verification?next=${encodeURIComponent(retour)}`
}
