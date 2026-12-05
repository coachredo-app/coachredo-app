// ============================================================
// Music Admin — nouvelle vérification TOTP (récence des actions sensibles, ADMIN-02)
// ============================================================
// Atteinte depuis un refus « VERIFICATION_TOTP_REQUISE » (code saisi il y a plus
// de 5 minutes). Le cadre /admin/music a déjà exigé la garde de consultation
// (aal2, session active, administrateur). Réutilise le composant de saisie du
// parcours MFA existant (69e0c44) et son action serveur, limitée en tentatives (N7).
// Aucune inscription ici : un facteur TOTP vérifié est obligatoire, sinon 404.
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { exigerConsultation } from '@/lib/music/admin-v0/garde-pages'
import { resoudreDestinationAdminInterne } from '../../mfa/nextInterne'
import { MfaEnrollment } from '../../mfa/MfaEnrollment'
import { Carte } from '@/components/music-admin-v0/Elements'

export const dynamic = 'force-dynamic'

export default async function VerificationTotpMusic({ params, searchParams }: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ next?: string }>
}) {
  const { locale } = await params
  const { next } = await searchParams
  const destination = resoudreDestinationAdminInterne(next, locale)
  await exigerConsultation(locale, `/${locale}/admin/music/verification`, null)

  const supabase = await createClient()
  const { data: facteurs } = await supabase.auth.mfa.listFactors()
  const facteur = (facteurs?.all ?? []).find((f) => f.factor_type === 'totp' && f.status === 'verified')
  if (!facteur) notFound()

  return (
    <Carte titre="Confirmer votre identité">
      <p className="mb-4 text-sm text-cr-text-secondary">
        Les actions sensibles exigent un code d’authentification saisi depuis moins de 5 minutes.
        Saisissez le code actuel de votre application d’authentification.
      </p>
      <MfaEnrollment destination={destination} etatInitial="VERIFIER" factorIdExistant={facteur.id} />
    </Carte>
  )
}
