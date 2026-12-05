// ============================================================
// Garde serveur Music Admin — types du contrat AAL2 P3 v3 / v3.1
// ============================================================
// Module autonome, sans capacité métier : il ne reçoit aucun client
// privilégié, aucune fonction d'opération et ne renvoie que des données.
// Référence : CONTRAT_GARDE_AAL2_P3_v3.md + addendum v3.1 (QG Music).

export const ACTIONS_SENSIBLES = [
  'CONFIRMER',
  'RECETTE',
  'ANNULER',
  'REGENERER',
  'REVOQUER',
  'BRIEF_ENREGISTRER',
  'BRIEF_ENVOYER',
] as const
export type ActionSensible = (typeof ACTIONS_SENSIBLES)[number]

/**
 * ADMIN-02 — consultation (pages en lecture : fiche, questionnaire, résumé, suivi).
 * Même chaîne de contrôle que les actions sensibles (ES256/JWKS, claims, session
 * active vérifiée par le serveur, administrateur, aal2, exactement une entrée TOTP
 * non future), SANS la fenêtre de récence de 300 s : la consultation est bornée par
 * la durée du jeton d'accès. Toute écriture reste soumise à la fenêtre de 300 s.
 */
export const ACTION_LECTURE = 'CONSULTER' as const
export type ActionGarde = ActionSensible | typeof ACTION_LECTURE

export const MOTIFS_REFUS = [
  'CONFIG_INVALIDE',
  'JETON_ABSENT',
  'JETON_MALFORME',
  'ALGORITHME_REFUSE',
  'SIGNATURE_INVALIDE',
  'JETON_EXPIRE',
  'AUDIENCE_INVALIDE',
  'EMETTEUR_INVALIDE',
  'JETON_CLIENT_OAUTH',
  'SESSION_ABSENTE',
  'SESSION_REVOQUEE',
  'UTILISATEUR_INCOHERENT',
  'NON_ADMIN',
  'AAL_INSUFFISANT',
  'TOTP_ABSENT',
  'TOTP_AMBIGU',
  'TOTP_TROP_ANCIEN',
  'TOTP_FUTUR',
  'DEPENDANCE_INDISPONIBLE',
  'ERREUR_INTERNE',
] as const
export type MotifRefus = (typeof MOTIFS_REFUS)[number]

export type EntreeGarde = Readonly<{
  jetonAcces: string | null
  action: ActionSensible
  reference: string | null
  maintenantS: number
}>

export type ConfigurationGarde = Readonly<{
  adminUserId: string
  emetteur: string
  urlJwks: string
  audience: 'authenticated'
  algorithme: 'ES256'
  fenetreTotpS: 300
  toleranceFuturS: 5
  delaiDependanceMs: 3000
  ttlJwksS: 600
  rafraichissementMinS: 60
}>

export type ResultatJwt =
  | { ok: true; claims: Readonly<Record<string, unknown>> }
  | {
      ok: false
      motif: 'JETON_MALFORME' | 'ALGORITHME_REFUSE' | 'SIGNATURE_INVALIDE' | 'JETON_EXPIRE' | 'DEPENDANCE_INDISPONIBLE'
    }

export type ResultatSession =
  | { ok: true; userId: string; banni: boolean }
  | { ok: false; motif: 'SESSION_REVOQUEE' | 'SIGNATURE_INVALIDE' | 'DEPENDANCE_INDISPONIBLE' }

export type DependanceEnCause = 'JWKS' | 'AUTH'

export type EntreeJournal = Readonly<{
  v: 1
  id: string
  t: string
  action: ActionGarde | 'INVALIDE'
  ref: string
  decision: 'AUTORISE' | 'REFUSE'
  motif: MotifRefus | null
  u8: string | null
  s8: string | null
  ageTotp: number | null
  dep: DependanceEnCause | null
}>

export type EntreeLecture = Readonly<{
  jetonAcces: string | null
  action: typeof ACTION_LECTURE
  reference: string | null
  maintenantS: number
}>

export type DependancesGarde = Readonly<{
  configuration: ConfigurationGarde
  verifierJwt: (jeton: string, maintenantS: number) => Promise<ResultatJwt>
  verifierSessionServeur: (jeton: string) => Promise<ResultatSession>
  journaliser: (entree: EntreeJournal) => Promise<void>
}>

export type DecisionGarde = Readonly<
  | {
      autorise: true
      contexte: Readonly<{ userId: string; sessionAbregee: string; ageTotpS: number; idDecision: string }>
    }
  | { autorise: false; motif: MotifRefus; reauthentificationTotp: boolean; idDecision: string }
>
