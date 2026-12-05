// ============================================================
// Music Admin Web V0 — résumé (brief) : préremplissage, analyse, état (D1)
// ============================================================
// Module pur. Reprend EXACTEMENT les règles de scripts/music-v0/admin.mjs
// (modeleBrief, parserBrief, afficherSuivi) et les sections officielles
// (brief-sections.json, brief-recit.json, miroir des migrations 022 et 029).
// Préremplissage MÉCANIQUE : aucune génération automatique ; Coach Redouane
// reformule chaque section avant enregistrement.

import { SECTIONS_BRIEF, RECIT_BRIEF } from '../brief'
import type { QuestionnaireAdmin, Suivi } from './types'
import { longueur } from './validation'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {})
const txt = (v: unknown): string => (typeof v === 'string' ? v : '')
const liste = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const ou = (v: unknown, defaut = '—'): string => (typeof v === 'string' && v.trim() !== '' ? v : defaut)
const autre = (v: unknown, precision: unknown): string => (v === 'Autre' && typeof precision === 'string' && precision ? precision : txt(v))

/** Détails du questionnaire (étape 3), dans l'ordre et avec les libellés d'admin.mjs. */
export const DETAILS: readonly (readonly [string, string])[] = [
  ['expression', 'Phrase ou expression'], ['surnom', 'Surnom'], ['habitude', 'Habitude ou geste'], ['lieu', 'Lieu important'],
  ['chose_aimee', 'Plat, activité ou chose aimée'], ['tradition', 'Tradition'], ['autre', 'Autre détail'],
]

export function relationLisible(q: Pick<QuestionnaireAdmin, 'relation' | 'relation_autre'>): string {
  return q.relation === 'Autre' ? ou(q.relation_autre, 'Autre') : ou(q.relation)
}

export function deLaPart(r: Obj, q: Pick<QuestionnaireAdmin, 'client_prenom'>): string {
  const e1 = obj(r.etape1)
  if (e1.de_la_part === 'Plusieurs personnes') return ou(e1.de_la_part_qui)
  if (e1.de_la_part === 'Moi uniquement') return ou(q.client_prenom, 'Le client') + ' (seul·e)'
  return '—'
}

export function emotionsLisibles(e4: unknown): string {
  const e = obj(e4)
  const l = liste(e.emotions).map((x) => autre(x, e.emotion_autre))
  if (!l.length) return '—'
  const principale = autre(e.emotion_principale, e.emotion_autre)
  const autres = l.filter((x) => x !== principale)
  return principale ? principale + ' (principale)' + (autres.length ? ', ' + autres.join(', ') : '') : l.join(', ')
}

export function inspirationLisible(e6: unknown): string {
  const i = obj(e6)
  if (i.a_inspiration !== 'Oui') return i.a_inspiration === 'Non' ? 'Aucune' : '—'
  const parts = [txt(i.titre_artiste), txt(i.lien)].filter((x) => x.trim())
  const aspects = liste(i.aspects).map((x) => autre(x, i.aspect_autre))
  return (parts.join(' — ') || '—') + (aspects.length ? ' (aime : ' + aspects.join(', ') + ')' : '')
}

/** Valeurs initiales des 10 sections (le récit reste vide), identiques au modèle de brief-modele. */
export function prerempli(q: QuestionnaireAdmin): Record<string, string> {
  const r = obj(q.responses)
  const e3 = obj(r.etape3)
  const e5 = obj(r.etape5)
  const sup = liste(obj(r.etape2).souvenirs_supplementaires).filter(Boolean)
  const det = DETAILS.filter(([k]) => ou(e3[k], '') !== '').map(([k, t]) => t + ' : ' + txt(e3[k]))
  const direction = [
    'Ambiance : ' + ou(e5.ambiance),
    'Style : ' + ou(autre(e5.style, e5.style_autre), 'au choix de CoachRedo Music'),
    'Voix : ' + ou(e5.voix),
    'Référence musicale : ' + inspirationLisible(r.etape6),
  ]
  return {
    destinataire: ou(q.beneficiaire_prenom, ''),
    relation: relationLisible(q),
    occasion: ou(q.occasion, ''),
    de_la_part: deLaPart(r, q),
    histoire: [ou(obj(r.etape2).souvenir_principal, ''), ...sup].filter(Boolean).join('\n\n'),
    details: det.join('\n'),
    message: ou(obj(r.etape4).message, ''),
    emotions: emotionsLisibles(r.etape4),
    direction_musicale: direction.join('\n'),
    points_particuliers: '',
    [RECIT_BRIEF.cle]: '',
  }
}

/** Même normalisation qu'admin.mjs : fins de ligne, espaces finaux, lignes vides multiples, bords. */
export function normaliserSection(v: unknown): string {
  return txt(v).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export type ErreurSection = { cle: string; titre: string; code: 'requis' | 'longueur' | 'type' }
export type AnalyseBrief = { ok: true; contenu: Record<string, string> } | { ok: false; erreurs: ErreurSection[] }

/**
 * Champs du formulaire → contenu à envoyer à music_admin_brief_enregistrer.
 * Règles de parserBrief : sections obligatoires non vides, longueur maximale,
 * sections facultatives vides omises, récit facultatif. Aucune clé inconnue.
 * La base revérifie tout (music_brief_contenu_erreur) : elle reste l'autorité.
 */
export function analyserFormulaire(champs: Record<string, unknown>): AnalyseBrief {
  const erreurs: ErreurSection[] = []
  const contenu: Record<string, string> = {}
  for (const s of [...SECTIONS_BRIEF, RECIT_BRIEF]) {
    const brut = champs[s.cle]
    if (brut !== undefined && brut !== null && typeof brut !== 'string') { erreurs.push({ cle: s.cle, titre: s.titre, code: 'type' }); continue }
    const t = normaliserSection(brut)
    if (t === '') { if (s.requis) erreurs.push({ cle: s.cle, titre: s.titre, code: 'requis' }); continue }
    if (longueur(t) > s.max) { erreurs.push({ cle: s.cle, titre: s.titre, code: 'longueur' }); continue }
    contenu[s.cle] = t
  }
  return erreurs.length ? { ok: false, erreurs } : { ok: true, contenu }
}

/** Code renvoyé par la base (« cle:requis », « cle:longueur », « structure »…) → section concernée. */
export function sectionDuChamp(champ: string | undefined): { titre: string; code: string } | null {
  if (!champ) return null
  const [cle, code] = champ.split(':')
  const s = [...SECTIONS_BRIEF, RECIT_BRIEF].find((x) => x.cle === cle)
  return s ? { titre: s.titre, code: code ?? '' } : { titre: 'structure du résumé', code: champ === 'structure' ? 'structure' : 'inconnu' }
}

export type EtatResume = 'aucun' | 'brouillon' | 'envoye' | 'correction_demandee' | 'valide'

/** État du résumé, mêmes règles qu'afficherSuivi. */
export function etatResume(s: Pick<Suivi, 'brief'>): EtatResume {
  const b = s.brief
  if (!b) return 'aucun'
  if (b.valide_le) return 'valide'
  if (b.correction_le) return 'correction_demandee'
  if (b.envoye_le) return 'envoye'
  return 'brouillon'
}

/**
 * Résumé final validé : renvoyé seulement si le client a validé ET que la
 * version validée est bien la version courante (sinon null : incohérence
 * à signaler, jamais un autre contenu affiché à la place).
 */
export function resumeFinal(s: Pick<Suivi, 'brief'>): { version: number; contenu: Record<string, string>; valide_le: string } | null {
  const b = s.brief
  if (!b || !b.valide_le || b.version_validee === null || b.version_validee !== b.version) return null
  return { version: b.version, contenu: b.contenu, valide_le: b.valide_le }
}

/** Texte brut du résumé final (copie ou téléchargement .txt), sections puis récit. */
export function texteResume(contenu: Record<string, string>): string {
  const l: string[] = []
  for (const s of SECTIONS_BRIEF) if (contenu[s.cle]) l.push('## ' + s.titre, contenu[s.cle], '')
  if (contenu[RECIT_BRIEF.cle]) l.push('## ' + RECIT_BRIEF.titre, contenu[RECIT_BRIEF.cle], '')
  return l.join('\n').trim() + '\n'
}
