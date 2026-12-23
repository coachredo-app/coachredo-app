// ============================================================
// Music Admin — tests HORS LIGNE du branchement AAL2 P3 (ADMIN-02)
// ============================================================
// Branchement réel (creerBranchement) + garde réelle + adaptateurs réels
// (WebCrypto ES256, @supabase/supabase-js) ; seuls le réseau (fetch) et le
// jeton de session sont simulés. Données EXCLUSIVEMENT FICTIVES.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creerBranchement } from '../../src/lib/music/admin/branchement'
import { creerLimiteTotp, FENETRES_TOTP } from '../../src/lib/music/admin/limiteTotp'
import { creerActions } from '../../src/lib/music/admin-v0/actions-serveur'
import { actionsDisponibles } from '../../src/lib/music/admin-v0/affichage'
import { messageErreur } from '../../src/lib/music/admin-v0/erreurs'

const PROJET = 'https://projet-test.example'
const EMETTEUR = PROJET + '/auth/v1'
const ADMIN = '11111111-2222-4333-8444-555555555555'
const AUTRE = '99999999-2222-4333-8444-555555555555'
const SESSION = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const T0 = 1_800_000_000
const ENV = {
  MUSIC_ADMIN_WEB_ENABLED: 'true',
  MUSIC_ADMIN_USER_ID: ADMIN,
  MUSIC_AUTH_EMETTEUR: EMETTEUR,
  NEXT_PUBLIC_SUPABASE_URL: PROJET,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'cle-publique-fictive',
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const json = (o: unknown, statut = 200, entetes: Record<string, string> = {}) =>
  new Response(JSON.stringify(o), { status: statut, headers: { 'content-type': 'application/json', ...entetes } })

// Initialisation paresseuse (pas de top-level await — incompatible avec la sortie CJS
// produite par certains invocateurs de ce fichier ; correction d'invocation, mission
// QG APP-ADMIN-B1-P3-N7-01 du 23/12, aucun changement de comportement du test).
let paire: CryptoKeyPair
let JWKS: { keys: Array<Record<string, unknown>> }
async function initCle() {
  if (JWKS) return
  paire = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const publique = (await crypto.subtle.exportKey('jwk', paire.publicKey)) as JsonWebKey
  JWKS = { keys: [{ kty: 'EC', crv: 'P-256', x: publique.x, y: publique.y, kid: 'cle-1', alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }
}

async function jeton(o: { sub?: string; aal?: string; ageTotp?: number | null } = {}) {
  await initCle()
  const entete = b64({ alg: 'ES256', typ: 'JWT', kid: 'cle-1' })
  const amr = o.ageTotp === null ? [{ method: 'otp', timestamp: T0 - 600 }] : [{ method: 'otp', timestamp: T0 - 600 }, { method: 'totp', timestamp: T0 - (o.ageTotp ?? 60) }]
  const contenu = b64({
    iss: EMETTEUR, aud: 'authenticated', sub: o.sub ?? ADMIN, session_id: SESSION, exp: T0 + 3600, iat: T0 - 10,
    aal: o.aal ?? 'aal2', amr, role: 'authenticated', email: 'admin-fictif@exemple.test',
  })
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, paire.privateKey, new TextEncoder().encode(entete + '.' + contenu)))
  return entete + '.' + contenu + '.' + Buffer.from(sig).toString('base64url')
}

function monter(o: { env?: Record<string, string | undefined>; jeton?: string | null; lireJeton?: () => Promise<string | null>; revoque?: boolean; userId?: string } = {}) {
  const appels: string[] = []
  const lignes: string[] = []
  const fetchFaux = (async (entree: RequestInfo | URL) => {
    const url = String(entree instanceof Request ? entree.url : entree)
    appels.push(url)
    if (url === EMETTEUR + '/.well-known/jwks.json') return json(JWKS)
    if (url === EMETTEUR + '/user') {
      if (o.revoque) return json({ code: 'session_not_found', message: 'Session not found' }, 403, { 'x-supabase-api-version': '2024-01-01' })
      return json({ id: o.userId ?? ADMIN, aud: 'authenticated', role: 'authenticated', email: 'admin-fictif@exemple.test' })
    }
    return json({}, 404)
  }) as typeof fetch
  const b = creerBranchement({
    env: o.env ?? ENV,
    lireJeton: o.lireJeton ?? (async () => (o.jeton === undefined ? null : o.jeton)),
    fetch: fetchFaux,
    horlogeMs: () => T0 * 1000,
    ecrireJournal: (l) => lignes.push(l),
  })
  return { b, appels, lignes }
}

test('B01 module inactif : refus MODULE_INACTIF, aucune requête', async () => {
  const m = monter({ env: { ...ENV, MUSIC_ADMIN_WEB_ENABLED: 'false' }, jeton: await jeton() })
  const d = await m.b.decider('CONSULTER', null)
  assert.deepEqual(d, { autorise: false, motif: 'MODULE_INACTIF', reauthentificationTotp: false })
  assert.equal(m.appels.length, 0)
})

test('B02 configuration invalide (identifiant absent ou non UUID) : CONFIG_INVALIDE', async () => {
  for (const id of [undefined, '', 'admin@exemple.test']) {
    const m = monter({ env: { ...ENV, MUSIC_ADMIN_USER_ID: id }, jeton: await jeton() })
    const d = await m.b.decider('CONFIRMER', 'CRM-00001')
    assert.equal(d.autorise, false); assert.equal(!d.autorise && d.motif, 'CONFIG_INVALIDE'); assert.equal(m.appels.length, 0)
  }
})

test('B03 émetteur différent du projet Supabase configuré : CONFIG_INVALIDE', async () => {
  const m = monter({ env: { ...ENV, MUSIC_AUTH_EMETTEUR: 'https://autre-projet.example/auth/v1' }, jeton: await jeton() })
  const d = await m.b.decider('CONSULTER', null)
  assert.equal(!d.autorise && d.motif, 'CONFIG_INVALIDE')
  const m2 = monter({ env: { ...ENV, NEXT_PUBLIC_SUPABASE_ANON_KEY: '' }, jeton: await jeton() })
  assert.equal(!(await m2.b.decider('CONSULTER', null)).autorise, true)
})

test('B04 jeton absent ou lecture du cookie en échec : JETON_ABSENT, aucune requête', async () => {
  for (const m of [monter({ jeton: null }), monter({ lireJeton: async () => { throw new Error('cookie') } })]) {
    const d = await m.b.decider('CONSULTER', null)
    assert.equal(!d.autorise && d.motif, 'JETON_ABSENT'); assert.equal(m.appels.length, 0)
  }
})

test('B05 consultation sans récence (TOTP il y a 1 h) autorisée ; action refusée TOTP_TROP_ANCIEN avec ré-authentification', async () => {
  const m = monter({ jeton: await jeton({ ageTotp: 3500 }) })
  const lecture = await m.b.decider('CONSULTER', 'CRM-00001')
  assert.equal(lecture.autorise, true)
  const action = await m.b.decider('CONFIRMER', 'CRM-00001')
  assert.deepEqual(!action.autorise && [action.motif, action.reauthentificationTotp], ['TOTP_TROP_ANCIEN', true])
})

test('B06 session AAL1 : consultation refusée AAL_INSUFFISANT (redirection vers la vérification)', async () => {
  const m = monter({ jeton: await jeton({ aal: 'aal1', ageTotp: null }) })
  const d = await m.b.decider('CONSULTER', null)
  assert.deepEqual(!d.autorise && [d.motif, d.reauthentificationTotp], ['AAL_INSUFFISANT', true])
})

test('B07 action avec TOTP récent (100 s) autorisée ; limite exacte 300/301 s', async () => {
  const m = monter({ jeton: await jeton({ ageTotp: 100 }) })
  const d = await m.b.decider('CONFIRMER', 'CRM-00001')
  assert.equal(d.autorise, true); assert.equal(d.autorise && d.ageTotpS, 100)
  assert.equal((await monter({ jeton: await jeton({ ageTotp: 300 }) }).b.decider('ANNULER', 'CRM-00001')).autorise, true)
  assert.equal((await monter({ jeton: await jeton({ ageTotp: 301 }) }).b.decider('ANNULER', 'CRM-00001')).autorise, false)
})

test('B08 utilisateur non administrateur (même avec AAL2 et TOTP récent) : NON_ADMIN, pas de ré-authentification', async () => {
  const m = monter({ jeton: await jeton({ sub: AUTRE, ageTotp: 10 }), userId: AUTRE })
  for (const a of ['CONSULTER', 'CONFIRMER'] as const) {
    const d = await m.b.decider(a, null)
    assert.deepEqual(!d.autorise && [d.motif, d.reauthentificationTotp], ['NON_ADMIN', false])
  }
})

test('B09 session révoquée côté serveur : SESSION_REVOQUEE (consultation et action)', async () => {
  const m = monter({ jeton: await jeton({ ageTotp: 10 }), revoque: true })
  assert.equal(((d) => !d.autorise && d.motif)(await m.b.decider('CONSULTER', null)), 'SESSION_REVOQUEE')
  assert.equal(((d) => !d.autorise && d.motif)(await m.b.decider('CONFIRMER', 'CRM-00001')), 'SESSION_REVOQUEE')
})

test('B10 journal : une ligne par décision, action CONSULTER ou CONFIRMER, jamais le jeton ni l’e-mail', async () => {
  const t = await jeton({ ageTotp: 50 })
  const m = monter({ jeton: t })
  await m.b.decider('CONSULTER', 'CRM-00001')
  await m.b.decider('CONFIRMER', 'CRM-00001')
  assert.equal(m.lignes.length, 2)
  assert.match(m.lignes[0], /"action":"CONSULTER"/); assert.match(m.lignes[1], /"action":"CONFIRMER"/)
  for (const l of m.lignes) {
    assert.ok(!l.includes(t) && !l.includes(t.split('.')[2]) && !l.includes('admin-fictif') && !l.includes(ADMIN))
  }
})

test('B11 adaptateurs créés une fois : JWKS lu une seule fois pour plusieurs décisions (cache)', async () => {
  const m = monter({ jeton: await jeton({ ageTotp: 10 }) })
  for (let i = 0; i < 3; i++) assert.equal((await m.b.decider('CONSULTER', null)).autorise, true)
  assert.equal(m.appels.filter((u) => u.endsWith('/jwks.json')).length, 1)
  assert.equal(m.appels.filter((u) => u.endsWith('/user')).length, 3, 'session vérifiée par le serveur à CHAQUE décision')
})

// ── N7 : limitation des tentatives TOTP ──

function rpcFaux(reponses: Array<{ data?: unknown; error?: unknown } | Error>) {
  const appels: Array<{ nom: string; params: Record<string, unknown> }> = []
  let i = 0
  const appeler = async (nom: string, params: Record<string, unknown>) => {
    appels.push({ nom, params })
    const r = reponses[Math.min(i++, reponses.length - 1)]
    if (r instanceof Error) throw r
    return { data: r.data ?? null, error: r.error ?? null }
  }
  return { appeler, appels }
}

test('L01 deux fenêtres autorisées : tentative autorisée ; fonction 040 existante, clés propres au module', async () => {
  const r = rpcFaux([{ data: { autorise: true, restant: 3 } }])
  assert.deepEqual(await creerLimiteTotp(r.appeler)(ADMIN), { autorise: true })
  assert.equal(r.appels.length, 2)
  assert.deepEqual(r.appels.map((a) => a.nom), ['music_limite_debit_verifier', 'music_limite_debit_verifier'])
  assert.deepEqual(r.appels.map((a) => [a.params.p_limite, a.params.p_fenetre_s]), FENETRES_TOTP.map((f) => [f.limite, f.fenetreS]))
  for (const a of r.appels) assert.match(String(a.params.p_adresse), /^mfa-totp:(24h|15m):[0-9a-f-]{36}$/)
  for (const a of r.appels) assert.ok(String(a.params.p_adresse).length <= 64)
})

test('L02 fenêtre de 15 min dépassée : refus avec délai ; aucune vérification envoyée', async () => {
  const r = rpcFaux([{ data: { autorise: true } }, { data: { autorise: false, reessayer_dans: 420 } }])
  assert.deepEqual(await creerLimiteTotp(r.appeler)(ADMIN), { autorise: false, reessayerDansS: 420 })
})

test('L03 refus par défaut : erreur SQL, exception, réponse inattendue, identifiant invalide', async () => {
  for (const rep of [{ error: { message: 'x' } }, new Error('réseau'), { data: { inattendu: 1 } }, { data: null }]) {
    const r = rpcFaux([rep])
    assert.equal((await creerLimiteTotp(r.appeler)(ADMIN)).autorise, false)
  }
  const r = rpcFaux([{ data: { autorise: true } }])
  assert.equal((await creerLimiteTotp(r.appeler)('pas-un-uuid')).autorise, false)
  assert.equal(r.appels.length, 0)
})

// ── Actions : ré-authentification et adaptation 039 ──

test('A01 garde demandant une nouvelle vérification TOTP : refus explicite avec lien, aucune opération', async () => {
  const a = creerActions(async () => ({ ok: false, reauthentification: true }))
  const f = new FormData(); f.append('reference', 'CRM-00001'); f.append('ref_wave', 'TX-FICTIF'); f.append('confirmation', 'on')
  const e = await a.confirmerPaiement({ ok: null, message: '' }, f)
  assert.equal(e.ok, false); assert.equal(e.reauth, true); assert.equal(e.message, messageErreur('VERIFICATION_TOTP_REQUISE')); assert.equal(e.lien, undefined)
})

test('A02 garde appelée avec l’action sensible exacte et la référence normalisée', async () => {
  const vus: string[] = []
  const a = creerActions(async (action, reference) => { vus.push(action + ' ' + reference); return { ok: false, reauthentification: false } })
  const f = (o: Record<string, string>) => { const x = new FormData(); for (const [k, v] of Object.entries(o)) x.append(k, v); return x }
  const I = { ok: null, message: '' }
  await a.confirmerPaiement(I, f({ reference: 'crm-00001' }))
  await a.regenererLien(I, f({ reference: 'CRM-00001' }))
  await a.revoquerLien(I, f({ reference: 'CRM-00001' }))
  await a.annulerCommande(I, f({ reference: 'CRM-00001' }))
  await a.enregistrerResume(I, f({ reference: 'CRM-00001' }))
  await a.envoyerResume(I, f({ reference: 'CRM-00001' }))
  assert.deepEqual(vus, ['CONFIRMER CRM-00001', 'REGENERER CRM-00001', 'REVOQUER CRM-00001', 'ANNULER CRM-00001', 'BRIEF_ENREGISTRER CRM-00001', 'BRIEF_ENVOYER CRM-00001'])
})

test('A03 confirmation de paiement proposée seulement : commerciale + EN_ATTENTE_PAIEMENT + encaissement ouvert', () => {
  const base = { statut: 'EN_ATTENTE_PAIEMENT', paye_le: null, questionnaire_envoye_le: null }
  assert.equal(actionsDisponibles({ ...base, nature: 'commerciale', encaissement_ouvert: true }).confirmerPaiement, true)
  assert.equal(actionsDisponibles({ ...base, nature: 'recette', encaissement_ouvert: true }).confirmerPaiement, false)
  assert.equal(actionsDisponibles({ ...base, nature: 'commerciale', encaissement_ouvert: false }).confirmerPaiement, false)
  assert.equal(actionsDisponibles({ ...base, nature: null, encaissement_ouvert: true }).confirmerPaiement, false)
  assert.equal(actionsDisponibles({ ...base, statut: 'PAYÉE', nature: 'commerciale', encaissement_ouvert: true }).confirmerPaiement, false)
})

test('A04 codes 039 traduits (jamais le texte brut)', () => {
  for (const c of ['ENCAISSEMENT_FERME', 'COMMANDE_DE_RECETTE', 'REF_WAVE_DEJA_UTILISEE', 'REF_SIMULATION_INTERDITE', 'REF_WAVE_OBLIGATOIRE']) {
    assert.notEqual(messageErreur(c), messageErreur('ERREUR_TECHNIQUE'), c)
  }
})

// ── Garde : séparation stricte des politiques (aucune élévation) ──
import { evaluerGardeMusicAdmin, evaluerLectureMusicAdmin } from '../../src/lib/music/admin/garde/garde'
import { construireConfiguration } from '../../src/lib/music/admin/garde/configuration'
import type { ConfigurationGarde, DependancesGarde } from '../../src/lib/music/admin/garde/contrat'

test('G01 politiques étanches : CONSULTER refusé par la garde des actions ; action sensible refusée par la garde de lecture', async () => {
  let appels = 0
  const deps: DependancesGarde = {
    configuration: construireConfiguration({ MUSIC_ADMIN_USER_ID: ADMIN, MUSIC_AUTH_EMETTEUR: EMETTEUR }) as ConfigurationGarde,
    verifierJwt: async () => { appels++; return { ok: false, motif: 'SIGNATURE_INVALIDE' } },
    verifierSessionServeur: async () => { appels++; return { ok: false, motif: 'SIGNATURE_INVALIDE' } },
    journaliser: async () => {},
  }
  const t = await jeton({ ageTotp: 10 })
  const d1 = await evaluerGardeMusicAdmin({ jetonAcces: t, action: 'CONSULTER' as never, reference: null, maintenantS: T0 }, deps)
  const d2 = await evaluerLectureMusicAdmin({ jetonAcces: t, action: 'CONFIRMER' as never, reference: null, maintenantS: T0 }, deps)
  assert.equal(!d1.autorise && d1.motif, 'ERREUR_INTERNE')
  assert.equal(!d2.autorise && d2.motif, 'ERREUR_INTERNE')
  assert.equal(appels, 0, 'refus avant toute vérification')
})
