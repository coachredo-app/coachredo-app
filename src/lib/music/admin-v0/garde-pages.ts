// ============================================================
// Music Admin Web — garde des pages de consultation (ADMIN-02)
// ============================================================
// SERVEUR UNIQUEMENT. Chaque page (et le cadre) appelle exigerConsultation
// AVANT toute lecture de données :
//   - autorisé → contexte des opérations ;
//   - session AAL1 (AAL_INSUFFISANT) → /admin/mfa (inscription ou code TOTP),
//     retour vers la page demandée ;
//   - tout autre refus → 404 (aucune information divulguée).
// Pas de redirection pour les autres motifs de ré-authentification : la page
// /admin/mfa renvoie immédiatement une session déjà aal2, ce qui bouclerait.

import { notFound, redirect } from 'next/navigation'
import { accesMusicAdmin, contexteDepuis } from './acces'
import type { Contexte } from './operations'

export async function exigerConsultation(locale: string, retour: string, reference: string | null): Promise<Contexte> {
  const a = await accesMusicAdmin('CONSULTER', reference)
  if (a.ok) return contexteDepuis(a.client)
  if (a.decision.motif === 'AAL_INSUFFISANT') {
    redirect(`/${locale === 'en' ? 'en' : 'fr'}/admin/mfa?next=${encodeURIComponent(retour)}`)
  }
  notFound()
}
