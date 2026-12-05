// Music Admin Web V0 — fiche d'une commande : état, paiement, lien, annulation.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { exigerConsultation } from '@/lib/music/admin-v0/garde-pages'
import { lireSuivi } from '@/lib/music/admin-v0/operations'
import { normaliserReference, MAX_REF_WAVE, MAX_MOTIF } from '@/lib/music/admin-v0/validation'
import { actionsDisponibles, dateLisible } from '@/lib/music/admin-v0/affichage'
import { etatResume } from '@/lib/music/admin-v0/brief'
import { BadgeStatut, Carte, Ligne, Message } from '@/components/music-admin-v0/Elements'
import { FormulaireAction } from '@/components/music-admin-v0/FormulaireAction'
import { ActionPersistante } from '@/components/music-admin-v0/ActionPersistante'
import { annulerCommande, confirmerPaiement, regenererLien, revoquerLien } from '../../actions'

export const dynamic = 'force-dynamic'

const ETATS_RESUME: Record<string, string> = {
  aucun: 'Aucun résumé', brouillon: 'Brouillon interne (non envoyé)', envoye: 'Envoyé, en attente du client',
  correction_demandee: 'Correction demandée par le client', valide: 'Validé par le client',
}

export default async function FicheCommande({ params }: { params: Promise<{ locale: string; reference: string }> }) {
  const { locale, reference: brute } = await params
  const reference = normaliserReference(decodeURIComponent(brute))
  if (!reference) notFound()
  const ctx = await exigerConsultation(locale, `/${locale}/admin/music/commandes/${reference}`, reference)
  const r = await lireSuivi(ctx, { reference })
  if (!r.ok) return <Message ton="refus">{r.message}</Message>
  const s = r.valeur
  const a = actionsDisponibles(s)
  const base = `/${locale}/admin/music/commandes/${reference}`

  return (
    <div className="space-y-4">
      <Carte titre={`Commande ${reference}`} droite={<BadgeStatut statut={s.statut} />}>
        {s.nature === 'recette' && <Message>COMMANDE DE RECETTE — non commerciale : aucun paiement réel possible.</Message>}
        <dl>
          <Ligne libelle="Nature">{s.nature === 'recette' ? 'Recette' : s.nature === 'commerciale' ? 'Commerciale' : '—'}{s.paiement_nature === 'simule' ? ' (paiement simulé)' : ''}</Ligne>
          <Ligne libelle="Vente réelle">{s.vente_reelle === true ? 'OUI' : s.vente_reelle === false ? 'NON' : '—'}</Ligne>
          <Ligne libelle="Encaissement réel">{s.encaissement_ouvert === true ? 'OUVERT' : s.encaissement_ouvert === false ? 'FERMÉ' : '—'}</Ligne>
          <Ligne libelle="Paiement confirmé">{dateLisible(s.paye_le)}</Ligne>
          <Ligne libelle="Questionnaire reçu">{dateLisible(s.questionnaire_envoye_le)}</Ligne>
          <Ligne libelle="Résumé">{ETATS_RESUME[etatResume(s)]}{s.brief ? ` — version ${s.brief.version}` : ''}</Ligne>
        </dl>
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          {a.questionnaire && <Link className="underline" href={`${base}/questionnaire`}>Voir les réponses</Link>}
          {a.resume && <Link className="underline" href={`${base}/resume`}>Résumé client</Link>}
        </div>
      </Carte>

      {/* Correction A1 : toujours monté (le résultat du paiement survit au passage à PAYÉE). */}
      <ActionPersistante disponible={a.confirmerPaiement} titre="Valider le paiement Wave" action={confirmerPaiement} reference={reference}
        libelle="Valider le paiement"
        confirmation="J’ai vérifié moi-même dans Wave que ce paiement est bien reçu (montant, expéditeur, référence). Cette validation est définitive.">
        <label className="block text-sm">
          <span className="text-cr-text">Référence de la transaction Wave</span>
          <input name="ref_wave" required maxLength={MAX_REF_WAVE} autoComplete="off" spellCheck={false}
            className="mt-1 w-full max-w-md rounded-lg border border-cr-border bg-background px-3 py-2 text-sm" />
          <span className="mt-1 block text-xs text-cr-text-muted">Une référence déjà utilisée est refusée par la base.</span>
        </label>
      </ActionPersistante>

      {a.regenererLien && (
        <Carte titre="Lien privé du questionnaire">
          <p className="mb-3 text-sm text-cr-text-secondary">
            Le lien n’est jamais conservé : il n’est affiché qu’au moment de sa génération. Si le client l’a perdu, générez-en un nouveau (l’ancien cesse de fonctionner).
          </p>
          <div className="grid gap-6 md:grid-cols-2">
            <FormulaireAction action={regenererLien} reference={reference} libelle="Générer un nouveau lien"
              confirmation="Je veux remplacer le lien actuel : l’ancien lien ne fonctionnera plus." />
            {a.revoquerLien && (
              <FormulaireAction action={revoquerLien} reference={reference} libelle="Révoquer le lien" danger
                confirmation="Je veux désactiver le lien : le client ne pourra plus ouvrir le questionnaire." />
            )}
          </div>
        </Carte>
      )}

      {/* Correction A1 : toujours monté (le message de succès survit au passage à ANNULÉE). */}
      <ActionPersistante disponible={a.annuler} titre="Annuler la commande" action={annulerCommande} reference={reference}
        libelle="Annuler la commande" danger
        confirmation="Je confirme l’annulation de cette commande. Cette opération est définitive.">
        <label className="block text-sm">
          <span className="text-cr-text">Motif (facultatif, sans donnée personnelle)</span>
          <textarea name="motif" maxLength={MAX_MOTIF} rows={2}
            className="mt-1 w-full rounded-lg border border-cr-border bg-background p-2 text-sm" />
        </label>
      </ActionPersistante>

      {s.statut === 'EN_ATTENTE_PAIEMENT' && s.nature === 'commerciale' && s.encaissement_ouvert === false && (
        <Message>Encaissement réel fermé : la confirmation de paiement est indisponible.</Message>
      )}
      {s.statut === 'ANNULÉE' && <Message>Commande annulée : aucune action disponible.</Message>}
    </div>
  )
}
