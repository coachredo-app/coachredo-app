'use client'
// Correction A1 (MUSIC-ADMIN-WEB-MVP-17) — action dont la carte peut disparaître
// après succès (paiement → PAYÉE, annulation → ANNULÉE).
// Le composant est TOUJOURS monté à la même place dans la fiche : son état
// (message, lien unique) survit donc au rafraîchissement de la page provoqué
// par l'action. Quand l'action n'est plus disponible, seul le résultat du succès
// reste affiché ; après un rechargement complet, l'état est perdu et rien ne
// s'affiche (le lien n'est jamais stocké ni régénéré à l'affichage).
import { useActionState, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { ETAT_INITIAL, type EtatAction } from '@/lib/music/admin-v0/types'
import { Resultat } from './FormulaireAction'

type Action = (etat: EtatAction, f: FormData) => Promise<EtatAction>

function Bouton({ libelle, danger }: { libelle: string; danger?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} aria-busy={pending}
      className={`rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${danger ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-cr-accent text-cr-text-inverse hover:bg-cr-accent-hover'}`}>
      {pending ? 'Traitement en cours…' : libelle}
    </button>
  )
}

export function ActionPersistante({ disponible, titre, action, reference, libelle, confirmation, danger, children }: {
  disponible: boolean; titre: string; action: Action; reference: string; libelle: string; confirmation: string; danger?: boolean; children?: ReactNode
}) {
  const [etat, envoyer] = useActionState(action, ETAT_INITIAL)
  // A1-A (ADMIN-02) : un résultat (succès OU refus) reste visible même si l’action n’est plus disponible.
  if (!disponible && etat.ok === null) return null
  return (
    <section className="rounded-xl border border-cr-border bg-surface p-5">
      <h2 className="mb-3 font-semibold text-cr-text">{titre}</h2>
      {disponible ? (
        <form action={envoyer} className="space-y-3">
          <input type="hidden" name="reference" value={reference} />
          {children}
          <label className="flex items-start gap-2 text-sm text-cr-text-secondary">
            <input type="checkbox" name="confirmation" required className="mt-1" />
            <span>{confirmation}</span>
          </label>
          <Bouton libelle={libelle} danger={danger} />
          <Resultat etat={etat} />
        </form>
      ) : (
        <Resultat etat={etat} />
      )}
    </section>
  )
}
