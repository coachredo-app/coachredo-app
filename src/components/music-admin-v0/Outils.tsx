'use client'
// Outils navigateur Music Admin V0 : recherche par référence (POST), copie et
// téléchargement d'un texte déjà affiché (aucun appel réseau).
import { useActionState, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { ETAT_INITIAL, type EtatAction } from '@/lib/music/admin-v0/types'

type Action = (etat: EtatAction, f: FormData) => Promise<EtatAction>

function BoutonRecherche() {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className="rounded-lg bg-cr-accent px-4 py-2 text-sm font-medium text-cr-text-inverse hover:bg-cr-accent-hover disabled:opacity-50">
      {pending ? 'Recherche…' : 'Ouvrir la fiche'}
    </button>
  )
}

export function RechercheCommande({ action, locale }: { action: Action; locale: string }) {
  const [etat, envoyer] = useActionState(action, ETAT_INITIAL)
  return (
    <form action={envoyer} className="flex flex-wrap items-start gap-2">
      <input type="hidden" name="locale" value={locale} />
      <label className="sr-only" htmlFor="reference-recherche">Référence de commande</label>
      <input id="reference-recherche" name="reference" required placeholder="CRM-00000" autoComplete="off" spellCheck={false}
        pattern="\s*[Cc][Rr][Mm]-\d{5}\s*" title="Format : CRM-12345"
        className="w-40 rounded-lg border border-cr-border bg-background px-3 py-2 text-sm uppercase" />
      <BoutonRecherche />
      {etat.ok === false && <p role="status" className="w-full text-sm text-red-700 dark:text-red-300">{etat.message}</p>}
    </form>
  )
}

export function BoutonCopier({ texte, libelle = 'Copier' }: { texte: string; libelle?: string }) {
  const [copie, setCopie] = useState(false)
  return (
    <button type="button" className="rounded-lg border border-cr-border px-3 py-1.5 text-xs hover:bg-cr-accent-subtle"
      onClick={() => { void navigator.clipboard.writeText(texte).then(() => { setCopie(true); setTimeout(() => setCopie(false), 2500) }) }}>
      {copie ? 'Copié' : libelle}
    </button>
  )
}

export function BoutonTelecharger({ texte, nomFichier }: { texte: string; nomFichier: string }) {
  return (
    <button type="button" className="rounded-lg border border-cr-border px-3 py-1.5 text-xs hover:bg-cr-accent-subtle"
      onClick={() => {
        const url = URL.createObjectURL(new Blob([texte], { type: 'text/plain;charset=utf-8' }))
        const a = document.createElement('a')
        a.href = url; a.download = nomFichier; a.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }}>
      Télécharger (.txt)
    </button>
  )
}
