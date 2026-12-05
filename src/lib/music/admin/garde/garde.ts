// ============================================================
// Garde serveur Music Admin — evaluerGardeMusicAdmin (contrat v3 §2.3, v3.1)
// ============================================================
// Refus par défaut. Aucune capacité métier : le module ne reçoit ni
// client privilégié ni fonction d'opération, et renvoie une décision
// gelée composée uniquement de valeurs primitives. L'opération éventuelle
// reste chez l'appelant (branchement futur, GO distinct).

import { ACTION_LECTURE, ACTIONS_SENSIBLES } from './contrat'
import type {
  DecisionGarde,
  DependanceEnCause,
  DependancesGarde,
  EntreeGarde,
  EntreeLecture,
  MotifRefus,
} from './contrat'
import { configurationValide, estUuid } from './configuration'
import { construireEntreeJournal } from './journal'

const REAUTH: ReadonlySet<MotifRefus> = new Set([
  'AAL_INSUFFISANT',
  'TOTP_ABSENT',
  'TOTP_AMBIGU',
  'TOTP_TROP_ANCIEN',
  'TOTP_FUTUR',
])

type Etat = { userId: string | null; sessionId: string | null; ageTotp: number | null; dep: DependanceEnCause | null }
type Issue = { autorise: true } | { autorise: false; motif: MotifRefus }
/** Politique : actions admises et exigence de récence TOTP (300 s pour toute action sensible). */
type Politique = Readonly<{ actions: readonly unknown[]; recence: boolean }>
const POLITIQUE_ACTION: Politique = Object.freeze({ actions: ACTIONS_SENSIBLES, recence: true })
const POLITIQUE_LECTURE: Politique = Object.freeze({ actions: [ACTION_LECTURE], recence: false })

function audienceValide(aud: unknown): boolean {
  if (aud === 'authenticated') return true
  return Array.isArray(aud) && aud.length === 1 && aud[0] === 'authenticated'
}

async function evaluer(entree: EntreeGarde | EntreeLecture, deps: DependancesGarde, etat: Etat, politique: Politique): Promise<Issue> {
  const refus = (motif: MotifRefus): Issue => ({ autorise: false, motif })
  const c = deps.configuration

  // 1. Configuration et entrée
  if (!configurationValide(c)) return refus('CONFIG_INVALIDE')
  if (!politique.actions.includes(entree.action)) return refus('ERREUR_INTERNE')
  if (!Number.isInteger(entree.maintenantS) || entree.maintenantS <= 0) return refus('ERREUR_INTERNE')
  const maintenant = entree.maintenantS

  // 2. Jeton
  if (typeof entree.jetonAcces !== 'string' || entree.jetonAcces.length === 0) return refus('JETON_ABSENT')
  const jeton = entree.jetonAcces

  // 3. Vérification cryptographique locale (ES256, JWKS)
  const rj = await deps.verifierJwt(jeton, maintenant)
  if (!rj.ok) {
    if (rj.motif === 'DEPENDANCE_INDISPONIBLE') etat.dep = 'JWKS'
    return refus(rj.motif)
  }
  const claims = rj.claims

  // 4. Claims non contrôlés par les bibliothèques
  if (!audienceValide(claims.aud)) return refus('AUDIENCE_INVALIDE')
  if (claims.iss !== c.emetteur) return refus('EMETTEUR_INVALIDE')
  if (!estUuid(claims.sub)) return refus('JETON_MALFORME')
  const sub = claims.sub.toLowerCase()
  etat.userId = sub
  if (!estUuid(claims.session_id)) return refus('SESSION_ABSENTE')
  etat.sessionId = claims.session_id.toLowerCase()
  // Défense complémentaire, non discriminante démontrée (addendum v3.1 §1).
  if (claims.client_id !== undefined || claims.scope !== undefined) return refus('JETON_CLIENT_OAUTH')

  // 5. Session active, vérifiée par le serveur d'authentification
  const rs = await deps.verifierSessionServeur(jeton)
  if (!rs.ok) {
    if (rs.motif === 'DEPENDANCE_INDISPONIBLE') etat.dep = 'AUTH'
    return refus(rs.motif)
  }

  // 6. Cohérence
  if (rs.userId !== sub || rs.banni) return refus('UTILISATEUR_INCOHERENT')

  // 7. Rôle (source autoritative : identifiant configuré côté serveur)
  if (rs.userId !== c.adminUserId.toLowerCase()) return refus('NON_ADMIN')

  // 8. Niveau
  if (claims.aal !== 'aal2') return refus('AAL_INSUFFISANT')

  // 9. Récence TOTP propre à la session
  const amr = claims.amr
  if (amr === undefined) return refus('TOTP_ABSENT')
  if (!Array.isArray(amr)) return refus('TOTP_AMBIGU')
  const totp = amr.filter(
    (e) => typeof e === 'object' && e !== null && (e as Record<string, unknown>).method === 'totp',
  ) as Record<string, unknown>[]
  if (totp.length === 0) return refus('TOTP_ABSENT')
  if (totp.length > 1) return refus('TOTP_AMBIGU')
  const horodatage = totp[0].timestamp
  if (typeof horodatage !== 'number' || !Number.isInteger(horodatage) || horodatage <= 0) return refus('TOTP_AMBIGU')
  if (horodatage > maintenant + c.toleranceFuturS) return refus('TOTP_FUTUR')
  const age = maintenant - horodatage
  if (politique.recence && age > c.fenetreTotpS) return refus('TOTP_TROP_ANCIEN')
  etat.ageTotp = age

  return { autorise: true }
}

function geler<T>(o: T): T {
  if (typeof o === 'object' && o !== null) {
    for (const v of Object.values(o)) geler(v)
    Object.freeze(o)
  }
  return o
}

export async function evaluerGardeMusicAdmin(entree: EntreeGarde, deps: DependancesGarde): Promise<DecisionGarde> {
  return decider(entree, deps, POLITIQUE_ACTION)
}

/** ADMIN-02 : consultation (lecture seule), même chaîne sans fenêtre de récence de 300 s. */
export async function evaluerLectureMusicAdmin(entree: EntreeLecture, deps: DependancesGarde): Promise<DecisionGarde> {
  return decider(entree, deps, POLITIQUE_LECTURE)
}

async function decider(entree: EntreeGarde | EntreeLecture, deps: DependancesGarde, politique: Politique): Promise<DecisionGarde> {
  const idDecision = crypto.randomUUID()
  const etat: Etat = { userId: null, sessionId: null, ageTotp: null, dep: null }
  let issue: Issue
  try {
    issue = await evaluer(entree, deps, etat, politique)
  } catch {
    issue = { autorise: false, motif: 'ERREUR_INTERNE' }
  }

  const maintenantS = Number.isInteger(entree?.maintenantS) && entree.maintenantS > 0 ? entree.maintenantS : Math.floor(Date.now() / 1000)
  try {
    await deps.journaliser(
      construireEntreeJournal({
        id: idDecision,
        maintenantS,
        action: entree?.action,
        reference: entree?.reference,
        decision: issue.autorise ? 'AUTORISE' : 'REFUSE',
        motif: issue.autorise ? null : issue.motif,
        userId: etat.userId,
        sessionId: etat.sessionId,
        ageTotp: etat.ageTotp,
        dep: etat.dep,
      }),
    )
  } catch {
    // Aucune action sans trace : une autorisation devient un refus ; un refus reste un refus.
    if (issue.autorise) issue = { autorise: false, motif: 'ERREUR_INTERNE' }
  }

  if (issue.autorise) {
    return geler({
      autorise: true as const,
      contexte: {
        userId: etat.userId as string,
        sessionAbregee: (etat.sessionId as string).slice(0, 8),
        ageTotpS: etat.ageTotp as number,
        idDecision,
      },
    })
  }
  return geler({
    autorise: false as const,
    motif: issue.motif,
    reauthentificationTotp: REAUTH.has(issue.motif),
    idDecision,
  })
}
