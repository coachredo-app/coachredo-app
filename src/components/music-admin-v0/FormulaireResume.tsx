'use client'
// Formulaire du résumé client (brief) : 10 sections + récit facultatif.
// Enregistrement = nouvelle version (ou mise à jour du brouillon non envoyé), POST uniquement.
// Le contenu n'est jamais stocké côté navigateur.
import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import { ETAT_INITIAL, type EtatAction } from '@/lib/music/admin-v0/types'
import { Resultat } from './FormulaireAction'

type Action = (etat: EtatAction, f: FormData) => Promise<EtatAction>
export interface SectionFormulaire { cle: string; titre: string; requis: boolean; max: number; valeur: string; aide?: string }

function Bouton() {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} aria-busy={pending}
      className="rounded-lg bg-cr-accent px-4 py-2 text-sm font-medium text-cr-text-inverse hover:bg-cr-accent-hover disabled:cursor-not-allowed disabled:opacity-50">
      {pending ? 'Enregistrement…' : 'Enregistrer cette version'}
    </button>
  )
}

export function FormulaireResume({ action, reference, sections }: { action: Action; reference: string; sections: SectionFormulaire[] }) {
  const [etat, envoyer] = useActionState(action, ETAT_INITIAL)
  return (
    <form action={envoyer} className="space-y-4">
      <input type="hidden" name="reference" value={reference} />
      {sections.map((s) => (
        <label key={s.cle} className="block text-sm">
          <span className="font-medium text-cr-text">{s.titre}{s.requis ? ' *' : ' (facultatif)'}</span>
          {s.aide && <span className="block text-xs text-cr-text-muted">{s.aide}</span>}
          <textarea name={`section_${s.cle}`} defaultValue={s.valeur} maxLength={s.max} required={s.requis}
            rows={Math.min(12, Math.max(2, Math.ceil(s.max / 400)))}
            className="mt-1 w-full rounded-lg border border-cr-border bg-background p-2 text-sm" />
          <span className="block text-right text-xs text-cr-text-muted">{s.max} caractères au maximum</span>
        </label>
      ))}
      <Bouton />
      <Resultat etat={etat} />
    </form>
  )
}
