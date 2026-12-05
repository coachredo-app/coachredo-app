// ============================================================
// Music Admin Web V0 — types partagés (MUSIC-ADMIN-WEB-MVP, D1)
// ============================================================
// Module pur. Décrit uniquement ce que renvoient les fonctions SQL V0
// existantes (migrations 020, 021, 022, 029) : aucune nouvelle fonction SQL.

/** Client minimal : `createServiceClient()` côté serveur, ou un faux client dans les tests. */
export interface ClientRpc {
  rpc(nom: string, params: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>
}

/** Résultat d'une opération : jamais d'erreur brute, toujours un code connu et un message lisible. */
export type Resultat<T> =
  | { ok: true; valeur: T }
  | { ok: false; code: string; message: string; statut?: string; champ?: string }

/** Événement de journal serveur : AUCUNE donnée personnelle, AUCUN lien, AUCUN jeton. */
export interface EvenementJournal {
  action: ActionAdmin
  reference: string
  resultat: 'ok' | string
}

export type ActionAdmin =
  | 'confirmer_paiement'
  | 'regenerer_lien'
  | 'revoquer_lien'
  | 'annuler_commande'
  | 'lire_questionnaire'
  | 'enregistrer_brief'
  | 'envoyer_brief'
  | 'lire_suivi'

/**
 * État renvoyé par une Server Action au formulaire. `lien` : présent UNE fois,
 * juste après génération ; jamais stocké, jamais journalisé, perdu au rechargement.
 */
export interface EtatAction {
  ok: boolean | null
  message: string
  lien?: string
  expireLe?: string | null
  version?: number
  erreurs?: string[]
  /** ADMIN-02 : la garde demande une nouvelle vérification TOTP (récence > 300 s ou AAL1). */
  reauth?: boolean
  /** ADMIN-02B (A1-B) : l'opération a rendu invalide tout lien de ce type déjà affiché. */
  lienInvalide?: 'questionnaire' | 'resume'
}

export const ETAT_INITIAL: EtatAction = { ok: null, message: '' }

/** Version du brief telle que renvoyée par music_admin_brief_suivi (022). */
export interface BriefCourant {
  version: number
  contenu: Record<string, string>
  cree_le: string | null
  maj_le: string | null
  envoye_le: string | null
  correction: string | null
  correction_le: string | null
  valide_le: string | null
  version_validee: number | null
  consentement_version: string | null
}

export interface VersionBrief {
  version: number
  envoye_le: string | null
  correction: string | null
  correction_le: string | null
  valide_le: string | null
}

/** Réponse de music_admin_brief_suivi (022). */
export interface Suivi {
  reference: string
  statut: string
  paye_le: string | null
  questionnaire_envoye_le: string | null
  brief: BriefCourant | null
  versions: VersionBrief[]
  /** Migration 039 (C2 / L07) : null si absent de la réponse (refus par défaut des actions de paiement). */
  nature?: 'commerciale' | 'recette' | null
  paiement_nature?: 'reel' | 'simule' | null
  vente_reelle?: boolean | null
  encaissement_ouvert?: boolean | null
}

/** Réponse de music_admin_questionnaire (022). */
export interface QuestionnaireAdmin {
  reference: string
  statut: string
  beneficiaire_prenom: string | null
  relation: string | null
  relation_autre: string | null
  occasion: string | null
  client_prenom: string | null
  responses: Record<string, unknown>
  envoye_le: string | null
  consentement_le: string | null
  consentement_version: string | null
}
