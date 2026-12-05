// ============================================================
// Music Admin Web V0 — traduction sécurisée des erreurs (D1)
// ============================================================
// Module pur. Seuls des CODES connus sont traduits ; tout le reste devient
// un message générique. Jamais de message brut de la base, de Supabase ou
// d'une exception, jamais de donnée saisie, jamais de lien ni de jeton.

const MESSAGES: Record<string, string> = {
  // Entrées (validation locale, aucun appel effectué)
  REFERENCE_INVALIDE: 'Référence invalide : format attendu CRM-12345.',
  REF_WAVE_REQUISE: 'Indiquez la référence de la transaction Wave.',
  REF_WAVE_INVALIDE: 'La référence Wave contient des caractères non autorisés.',
  REF_WAVE_TROP_LONGUE: 'La référence Wave dépasse 120 caractères.',
  CONFIRMATION_REQUISE: 'Cochez la case de confirmation avant de valider.',
  MOTIF_INVALIDE: 'Le motif contient des caractères non autorisés.',
  MOTIF_TROP_LONG: 'Le motif dépasse 500 caractères.',
  RESUME_INVALIDE: 'Le résumé est incomplet : corrigez les sections signalées.',
  // Codes renvoyés par les fonctions SQL V0 (020, 021, 022)
  COMMANDE_INTROUVABLE: 'Aucune commande ne correspond à cette référence.',
  QUESTIONNAIRE_INTROUVABLE: 'Aucun questionnaire reçu pour cette commande.',
  STATUT_INCOMPATIBLE: 'Action impossible dans le statut actuel de la commande.',
  EMPREINTE_INVALIDE: 'Erreur interne de génération du lien : réessayez.',
  EMPREINTE_DEJA_UTILISEE: 'Erreur interne de génération du lien : réessayez.',
  BRIEF_INTROUVABLE: 'Aucun résumé enregistré : enregistrez une version avant de l’envoyer.',
  BRIEF_DEJA_VALIDE: 'Le résumé a déjà été validé par le client : il est verrouillé.',
  CORRECTION_EN_ATTENTE: 'Le client a demandé une correction : enregistrez d’abord une nouvelle version.',
  CONTENU_INVALIDE: 'Le résumé a été refusé par la base : une section est manquante, trop longue ou mal formée.',
  // Techniques
  ERREUR_TECHNIQUE: 'Erreur technique : l’opération n’a pas abouti. Vérifiez l’état de la commande avant de réessayer.',
  REPONSE_INATTENDUE: 'Réponse inattendue : vérifiez l’état de la commande avant de réessayer.',
  MODULE_INACTIF: 'Module indisponible.',
  ACCES_REFUSE: 'Accès refusé.',
  VERIFICATION_TOTP_REQUISE: 'Par sécurité, saisissez à nouveau le code de votre application d’authentification (valable 5 minutes pour les actions sensibles), puis recommencez.',
  // Codes de la migration 039 (C2 / L07)
  ENCAISSEMENT_FERME: 'Encaissement réel fermé : aucune confirmation de paiement réel n’est possible pour le moment.',
  COMMANDE_DE_RECETTE: 'Commande de RECETTE : elle ne peut jamais recevoir de paiement réel.',
  COMMANDE_NON_RECETTE: 'Confirmation simulée refusée : cette commande n’est pas une recette.',
  REF_WAVE_OBLIGATOIRE: 'Indiquez la référence de la transaction Wave.',
  REF_SIMULATION_INTERDITE: 'Une référence de simulation (E2E-SIMULATION-…) est interdite pour un paiement réel.',
  REF_WAVE_DEJA_UTILISEE: 'Cette référence Wave a déjà été utilisée pour une autre commande : vérifiez la transaction dans Wave.',
  OPERATION_EN_COURS: 'Une opération identique est déjà en cours sur cette commande : patientez quelques secondes, puis vérifiez la fiche avant de recommencer.',
}

export const CODES_CONNUS: readonly string[] = Object.keys(MESSAGES)

/** Statuts V0 (contrainte music_orders_statut_valide) : seuls ceux-ci peuvent être affichés. */
const STATUTS = new Set(['EN_ATTENTE_PAIEMENT', 'PAYÉE', 'QUESTIONNAIRE_REÇU', 'BRIEF_À_VALIDER', 'BRIEF_VALIDÉ', 'EN_PRODUCTION', 'PRÊTE_À_LIVRER', 'LIVRÉE', 'ANNULÉE'])

export function statutAffichable(statut: unknown): string | undefined {
  return typeof statut === 'string' && STATUTS.has(statut) ? statut : undefined
}

export function messageErreur(code: unknown, statut?: unknown): string {
  const c = typeof code === 'string' && Object.prototype.hasOwnProperty.call(MESSAGES, code) ? code : 'ERREUR_TECHNIQUE'
  const st = c === 'STATUT_INCOMPATIBLE' ? statutAffichable(statut) : undefined
  return MESSAGES[c] + (st ? ' (statut actuel : ' + st + ')' : '')
}

/** Code sûr : un code inconnu devient ERREUR_TECHNIQUE (le texte inconnu n'est jamais propagé). */
export function codeSur(code: unknown): string {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(MESSAGES, code) ? code : 'ERREUR_TECHNIQUE'
}
