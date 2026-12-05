// Éléments d'affichage Music Admin V0 (Server Components, aucune donnée chargée ici).
import type { ReactNode } from 'react'
import { libelleStatut } from '@/lib/music/admin-v0/affichage'

const COULEURS: Record<string, string> = {
  EN_ATTENTE_PAIEMENT: 'bg-amber-500/15 text-amber-800 dark:text-amber-200',
  'ANNULÉE': 'bg-red-500/15 text-red-700 dark:text-red-300',
  'BRIEF_VALIDÉ': 'bg-green-600/15 text-green-700 dark:text-green-300',
  'LIVRÉE': 'bg-green-600/15 text-green-700 dark:text-green-300',
}

export function BadgeStatut({ statut }: { statut: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${COULEURS[statut] ?? 'bg-cr-accent-subtle text-cr-text'}`}>
      {libelleStatut(statut)}
    </span>
  )
}

export function Carte({ titre, children, droite }: { titre: string; children: ReactNode; droite?: ReactNode }) {
  return (
    <section className="rounded-xl border border-cr-border bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-cr-text">{titre}</h2>
        {droite}
      </div>
      {children}
    </section>
  )
}

export function Ligne({ libelle, children }: { libelle: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 py-1 text-sm sm:grid-cols-[14rem_1fr]">
      <dt className="text-cr-text-secondary">{libelle}</dt>
      <dd className="text-cr-text">{children}</dd>
    </div>
  )
}

export function Message({ ton = 'info', children }: { ton?: 'info' | 'refus'; children: ReactNode }) {
  return (
    <p className={`rounded-lg border p-3 text-sm text-cr-text ${ton === 'refus' ? 'border-red-600/40 bg-red-600/10' : 'border-cr-border bg-cr-accent-subtle'}`}>
      {children}
    </p>
  )
}
