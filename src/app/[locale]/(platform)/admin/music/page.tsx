// Music Admin Web — accueil : recherche par référence (liste des commandes : ADMIN-03).
import { exigerConsultation } from '@/lib/music/admin-v0/garde-pages'
import { Carte } from '@/components/music-admin-v0/Elements'

export const dynamic = 'force-dynamic'

export default async function AdminMusicAccueil({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  await exigerConsultation(locale, `/${locale}/admin/music`, null)
  return (
    <div className="space-y-4">
      <Carte titre="Ouvrir une commande">
        <p className="text-sm text-cr-text-secondary">
          Saisissez la référence reçue sur WhatsApp (format CRM-12345) dans le champ en haut de page.
        </p>
      </Carte>
      <Carte titre="Limites de cette version">
        <ul className="ml-5 list-disc space-y-1 text-sm text-cr-text-secondary">
          <li>Pas encore de liste des commandes (prévue en ADMIN-03) : recherche par référence.</li>
          <li>Les actions sensibles (paiement, liens, annulation, résumé) demandent un code d’authentification saisi depuis moins de 5 minutes.</li>
          <li>Statuts « En production », « Prête à livrer » et « Livrée » : à tenir dans le registre et commande.json.</li>
          <li>Le lien privé n’est affiché qu’au moment où il est généré ; s’il est perdu, régénérez-le.</li>
          <li>Une référence Wave déjà utilisée est refusée par la base ; vérifiez toujours la réception du paiement dans Wave.</li>
          <li>Les commandes de recette ne peuvent jamais recevoir de paiement réel.</li>
          <li>Terminal V0 toujours disponible en secours.</li>
        </ul>
      </Carte>
    </div>
  )
}
