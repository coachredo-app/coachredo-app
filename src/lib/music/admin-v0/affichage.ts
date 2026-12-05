// ============================================================
// Music Admin Web V0 — mise en forme et actions disponibles (D2)
// ============================================================
// Module pur. Libellés, dates, texte copiable du questionnaire (mêmes règles
// qu'afficherQuestionnaire d'admin.mjs) et actions proposées selon le statut,
// alignées sur les conditions des fonctions SQL V0 (la base reste l'autorité).

import type { QuestionnaireAdmin, Suivi } from './types'
import { DETAILS, deLaPart, emotionsLisibles, inspirationLisible, relationLisible } from './brief'

export const LIBELLES_STATUT: Record<string, string> = {
  EN_ATTENTE_PAIEMENT: 'En attente de paiement',
  'PAYÉE': 'Payée — questionnaire à remplir',
  'QUESTIONNAIRE_REÇU': 'Questionnaire reçu',
  'BRIEF_À_VALIDER': 'Résumé envoyé, à valider par le client',
  'BRIEF_VALIDÉ': 'Résumé validé par le client',
  EN_PRODUCTION: 'En production',
  'PRÊTE_À_LIVRER': 'Prête à livrer',
  'LIVRÉE': 'Livrée',
  'ANNULÉE': 'Annulée',
}

export function libelleStatut(statut: string): string {
  return LIBELLES_STATUT[statut] ?? 'Statut inconnu'
}

/** Date lisible, heure de Dakar (UTC), comme le Terminal V0. */
export function dateLisible(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(d) + ' (heure de Dakar)'
}

const STATUTS_QUESTIONNAIRE_RECU = new Set(['QUESTIONNAIRE_REÇU', 'BRIEF_À_VALIDER', 'BRIEF_VALIDÉ', 'EN_PRODUCTION', 'PRÊTE_À_LIVRER', 'LIVRÉE'])

export interface ActionsDisponibles {
  /** music_confirmer_paiement : EN_ATTENTE_PAIEMENT uniquement. */
  confirmerPaiement: boolean
  /** music_regenerer_lien_questionnaire : commande payée et non annulée. */
  regenererLien: boolean
  /** music_revoquer_lien_questionnaire : proposé si payée et non annulée. */
  revoquerLien: boolean
  /** music_annuler_commande : EN_ATTENTE_PAIEMENT ou PAYÉE uniquement. */
  annuler: boolean
  /** Réponses consultables (questionnaire envoyé). */
  questionnaire: boolean
  /** Résumé : préparation, versions, envoi, validation, résumé final. */
  resume: boolean
}

export function actionsDisponibles(s: Pick<Suivi, 'statut' | 'paye_le' | 'questionnaire_envoye_le' | 'nature' | 'encaissement_ouvert'>): ActionsDisponibles {
  const annulee = s.statut === 'ANNULÉE'
  const payee = !!s.paye_le && !annulee
  const recu = !annulee && (!!s.questionnaire_envoye_le || STATUTS_QUESTIONNAIRE_RECU.has(s.statut))
  return {
    // ADMIN-02 (039) : paiement RÉEL seulement pour une commande commerciale, encaissement ouvert.
    // Une recette n'est jamais confirmée depuis le web (aucune simulation dans l'interface).
    // La base reste la protection définitive (COMMANDE_DE_RECETTE, ENCAISSEMENT_FERME).
    confirmerPaiement: s.statut === 'EN_ATTENTE_PAIEMENT' && s.nature === 'commerciale' && s.encaissement_ouvert === true,
    regenererLien: payee,
    revoquerLien: payee,
    annuler: s.statut === 'EN_ATTENTE_PAIEMENT' || s.statut === 'PAYÉE',
    questionnaire: recu,
    resume: recu,
  }
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {})
const ou = (v: unknown, defaut = '—'): string => (typeof v === 'string' && v.trim() !== '' ? v : defaut)
const autre = (v: unknown, p: unknown): string => (v === 'Autre' && typeof p === 'string' && p ? p : typeof v === 'string' ? v : '')

export interface BlocQuestionnaire { titre: string; lignes: string[] }

/** Réponses structurées pour l'affichage (mêmes rubriques et libellés que le Terminal V0). */
export function blocsQuestionnaire(q: QuestionnaireAdmin): BlocQuestionnaire[] {
  const r = obj(q.responses)
  const e2 = obj(r.etape2), e3 = obj(r.etape3), e4 = obj(r.etape4), e5 = obj(r.etape5)
  const sup = Array.isArray(e2.souvenirs_supplementaires) ? e2.souvenirs_supplementaires.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
  const det = DETAILS.filter(([k]) => ou(e3[k], '') !== '').map(([k, t]) => t + ' : ' + String(e3[k]))
  return [
    { titre: 'Pour qui', lignes: ['Bénéficiaire : ' + ou(q.beneficiaire_prenom), 'Relation : ' + relationLisible(q), 'Occasion : ' + ou(q.occasion), 'De la part de : ' + deLaPart(r, q)] },
    { titre: 'Souvenirs', lignes: ['Souvenir principal :', ou(e2.souvenir_principal), ...(sup.length ? sup.flatMap((s, i) => ['Autre souvenir ' + (i + 1) + ' :', s]) : ['Souvenirs facultatifs : aucun'])] },
    { titre: 'Petits détails', lignes: det.length ? det : ['Aucun'] },
    { titre: 'Message central', lignes: [ou(e4.message), 'Émotions : ' + emotionsLisibles(r.etape4)] },
    { titre: 'La chanson', lignes: ['Ambiance : ' + ou(e5.ambiance), 'Style : ' + ou(autre(e5.style, e5.style_autre), 'non précisé'), 'Voix : ' + ou(e5.voix), 'Référence musicale : ' + inspirationLisible(r.etape6)] },
  ]
}

/** Texte brut copiable des réponses (sans coordonnées : la fonction V0 n'en renvoie pas). */
export function texteQuestionnaire(q: QuestionnaireAdmin): string {
  const l = ['Questionnaire ' + q.reference + ' — reçu le ' + dateLisible(q.envoye_le)]
  for (const b of blocsQuestionnaire(q)) l.push('', '── ' + b.titre + ' ──', ...b.lignes)
  l.push('', 'Consentement : ' + dateLisible(q.consentement_le) + ' (version ' + ou(q.consentement_version) + ')')
  return l.join('\n') + '\n'
}
