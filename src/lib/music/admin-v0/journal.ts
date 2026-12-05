// ============================================================
// Music Admin Web V0 — journal serveur minimal (D2)
// ============================================================
// Une ligne par opération : action, référence CRM, code de résultat, horodatage.
// JAMAIS : lien, jeton, empreinte, référence Wave, motif, réponses, contenu du
// résumé, adresse e-mail, message d'erreur brut. Écrit sur la sortie du serveur.

import type { ActionAdmin, EvenementJournal } from './types'

const ACTIONS: ReadonlySet<ActionAdmin> = new Set<ActionAdmin>([
  'confirmer_paiement', 'regenerer_lien', 'revoquer_lien', 'annuler_commande',
  'lire_questionnaire', 'enregistrer_brief', 'envoyer_brief', 'lire_suivi',
])

/** Ligne de journal sûre : tout champ hors format attendu est remplacé. */
export function ligneJournal(e: EvenementJournal, maintenant: Date = new Date()): string {
  const action = ACTIONS.has(e.action) ? e.action : 'inconnue'
  const reference = /^CRM-\d{5}$/.test(e.reference) ? e.reference : 'CRM-?????'
  const resultat = e.resultat === 'ok' || /^[A-Z_]{2,40}$/.test(e.resultat) ? e.resultat : 'AUTRE'
  return JSON.stringify({ module: 'music-admin-v0', horodatage: maintenant.toISOString(), action, reference, resultat })
}

export function journalServeur(e: EvenementJournal): void {
  console.info(ligneJournal(e))
}
