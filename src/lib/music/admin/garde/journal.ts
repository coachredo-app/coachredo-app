// ============================================================
// Garde Music Admin — journal expurgé (contrat v3 §2.6)
// ============================================================
// Une ligne JSON par décision, champs construits un par un depuis une
// liste fermée. Jamais : jeton, cookie, code, e-mail, IP, en-tête,
// message d'erreur brut, donnée de commande ou de client.

import { ACTION_LECTURE, ACTIONS_SENSIBLES, MOTIFS_REFUS } from './contrat'
import type { ActionGarde, DependanceEnCause, EntreeJournal, MotifRefus } from './contrat'

const REFERENCE = /^CRM-\d{5}$/
const ABREGE = /^[0-9a-f]{8}$/

function abreger(v: string | null): string | null {
  if (typeof v !== 'string') return null
  const a = v.slice(0, 8).toLowerCase()
  return ABREGE.test(a) ? a : null
}

export function construireEntreeJournal(p: {
  id: string
  maintenantS: number
  action: unknown
  reference: unknown
  decision: 'AUTORISE' | 'REFUSE'
  motif: MotifRefus | null
  userId: string | null
  sessionId: string | null
  ageTotp: number | null
  dep: DependanceEnCause | null
}): EntreeJournal {
  const action =
    (ACTIONS_SENSIBLES as readonly unknown[]).includes(p.action) || p.action === ACTION_LECTURE ? (p.action as ActionGarde) : 'INVALIDE'
  const motif = p.motif !== null && (MOTIFS_REFUS as readonly string[]).includes(p.motif) ? p.motif : null
  return Object.freeze({
    v: 1,
    id: p.id,
    t: new Date(p.maintenantS * 1000).toISOString(),
    action,
    ref: typeof p.reference === 'string' && REFERENCE.test(p.reference) ? p.reference : 'INVALIDE',
    decision: p.decision === 'AUTORISE' ? 'AUTORISE' : 'REFUSE',
    motif,
    u8: abreger(p.userId),
    s8: abreger(p.sessionId),
    ageTotp: typeof p.ageTotp === 'number' && Number.isInteger(p.ageTotp) ? p.ageTotp : null,
    dep: p.dep === 'JWKS' || p.dep === 'AUTH' ? p.dep : null,
  } as const)
}

/** Journal de production : sortie standard (journaux d'exécution Vercel). */
export function creerJournalSortieStandard(ecrire: (ligne: string) => void = (l) => console.info(l)) {
  return async function journaliser(entree: EntreeJournal): Promise<void> {
    ecrire('[music-admin-garde] ' + JSON.stringify(entree))
  }
}
