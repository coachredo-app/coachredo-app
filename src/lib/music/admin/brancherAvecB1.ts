// ============================================================
// Music Admin — composition B1 autour du branchement AAL2 P3 existant
// ============================================================
// B1 (mission QG APP-ADMIN-B1-P3-N7-01, 23/12) n'est PAS intégré à l'intérieur du
// module `garde/` : ce dernier est volontairement « sans capacité métier » (aucun
// `.rpc(`, aucun identifiant `music_`, aucun `fetch` hors `verificationJwt.ts`/
// `sessionServeur.ts` — contrainte vérifiée par le test statique T29 de
// `garde/garde.test.ts`, inchangé). B1 appelle une RPC `music_` : il est donc composé
// ICI, EN DEHORS de `garde/`, en enveloppant la décision déjà rendue par
// `creerBranchement()` (inchangé lui aussi) — jamais à la place, jamais avant elle.
//
// B1 n'est consulté QUE si la garde existante a déjà autorisé (défense en
// profondeur additionnelle, jamais un chemin d'accès alternatif). Appel sous le
// jeton de l'utilisateur authentifié (clé anonyme + Authorization: Bearer <jeton>),
// jamais `service_role`. Toute indisponibilité ou refus → refus, avec
// `reauthentificationTotp: true` (une nouvelle session doit être établie).
//
// C-1 (correctif du 23/12, revue indépendante) — Journalisation finale :
// `base.decider()` journalise déjà SA PROPRE décision (intermédiaire, P3 seul),
// via `deps.journaliser` interne à `garde/` — inchangé. Cette décision intermédiaire
// peut différer de la décision FINALE composée (ex. P3 autorise, B1 refuse) : sans
// trace dédiée, le journal P3 affirmerait à tort un accès autorisé. Ce fichier écrit
// donc, pour CHAQUE appel à `decider()`, une trace finale séparée et toujours
// présente — refus préalable P3, refus B1, erreur B1, indisponibilité B1, ou
// autorisation finale — jamais de JWT/jeton/secret/donnée client, uniquement des
// identifiants abrégés déjà produits par la garde (`contexte.userId`/`sessionAbregee`).
// Fermeture sûre : un échec de l'écriture de CETTE trace convertit une autorisation
// finale en refus — même discipline que `garde/garde.ts` (« aucune action sans
// trace »), jamais l'inverse (un refus déjà décidé le reste si la trace échoue).

import { createClient } from '@supabase/supabase-js'
import { creerBranchement, type AccesDemande, type DecisionAcces, type OptionsBranchement } from './branchement'

/** C-2 — diagnostic interne B1, plus précis qu'un simple booléen, sans toucher au
 *  contrat `garde/` ni à l'interface publique `DecisionAcces` (le motif renvoyé à
 *  l'appelant reste `AAL_INSUFFISANT`, déjà existant). Sert uniquement à distinguer,
 *  dans la trace finale, un refus constaté en base d'une indisponibilité technique. */
type DiagnosticB1 = { etat: 'AUTORISE' } | { etat: 'REFUS' } | { etat: 'INDISPONIBLE' }

async function diagnostiquerB1(options: OptionsBranchement, jeton: string): Promise<DiagnosticB1> {
  try {
    const urlProjet = options.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
    const cleAnon = options.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
    if (!urlProjet || !cleAnon) return { etat: 'INDISPONIBLE' }
    const fetchBase = options.fetch ?? fetch
    const fetchAvecJeton: typeof fetch = (entree, init) =>
      fetchBase(entree, { ...(init ?? {}), headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${jeton}` } })
    const client = createClient(urlProjet, cleAnon, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchAvecJeton },
    })
    const { data, error } = await client.rpc('music_admin_session_aal2')
    if (error) return { etat: 'INDISPONIBLE' }
    return data === true ? { etat: 'AUTORISE' } : { etat: 'REFUS' }
  } catch {
    return { etat: 'INDISPONIBLE' }
  }
}

type TraceFinale = Readonly<{
  v: 1
  id: string
  t: string
  etape: 'COMPOSEE'
  /** Corrèle sans dupliquer : `DecisionAcces` (branchement.ts) n'expose plus
   *  `userId`/`sessionAbregee` au-delà de la garde elle-même — par construction,
   *  jamais une fuite ajoutée ici. */
  idDecisionP3: string | null
  decisionP3: 'AUTORISE' | 'REFUSE'
  decisionFinale: 'AUTORISE' | 'REFUSE'
  motifFinal: 'REFUS_P3' | 'B1_REFUS' | 'B1_INDISPONIBLE' | 'ERREUR_INTERNE' | null
}>

function construireTraceFinale(p: {
  idDecisionP3: string | null
  decisionP3: 'AUTORISE' | 'REFUSE'
  decisionFinale: 'AUTORISE' | 'REFUSE'
  motifFinal: TraceFinale['motifFinal']
}): TraceFinale {
  return Object.freeze({
    v: 1,
    id: crypto.randomUUID(),
    t: new Date().toISOString(),
    etape: 'COMPOSEE',
    idDecisionP3: p.idDecisionP3,
    decisionP3: p.decisionP3,
    decisionFinale: p.decisionFinale,
    motifFinal: p.decisionFinale === 'AUTORISE' ? null : p.motifFinal,
  })
}

export function creerBranchementAvecB1(options: OptionsBranchement) {
  const base = creerBranchement(options)
  const ecrire = options.ecrireJournal ?? ((l: string) => console.info(l))

  async function journaliserFinale(trace: Parameters<typeof construireTraceFinale>[0]): Promise<void> {
    const entree = construireTraceFinale(trace)
    ecrire('[music-admin-b1] ' + JSON.stringify(entree))
  }

  async function journaliserSansLever(trace: Parameters<typeof construireTraceFinale>[0]): Promise<void> {
    try {
      await journaliserFinale(trace)
    } catch {
      // Volontairement ignoré : un refus reste un refus même si sa trace échoue
      // (fermeture sûre dans un seul sens — cf. en-tête du fichier).
    }
  }

  async function decider(acces: AccesDemande, reference: string | null): Promise<DecisionAcces> {
    const d = await base.decider(acces, reference)

    if (!d.autorise) {
      // Refus préalable P3 : B1 n'est jamais consulté. Trace finale tout de même
      // écrite — garantit qu'il existe TOUJOURS une trace finale par décision.
      await journaliserSansLever({ idDecisionP3: null, decisionP3: 'REFUSE', decisionFinale: 'REFUSE', motifFinal: 'REFUS_P3' })
      return d
    }

    let jeton: string | null = null
    try { jeton = await options.lireJeton() } catch { jeton = null }
    if (!jeton) {
      await journaliserSansLever({ idDecisionP3: d.idDecision, decisionP3: 'AUTORISE', decisionFinale: 'REFUSE', motifFinal: 'ERREUR_INTERNE' })
      return { autorise: false, motif: 'ERREUR_INTERNE', reauthentificationTotp: false }
    }

    const diagnostic = await diagnostiquerB1(options, jeton)
    if (diagnostic.etat !== 'AUTORISE') {
      const motifFinal = diagnostic.etat === 'INDISPONIBLE' ? 'B1_INDISPONIBLE' : 'B1_REFUS'
      await journaliserSansLever({ idDecisionP3: d.idDecision, decisionP3: 'AUTORISE', decisionFinale: 'REFUSE', motifFinal })
      // Motif renvoyé à l'appelant inchangé (AAL_INSUFFISANT, déjà existant dans le
      // contrat `garde/`) — seule la trace interne distingue REFUS vs INDISPONIBLE.
      return { autorise: false, motif: 'AAL_INSUFFISANT', reauthentificationTotp: true }
    }

    // Autorisation finale : la trace DOIT réussir, sinon fermeture sûre (refus).
    try {
      await journaliserFinale({ idDecisionP3: d.idDecision, decisionP3: 'AUTORISE', decisionFinale: 'AUTORISE', motifFinal: null })
    } catch {
      return { autorise: false, motif: 'ERREUR_INTERNE', reauthentificationTotp: false }
    }
    return d
  }

  return { decider }
}
