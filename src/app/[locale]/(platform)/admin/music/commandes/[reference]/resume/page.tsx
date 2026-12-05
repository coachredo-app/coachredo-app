// Music Admin Web V0 — résumé client (brief) : préparation, versions, envoi, validation, résumé final.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { exigerConsultation } from '@/lib/music/admin-v0/garde-pages'
import { lireQuestionnaire, lireSuivi } from '@/lib/music/admin-v0/operations'
import { normaliserReference } from '@/lib/music/admin-v0/validation'
import { actionsDisponibles, dateLisible } from '@/lib/music/admin-v0/affichage'
import { etatResume, prerempli, resumeFinal, texteResume } from '@/lib/music/admin-v0/brief'
import { RECIT_BRIEF, SECTIONS_BRIEF } from '@/lib/music/brief'
import { BadgeStatut, Carte, Ligne, Message } from '@/components/music-admin-v0/Elements'
import { FormulaireAction } from '@/components/music-admin-v0/FormulaireAction'
import { FormulaireResume, type SectionFormulaire } from '@/components/music-admin-v0/FormulaireResume'
import { BoutonCopier, BoutonTelecharger } from '@/components/music-admin-v0/Outils'
import { enregistrerResume, envoyerResume } from '../../../actions'

export const dynamic = 'force-dynamic'

export default async function ResumeCommande({ params }: { params: Promise<{ locale: string; reference: string }> }) {
  const { locale, reference: brute } = await params
  const reference = normaliserReference(decodeURIComponent(brute))
  if (!reference) notFound()
  const ctx = await exigerConsultation(locale, `/${locale}/admin/music/commandes/${reference}/resume`, reference)
  const retour = <Link className="text-sm underline" href={`/${locale}/admin/music/commandes/${reference}`}>← Fiche {reference}</Link>
  const r = await lireSuivi(ctx, { reference })
  if (!r.ok) return <div className="space-y-3">{retour}<Message ton="refus">{r.message}</Message></div>
  const s = r.valeur
  if (!actionsDisponibles(s).resume) return <div className="space-y-3">{retour}<Message>Le résumé se prépare après réception du questionnaire.</Message></div>
  const b = s.brief
  const etat = etatResume(s)

  // Résumé validé : verrouillé, affiché tel que validé par le client.
  if (etat === 'valide') {
    const final = resumeFinal(s)
    return (
      <div className="space-y-4">
        {retour}
        {final ? (
          <Carte titre={`Résumé final validé — version ${final.version}`} droite={
            <div className="flex gap-2">
              <BoutonCopier texte={texteResume(final.contenu)} libelle="Copier le résumé" />
              <BoutonTelecharger texte={texteResume(final.contenu)} nomFichier={`${reference}_resume_v${final.version}.txt`} />
            </div>}>
            <p className="mb-3 text-xs text-cr-text-muted">Validé par le client le {dateLisible(final.valide_le)} (consentement {b?.consentement_version ?? '—'}). Verrouillé : aucune modification possible.</p>
            <pre className="whitespace-pre-wrap text-sm text-cr-text">{texteResume(final.contenu)}</pre>
          </Carte>
        ) : (
          <Message ton="refus">Incohérence : la version validée ne correspond pas à la version courante. Rien n’est affiché ; vérifiez avec le Terminal V0 (suivi).</Message>
        )}
      </div>
    )
  }

  // Valeurs du formulaire : version courante, sinon préremplissage mécanique depuis le questionnaire.
  let valeurs: Record<string, string> = b?.contenu ?? {}
  let note = 'Contenu de la version courante.'
  if (!b) {
    const q = await lireQuestionnaire(ctx, { reference })
    valeurs = q.ok ? prerempli(q.valeur) : {}
    note = q.ok ? 'Prérempli MÉCANIQUEMENT avec le questionnaire : reformulez chaque section avec des phrases claires. Ce ne sont pas les paroles.' : 'Questionnaire illisible : saisie manuelle.'
  }
  const sections: SectionFormulaire[] = [...SECTIONS_BRIEF, RECIT_BRIEF].map((x) => ({
    cle: x.cle, titre: x.titre, requis: x.requis, max: x.max, valeur: valeurs[x.cle] ?? '',
    ...(x.cle === RECIT_BRIEF.cle ? { aide: 'Facultatif : récit narratif montré au client à la place des sections. Vide = le client voit les sections.' } : {}),
  }))

  return (
    <div className="space-y-4">
      {retour}
      <Carte titre={`Résumé client — ${reference}`} droite={<BadgeStatut statut={s.statut} />}>
        <dl>
          <Ligne libelle="Version courante">{b ? `v${b.version}` : 'aucune'}</Ligne>
          <Ligne libelle="Envoyée au client">{dateLisible(b?.envoye_le)}</Ligne>
          <Ligne libelle="Validation client">{b?.valide_le ? dateLisible(b.valide_le) : 'non validé'}</Ligne>
        </dl>
        {b?.correction_le && (
          <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-cr-text">
            <p className="font-medium">Correction demandée le {dateLisible(b.correction_le)} (version {b.version})</p>
            <p className="mt-1 whitespace-pre-wrap">{b.correction}</p>
            <p className="mt-1 text-xs text-cr-text-muted">Enregistrez une nouvelle version, puis envoyez-la.</p>
          </div>
        )}
        {s.versions.length > 0 && (
          <div className="mt-3">
            <h3 className="text-sm font-semibold text-cr-text">Historique des versions envoyées</h3>
            <ul className="mt-1 space-y-1 text-xs text-cr-text-secondary">
              {s.versions.map((v) => (
                <li key={v.version}>
                  v{v.version} — envoyée le {dateLisible(v.envoye_le)} — {v.valide_le ? `validée le ${dateLisible(v.valide_le)}` : v.correction_le ? `correction demandée le ${dateLisible(v.correction_le)}` : 'sans réponse du client'}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-cr-text-muted">Le texte des versions précédentes n’est pas relisible en V0 (seule la version courante l’est).</p>
          </div>
        )}
      </Carte>

      <Carte titre={b?.envoye_le ? `Préparer la version ${b.version + 1}` : 'Préparer le résumé'}>
        <p className="mb-3 text-xs text-cr-text-muted">{note} {b?.envoye_le ? 'Enregistrer crée une nouvelle version ; la version envoyée reste dans l’historique.' : 'Tant qu’il n’est pas envoyé, le brouillon est remplacé à chaque enregistrement.'}</p>
        <FormulaireResume action={enregistrerResume} reference={reference} sections={sections} />
      </Carte>

      {b && !b.correction_le && (
        <Carte titre="Envoyer le résumé au client">
          <FormulaireAction action={envoyerResume} reference={reference} libelle={b.envoye_le ? 'Renvoyer (nouveau lien)' : 'Envoyer pour validation'}
            confirmation={`J’ai relu la version ${b.version} enregistrée. Un lien privé sera généré ; tout lien précédent cessera de fonctionner.`} />
        </Carte>
      )}
    </div>
  )
}
