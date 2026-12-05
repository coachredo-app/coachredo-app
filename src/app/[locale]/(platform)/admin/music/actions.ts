'use server'
// ============================================================
// Music Admin Web V0 — Server Actions (D2)
// ============================================================
// Toutes les opérations sensibles passent ICI (POST), jamais par GET.
// Chaque action (ADMIN-02) : arrêt d'urgence + garde AAL2 P3 de l'action
// (récence TOTP ≤ 300 s) côté serveur, verrou anti double soumission,
// opération expurgée. Le client service_role n'est créé qu'après autorisation.
// Le client service_role reste sur le serveur ; aucun secret n'est renvoyé.

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { accesMusicAdmin, contexteDepuis } from '@/lib/music/admin-v0/acces'
import { creerActions, referenceRecherchee } from '@/lib/music/admin-v0/actions-serveur'
import { messageErreur } from '@/lib/music/admin-v0/erreurs'
import type { EtatAction } from '@/lib/music/admin-v0/types'

const actions = creerActions(async (action, reference) => {
  const a = await accesMusicAdmin(action, reference)
  return a.ok ? { ok: true, ctx: contexteDepuis(a.client) } : { ok: false, reauthentification: a.decision.reauthentificationTotp }
})

function apres(e: EtatAction): EtatAction {
  if (e.ok) revalidatePath('/[locale]/admin/music/commandes/[reference]', 'layout')
  return e
}

export async function confirmerPaiement(p: EtatAction, f: FormData): Promise<EtatAction> { return apres(await actions.confirmerPaiement(p, f)) }
export async function regenererLien(p: EtatAction, f: FormData): Promise<EtatAction> { return apres(await actions.regenererLien(p, f)) }
export async function revoquerLien(p: EtatAction, f: FormData): Promise<EtatAction> { return apres(await actions.revoquerLien(p, f)) }
export async function annulerCommande(p: EtatAction, f: FormData): Promise<EtatAction> { return apres(await actions.annulerCommande(p, f)) }
export async function enregistrerResume(p: EtatAction, f: FormData): Promise<EtatAction> { return apres(await actions.enregistrerResume(p, f)) }
export async function envoyerResume(p: EtatAction, f: FormData): Promise<EtatAction> { return apres(await actions.envoyerResume(p, f)) }

/** Recherche par référence : garde, normalisation, puis redirection vers la fiche (aucune donnée lue ici). */
export async function rechercherCommande(_: EtatAction, f: FormData): Promise<EtatAction> {
  if (!(await accesMusicAdmin('CONSULTER', null)).ok) return { ok: false, message: messageErreur('ACCES_REFUSE') }
  const r = referenceRecherchee(f)
  if (!r.ok) return r.etat
  const locale = f.get('locale') === 'en' ? 'en' : 'fr'
  redirect(`/${locale}/admin/music/commandes/${r.reference}`)
}
