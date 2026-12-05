// Music Admin Web V0 — réponses du questionnaire (lecture et copie ; données personnelles : affichage seul).
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { exigerConsultation } from '@/lib/music/admin-v0/garde-pages'
import { lireQuestionnaire } from '@/lib/music/admin-v0/operations'
import { normaliserReference } from '@/lib/music/admin-v0/validation'
import { blocsQuestionnaire, dateLisible, texteQuestionnaire } from '@/lib/music/admin-v0/affichage'
import { Carte, Message } from '@/components/music-admin-v0/Elements'
import { BoutonCopier } from '@/components/music-admin-v0/Outils'

export const dynamic = 'force-dynamic'

export default async function QuestionnaireCommande({ params }: { params: Promise<{ locale: string; reference: string }> }) {
  const { locale, reference: brute } = await params
  const reference = normaliserReference(decodeURIComponent(brute))
  if (!reference) notFound()
  const ctx = await exigerConsultation(locale, `/${locale}/admin/music/commandes/${reference}/questionnaire`, reference)
  const retour = <Link className="text-sm underline" href={`/${locale}/admin/music/commandes/${reference}`}>← Fiche {reference}</Link>
  const r = await lireQuestionnaire(ctx, { reference })
  if (!r.ok) return <div className="space-y-3">{retour}<Message ton="refus">{r.message}</Message></div>
  const q = r.valeur
  return (
    <div className="space-y-4">
      {retour}
      <Carte titre={`Réponses — ${reference}`} droite={<BoutonCopier texte={texteQuestionnaire(q)} libelle="Copier toutes les réponses" />}>
        <p className="mb-3 text-xs text-cr-text-muted">Reçu le {dateLisible(q.envoye_le)}. Données personnelles : ne les collez que dans les outils prévus par la méthode.</p>
        <div className="space-y-4">
          {blocsQuestionnaire(q).map((b) => (
            <section key={b.titre}>
              <h3 className="text-sm font-semibold text-cr-text">{b.titre}</h3>
              <div className="mt-1 space-y-1 whitespace-pre-wrap text-sm text-cr-text-secondary">
                {b.lignes.map((l, i) => <p key={i}>{l}</p>)}
              </div>
            </section>
          ))}
        </div>
      </Carte>
    </div>
  )
}
