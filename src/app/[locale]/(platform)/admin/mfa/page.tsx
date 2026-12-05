// ============================================================
// /admin/mfa — inscription/vérification TOTP (mission QG APP-ADMIN-AAL2-01)
// ============================================================
// Gardée par `requireAdminAuthentifie()` (AAL-agnostique, volontaire)
// — jamais `requireAdminAal2()`, qui provoquerait une boucle de
// redirection pour l'admin encore AAL1 que cette page sert précisément
// à faire progresser vers AAL2. Non-admin ou session absente : renvoyé
// vers `/dashboard`, exactement comme le hub `/admin` existant —
// aucune fuite d'information sur l'existence même de cette page pour
// quiconque n'est pas déjà identifié comme l'admin.

import { redirect } from 'next/navigation'
import { requireAdminAuthentifie } from '@/lib/admin'
import { resoudreDestinationAdminInterne } from './nextInterne'
import { MfaEnrollment } from './MfaEnrollment'

interface AdminMfaPageProps {
  readonly params: Promise<{ locale: string }>
  readonly searchParams: Promise<{ next?: string }>
}

export default async function AdminMfaPage({ params, searchParams }: AdminMfaPageProps) {
  const { locale } = await params
  const { next: rawNext } = await searchParams
  const destination = resoudreDestinationAdminInterne(rawNext, locale)

  const garde = await requireAdminAuthentifie()
  if (!garde.ok) {
    redirect(`/${locale}/dashboard`)
  }

  const { data: aal } = await garde.supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel === 'aal2') {
    // Déjà AAL2 pour cette session (ex. navigation manuelle vers cette
    // page après une vérification déjà réussie) — rien à faire ici.
    redirect(destination)
  }

  const { data: facteurs } = await garde.supabase.auth.mfa.listFactors()
  const tousTotp = (facteurs?.all ?? []).filter(f => f.factor_type === 'totp')
  const facteurVerifie = tousTotp.find(f => f.status === 'verified') ?? null

  return (
    <div className="max-w-md mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-cr-text">Vérification en deux étapes</h1>
        <p className="text-cr-text-secondary mt-1 text-sm">Accès administrateur CoachRedo</p>
      </div>

      <div className="bg-surface rounded-xl border border-cr-border p-6">
        <MfaEnrollment
          destination={destination}
          etatInitial={facteurVerifie ? 'VERIFIER' : 'INSCRIRE'}
          factorIdExistant={facteurVerifie?.id ?? null}
        />
      </div>
    </div>
  )
}
