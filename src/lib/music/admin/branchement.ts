// ============================================================
// Music Admin — branchement de la garde AAL2 P3 (ADMIN-02)
// ============================================================
// Cœur sans dépendance Next (testable hors ligne). Il assemble la
// configuration, les adaptateurs (WebCrypto/JWKS, session serveur) et le
// journal de la garde, puis décide pour une consultation ou une action.
// Le client privilégié n'est JAMAIS créé ici : l'appelant ne le crée
// qu'après une décision `autorise: true`.
//
// Refus par défaut : module inactif, configuration invalide, jeton
// illisible, exception → refus. Les adaptateurs sont créés une fois par
// configuration (cache JWKS partagé entre les requêtes d'une instance).

import { construireConfiguration } from './garde/configuration'
import type { ActionSensible, ConfigurationGarde, DecisionGarde, DependancesGarde, MotifRefus } from './garde/contrat'
import { ACTION_LECTURE } from './garde/contrat'
import { evaluerGardeMusicAdmin, evaluerLectureMusicAdmin } from './garde/garde'
import { creerJournalSortieStandard } from './garde/journal'
import { creerVerificateurSession } from './garde/sessionServeur'
import { creerVerificateurJwt } from './garde/verificationJwt'

export type AccesDemande = ActionSensible | typeof ACTION_LECTURE

// B1_REFUS / B1_INDISPONIBLE (GO4B 25/12) : motifs externes distincts de l'AAL1
// natif (`AAL_INSUFFISANT`, défini dans `garde/contrat.ts`, inchangé) — un échec
// B1 constaté alors que P3 a déjà confirmé aal2 ne doit jamais être confondu avec
// « session réellement non aal2 », pour ne pas rediriger à tort vers /admin/mfa
// (cf. garde-pages.ts, inchangé — ces motifs y tombent déjà dans la branche
// notFound() existante pour « tout autre motif »).
export type RefusAcces = {
  autorise: false
  motif: MotifRefus | 'MODULE_INACTIF' | 'B1_REFUS' | 'B1_INDISPONIBLE'
  reauthentificationTotp: boolean
}
export type DecisionAcces = { autorise: true; idDecision: string; ageTotpS: number } | RefusAcces

export type OptionsBranchement = Readonly<{
  env: Record<string, string | undefined>
  /** Lit le jeton d'accès de la session courante (cookie) ; null si absent. Non vérifié ici. */
  lireJeton: () => Promise<string | null>
  fetch?: typeof fetch
  horlogeMs?: () => number
  ecrireJournal?: (ligne: string) => void
}>

type Adaptateurs = { cle: string; deps: DependancesGarde }

export function creerBranchement(options: OptionsBranchement) {
  const horloge = options.horlogeMs ?? (() => Date.now())
  let adaptateurs: Adaptateurs | null = null

  function preparer(configuration: ConfigurationGarde): DependancesGarde {
    const urlProjet = options.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
    const cleAnon = options.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
    const cle = [configuration.adminUserId, configuration.emetteur, urlProjet].join('|')
    if (adaptateurs && adaptateurs.cle === cle) return adaptateurs.deps
    const jwt = creerVerificateurJwt({
      urlJwks: configuration.urlJwks,
      fetch: options.fetch ?? fetch,
      horlogeMs: horloge,
      delaiMs: configuration.delaiDependanceMs,
      ttlS: configuration.ttlJwksS,
      rafraichissementMinS: configuration.rafraichissementMinS,
    })
    const session = creerVerificateurSession({
      urlProjet,
      cleAnon,
      fetch: options.fetch,
      delaiMs: configuration.delaiDependanceMs,
      horlogeMs: horloge,
      surRejetJeton: jwt.purgerCache,
    })
    const deps: DependancesGarde = Object.freeze({
      configuration,
      verifierJwt: jwt.verifierJwt,
      verifierSessionServeur: session.verifierSessionServeur,
      journaliser: creerJournalSortieStandard(options.ecrireJournal),
    })
    adaptateurs = { cle, deps }
    return deps
  }

  async function decider(acces: AccesDemande, reference: string | null): Promise<DecisionAcces> {
    if (options.env.MUSIC_ADMIN_WEB_ENABLED !== 'true') return { autorise: false, motif: 'MODULE_INACTIF', reauthentificationTotp: false }
    try {
      const configuration = construireConfiguration(options.env)
      if (!configuration) return { autorise: false, motif: 'CONFIG_INVALIDE', reauthentificationTotp: false }
      // Le projet Supabase doit être celui de l'émetteur configuré (aucune confusion de projet).
      const urlProjet = options.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
      if (!urlProjet || configuration.emetteur !== urlProjet.replace(/\/+$/, '') + '/auth/v1' || !options.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        return { autorise: false, motif: 'CONFIG_INVALIDE', reauthentificationTotp: false }
      }
      const deps = preparer(configuration)
      let jeton: string | null = null
      try {
        jeton = await options.lireJeton()
      } catch {
        jeton = null
      }
      const maintenantS = Math.floor(horloge() / 1000)
      const d: DecisionGarde =
        acces === ACTION_LECTURE
          ? await evaluerLectureMusicAdmin({ jetonAcces: jeton, action: ACTION_LECTURE, reference, maintenantS }, deps)
          : await evaluerGardeMusicAdmin({ jetonAcces: jeton, action: acces, reference, maintenantS }, deps)
      return d.autorise
        ? { autorise: true, idDecision: d.contexte.idDecision, ageTotpS: d.contexte.ageTotpS }
        : { autorise: false, motif: d.motif, reauthentificationTotp: d.reauthentificationTotp }
    } catch {
      return { autorise: false, motif: 'ERREUR_INTERNE', reauthentificationTotp: false }
    }
  }

  return { decider }
}
