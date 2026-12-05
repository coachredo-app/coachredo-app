'use client'
// Formulaire d'action Music Admin V0 : POST (Server Action) uniquement ; bouton
// désactivé pendant l'appel (anti double clic) ; confirmation explicite si demandée ;
// un lien privé n'est montré qu'une fois (état du composant, jamais stocké).
import { useActionState, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { ETAT_INITIAL, type EtatAction } from '@/lib/music/admin-v0/types'

type Action = (etat: EtatAction, f: FormData) => Promise<EtatAction>

// ── A1-B (ADMIN-02B) : un seul lien affiché par type, le plus récent ──
// Mémoire de la page (jamais persistée) : dernier lien publié par type. Un lien remplacé
// (nouveau lien du même type) ou rendu invalide (révocation, annulation) n'est plus
// affiché ni copiable ; un avertissement le remplace.
type TypeLien = 'questionnaire' | 'resume'
const typeDe = (lien: string): TypeLien | null => (/\/music\/questionnaire#t=/.test(lien) ? 'questionnaire' : /\/music\/resume#t=/.test(lien) ? 'resume' : null)
let liensCourants: Readonly<Record<TypeLien, string | null>> = { questionnaire: null, resume: null }
// Liens déjà publiés dans cette page : un lien jamais vu est forcément le plus récent (rendu serveur
// sans JavaScript, ou premier rendu qui précède la publication) et reste affiché.
const vus = new Set<string>()
const abonnes = new Set<() => void>()
function publier(type: TypeLien, lien: string | null) {
  if (lien) vus.add(lien)
  liensCourants = { ...liensCourants, [type]: lien }
  for (const f of abonnes) f()
}
const sAbonner = (f: () => void) => { abonnes.add(f); return () => { abonnes.delete(f) } }
const lire = () => liensCourants

function Bouton({ libelle, danger }: { libelle: string; danger?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} aria-busy={pending}
      className={`rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${danger ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-cr-accent text-cr-text-inverse hover:bg-cr-accent-hover'}`}>
      {pending ? 'Traitement en cours…' : libelle}
    </button>
  )
}

export function LienUnique({ lien, expireLe }: { lien: string; expireLe?: string | null }) {
  const [copie, setCopie] = useState(false)
  return (
    <div className="mt-2 space-y-2">
      <code className="block break-all rounded bg-background p-2 text-xs">{lien}</code>
      <button type="button" className="text-xs underline"
        onClick={() => { void navigator.clipboard.writeText(lien).then(() => setCopie(true)) }}>
        {copie ? 'Copié' : 'Copier le lien'}
      </button>
      <p className="text-xs text-cr-text-muted">
        À transmettre au client maintenant par WhatsApp : il ne sera plus affiché après rechargement{expireLe ? ` (valable jusqu’au ${new Date(expireLe).toLocaleDateString('fr-FR')})` : ''}.
      </p>
    </div>
  )
}

/** ADMIN-02 : ouvre la vérification TOTP dans un nouvel onglet (la saisie en cours est conservée ici). */
function LienVerification() {
  const retour = typeof window === 'undefined' ? '' : window.location.pathname
  const locale = retour.startsWith('/en/') ? 'en' : 'fr'
  return (
    <a className="mt-2 inline-block underline" target="_blank" rel="noopener"
      href={`/${locale}/admin/music/verification?next=${encodeURIComponent(retour || `/${locale}/admin/music`)}`}>
      Saisir mon code d’authentification (nouvel onglet), puis revenir ici et recommencer
    </a>
  )
}

export function Resultat({ etat }: { etat: EtatAction }) {
  const courants = useSyncExternalStore(sAbonner, lire, lire)
  useEffect(() => {
    if (etat.ok !== true) return
    if (etat.lien) { const t = typeDe(etat.lien); if (t) publier(t, etat.lien) }
    if (etat.lienInvalide) publier(etat.lienInvalide, null)
  }, [etat])
  if (etat.ok === null) return null
  const typeLien = etat.lien ? typeDe(etat.lien) : null
  const lienActuel = !!etat.lien && (!typeLien || !vus.has(etat.lien) || courants[typeLien] === etat.lien)
  return (
    <div role="status" className={`rounded-lg border p-3 text-sm text-cr-text ${etat.ok ? 'border-green-600/40 bg-green-600/10' : 'border-red-600/40 bg-red-600/10'}`}>
      <p>{etat.message}</p>
      {etat.reauth && <LienVerification />}
      {etat.erreurs && <ul className="ml-5 mt-1 list-disc">{etat.erreurs.map((e) => <li key={e}>{e}</li>)}</ul>}
      {etat.lien && lienActuel && <LienUnique lien={etat.lien} expireLe={etat.expireLe} />}
      {etat.lien && !lienActuel && (
        <p className="mt-2 text-xs text-cr-text-muted">Ce lien a été remplacé ou révoqué : il ne fonctionne plus et n’est plus affiché.</p>
      )}
    </div>
  )
}

export function FormulaireAction({ action, reference, libelle, confirmation, danger, children }: {
  action: Action; reference: string; libelle: string; confirmation?: string; danger?: boolean; children?: ReactNode
}) {
  const [etat, envoyer] = useActionState(action, ETAT_INITIAL)
  return (
    <form action={envoyer} className="space-y-3">
      <input type="hidden" name="reference" value={reference} />
      {children}
      {confirmation && (
        <label className="flex items-start gap-2 text-sm text-cr-text-secondary">
          <input type="checkbox" name="confirmation" required className="mt-1" />
          <span>{confirmation}</span>
        </label>
      )}
      <Bouton libelle={libelle} danger={danger} />
      <Resultat etat={etat} />
    </form>
  )
}
