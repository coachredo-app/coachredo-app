// ============================================================
// Tests OFFLINE — garde Music Admin : evaluerGardeMusicAdmin
// T01–T05, T16–T30, T32 (contrat v3 + addendum v3.1)
// ============================================================
// Zéro réseau, zéro Supabase réel, aucune opération métier : JWKS et
// serveur d'authentification simulés par des faux fetch espions ; jetons
// ES256 signés pendant le test avec des clés générées en mémoire.

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluerGardeMusicAdmin } from './garde'
import { creerVerificateurJwt } from './verificationJwt'
import { creerVerificateurSession } from './sessionServeur'
import { construireConfiguration } from './configuration'
import type { ConfigurationGarde, DecisionGarde, DependancesGarde, EntreeJournal, ResultatSession } from './contrat'

const PROJET = 'https://projet-test.example'
const EMETTEUR = PROJET + '/auth/v1'
const URL_JWKS = EMETTEUR + '/.well-known/jwks.json'
const URL_USER = EMETTEUR + '/user'
const ADMIN = '11111111-2222-4333-8444-555555555555'
const AUTRE = '99999999-2222-4333-8444-555555555555'
const SESSION = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const T0 = 1_800_000_000
const EMAIL = 'admin-fictif@exemple.test'

const CONFIG = construireConfiguration({ MUSIC_ADMIN_USER_ID: ADMIN, MUSIC_AUTH_EMETTEUR: EMETTEUR }) as ConfigurationGarde

const b64 = (o: unknown) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
const json = (o: unknown, statut = 200) => new Response(JSON.stringify(o), { status: statut, headers: { 'content-type': 'application/json' } })

let CLE: { publique: JsonWebKey; privee: CryptoKey }
async function initCle() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pub = await crypto.subtle.exportKey('jwk', k.publicKey)
  CLE = { publique: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }, privee: k.privateKey }
}
async function jeton(extra: Record<string, unknown> = {}, supprimer: string[] = []) {
  const c: Record<string, unknown> = {
    aud: 'authenticated', iss: EMETTEUR, sub: ADMIN, session_id: SESSION, aal: 'aal2', role: 'authenticated', email: EMAIL,
    amr: [{ method: 'totp', timestamp: T0 - 60 }, { method: 'password', timestamp: T0 - 120 }],
    exp: T0 + 600, iat: T0 - 10, ...extra,
  }
  for (const s of supprimer) delete c[s]
  const si = b64({ alg: 'ES256', typ: 'JWT', kid: 'k1' }) + '.' + b64(c)
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, CLE.privee, new TextEncoder().encode(si))
  return si + '.' + Buffer.from(sig).toString('base64url')
}

type Montage = { deps: DependancesGarde; journal: EntreeJournal[]; appels: string[]; sessions: number }
function monter(o: {
  session?: ResultatSession | (() => Promise<ResultatSession>)
  authReponse?: () => Response | Promise<Response>
  authFetch?: (url: string, init?: RequestInit) => Promise<Response>
  journalEchec?: boolean
  config?: unknown
} = {}): Montage {
  const m: Montage = { deps: undefined as unknown as DependancesGarde, journal: [], appels: [], sessions: 0 }
  const jwt = creerVerificateurJwt({
    urlJwks: URL_JWKS,
    fetch: async (url, init) => { m.appels.push((init?.method ?? 'GET') + ' ' + url); return json({ keys: [{ ...CLE.publique, kid: 'k1', alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }) },
  })
  let verifierSessionServeur: DependancesGarde['verifierSessionServeur']
  if (o.authReponse || o.authFetch) {
    const s = creerVerificateurSession({
      urlProjet: PROJET, cleAnon: 'cle-anon-factice', delaiMs: 30, surRejetJeton: () => jwt.purgerCache(),
      fetch: (async (entree: RequestInfo | URL, init?: RequestInit) => {
        m.appels.push((init?.method ?? 'GET') + ' ' + String(entree))
        return o.authFetch ? o.authFetch(String(entree), init) : o.authReponse!()
      }) as typeof fetch,
    })
    verifierSessionServeur = async (j) => { m.sessions++; return s.verifierSessionServeur(j) }
  } else {
    const r = o.session ?? { ok: true, userId: ADMIN, banni: false }
    verifierSessionServeur = async () => { m.sessions++; return typeof r === 'function' ? r() : r }
  }
  m.deps = {
    configuration: ('config' in o ? o.config : CONFIG) as ConfigurationGarde,
    verifierJwt: jwt.verifierJwt,
    verifierSessionServeur,
    journaliser: async (e) => { if (o.journalEchec) throw new Error('journal indisponible'); m.journal.push(e) },
  }
  return m
}
const entree = (jetonAcces: string | null, maintenantS = T0) => ({ jetonAcces, action: 'CONFIRMER' as const, reference: 'CRM-99001', maintenantS })
function refus(d: DecisionGarde, motif: string, msg = '') {
  assert.equal(d.autorise, false, msg + ' (autorisé à tort)')
  if (!d.autorise) assert.equal(d.motif, motif, msg)
}

const tests: Array<[string, string, () => Promise<void>]> = []
const test = (id: string, nom: string, fn: () => Promise<void>) => tests.push([id, nom, fn])

test('T01', 'cas nominal autorisé, journalisé, session vérifiée par le serveur', async () => {
  const m = monter()
  const d = await evaluerGardeMusicAdmin(entree(await jeton()), m.deps)
  assert.equal(d.autorise, true)
  if (d.autorise) { assert.equal(d.contexte.userId, ADMIN); assert.equal(d.contexte.sessionAbregee, 'aaaaaaaa'); assert.equal(d.contexte.ageTotpS, 60) }
  assert.equal(m.sessions, 1)
  assert.equal(m.journal.length, 1); assert.equal(m.journal[0].decision, 'AUTORISE'); assert.equal(m.journal[0].ref, 'CRM-99001')
})

test('T02', 'TOTP à t−300 (limite incluse) autorisé', async () => {
  const d = await evaluerGardeMusicAdmin(entree(await jeton({ amr: [{ method: 'totp', timestamp: T0 - 300 }] })), monter().deps)
  assert.equal(d.autorise, true)
})

test('T03', 'configuration absente ou invalide', async () => {
  const variantes: unknown[] = [null, {}, { ...CONFIG, adminUserId: 'pas-un-uuid' }, { ...CONFIG, fenetreTotpS: 600 },
    { ...CONFIG, urlJwks: 'https://ailleurs.example/jwks.json' }, { ...CONFIG, emetteur: EMETTEUR + '/', urlJwks: EMETTEUR + '//.well-known/jwks.json' },
    { ...CONFIG, algorithme: 'RS256' }, { ...CONFIG, emetteur: 'http://projet-test.example/auth/v1', urlJwks: 'http://projet-test.example/auth/v1/.well-known/jwks.json' }]
  for (const config of variantes) {
    const m = monter({ config })
    refus(await evaluerGardeMusicAdmin(entree(await jeton()), m.deps), 'CONFIG_INVALIDE', JSON.stringify(config))
    assert.equal(m.sessions, 0)
  }
  assert.equal(construireConfiguration({ MUSIC_ADMIN_USER_ID: ADMIN }), null)
  assert.equal(construireConfiguration({ MUSIC_ADMIN_USER_ID: 'x', MUSIC_AUTH_EMETTEUR: EMETTEUR }), null)
})

test('T04', 'jeton absent ou vide', async () => {
  for (const j of [null, '']) refus(await evaluerGardeMusicAdmin(entree(j), monter().deps), 'JETON_ABSENT')
})

test('T05', 'jeton malformé', async () => {
  const bon = await jeton()
  const [e, c] = bon.split('.')
  const signeAvec = async (entete: Record<string, unknown>, contenu: Record<string, unknown>) => {
    const si = b64(entete) + '.' + b64(contenu)
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, CLE.privee, new TextEncoder().encode(si))
    return si + '.' + Buffer.from(sig).toString('base64url')
  }
  const base = JSON.parse(Buffer.from(c, 'base64url').toString())
  const malformes = ['abc', 'a.b', 'a.b.c.d', '!!!.' + c + '.AAAA', b64('123') + '.' + c + '.AAAA', e + '.' + b64('[1]') + '.AAAA',
    await signeAvec({ alg: 'ES256', typ: 'at+jwt', kid: 'k1' }, base), await signeAvec({ alg: 'ES256', kid: 'k1', crit: ['b64'] }, base)]
  for (const j of malformes) refus(await evaluerGardeMusicAdmin(entree(j), monter().deps), 'JETON_MALFORME', j.slice(0, 20))
  refus(await evaluerGardeMusicAdmin(entree(await jeton({}, ['exp'])), monter().deps), 'JETON_MALFORME', 'exp absent')
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ exp: 'demain' })), monter().deps), 'JETON_MALFORME', 'exp non entier')
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ iat: T0 + 10 })), monter().deps), 'JETON_MALFORME', 'iat futur')
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ nbf: T0 + 10 })), monter().deps), 'JETON_MALFORME', 'nbf futur')
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ sub: 'pas-uuid' })), monter().deps), 'JETON_MALFORME', 'sub non UUID')
})

test('T16', 'session révoquée (serveur : session_not_found)', async () => {
  const m = monter({ authReponse: () => json({ code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 403) })
  refus(await evaluerGardeMusicAdmin(entree(await jeton()), m.deps), 'SESSION_REVOQUEE')
})

test('T17', 'session_id absent ou non UUID', async () => {
  refus(await evaluerGardeMusicAdmin(entree(await jeton({}, ['session_id'])), monter().deps), 'SESSION_ABSENTE')
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ session_id: 'abc' })), monter().deps), 'SESSION_ABSENTE')
})

test('T18', 'serveur d\'authentification indisponible : réseau, 500, délai', async () => {
  const pannes: Array<Parameters<typeof monter>[0]> = [
    { authFetch: async () => { throw new TypeError('fetch failed') } },
    { authReponse: () => json({ code: 500, msg: 'erreur' }, 500) },
    { authReponse: () => json({ code: 503, msg: 'indisponible' }, 503) },
    { authFetch: (_u, init) => new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('délai', 'TimeoutError')))) },
  ]
  for (const p of pannes) {
    const m = monter(p)
    refus(await evaluerGardeMusicAdmin(entree(await jeton()), m.deps), 'DEPENDANCE_INDISPONIBLE')
    assert.equal(m.journal[0].dep, 'AUTH')
  }
})

test('T19', 'utilisateur incohérent ou banni', async () => {
  refus(await evaluerGardeMusicAdmin(entree(await jeton()), monter({ session: { ok: true, userId: AUTRE, banni: false } }).deps), 'UTILISATEUR_INCOHERENT')
  refus(await evaluerGardeMusicAdmin(entree(await jeton()), monter({ session: { ok: true, userId: ADMIN, banni: true } }).deps), 'UTILISATEUR_INCOHERENT')
  const banniReel = monter({ authReponse: () => json({ id: ADMIN, aud: 'authenticated', banned_until: '2099-01-01T00:00:00Z' }) })
  refus(await evaluerGardeMusicAdmin(entree(await jeton()), banniReel.deps), 'UTILISATEUR_INCOHERENT')
})

test('T20', 'utilisateur non administrateur (aal2, TOTP récent)', async () => {
  const d = await evaluerGardeMusicAdmin(entree(await jeton({ sub: AUTRE })), monter({ session: { ok: true, userId: AUTRE, banni: false } }).deps)
  refus(d, 'NON_ADMIN')
  if (!d.autorise) assert.equal(d.reauthentificationTotp, false)
})

test('T21', 'aal1 : refus avec demande de ré-authentification', async () => {
  const d = await evaluerGardeMusicAdmin(entree(await jeton({ aal: 'aal1' })), monter().deps)
  refus(d, 'AAL_INSUFFISANT'); if (!d.autorise) assert.equal(d.reauthentificationTotp, true)
})

test('T22', 'TOTP absent', async () => {
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ amr: [{ method: 'password', timestamp: T0 - 10 }] })), monter().deps), 'TOTP_ABSENT')
  refus(await evaluerGardeMusicAdmin(entree(await jeton({}, ['amr'])), monter().deps), 'TOTP_ABSENT')
})

test('T23', 'TOTP ambigu', async () => {
  const variantes: unknown[] = [
    [{ method: 'totp', timestamp: T0 - 10 }, { method: 'totp', timestamp: T0 - 20 }],
    [{ method: 'totp', timestamp: String(T0 - 10) }], [{ method: 'totp', timestamp: T0 - 10.5 }],
    [{ method: 'totp', timestamp: -5 }], [{ method: 'totp' }], 'totp',
  ]
  for (const amr of variantes) {
    const d = await evaluerGardeMusicAdmin(entree(await jeton({ amr })), monter().deps)
    refus(d, 'TOTP_AMBIGU', JSON.stringify(amr)); if (!d.autorise) assert.equal(d.reauthentificationTotp, true)
  }
})

test('T24', 'TOTP trop ancien (t−301)', async () => {
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ amr: [{ method: 'totp', timestamp: T0 - 301 }] })), monter().deps), 'TOTP_TROP_ANCIEN')
})

test('T25', 'TOTP futur : t+5 autorisé, t+6 refusé', async () => {
  assert.equal((await evaluerGardeMusicAdmin(entree(await jeton({ amr: [{ method: 'totp', timestamp: T0 + 5 }] })), monter().deps)).autorise, true)
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ amr: [{ method: 'totp', timestamp: T0 + 6 }] })), monter().deps), 'TOTP_FUTUR')
})

test('T26', 'entrée TOTP en 2e position de amr', async () => {
  const d = await evaluerGardeMusicAdmin(entree(await jeton({ amr: [{ method: 'password', timestamp: T0 - 5 }, { method: 'totp', timestamp: T0 - 30 }] })), monter().deps)
  assert.equal(d.autorise, true)
})

test('T27', 'claims client_id ou scope présents : refus ; jeton classique : non refusé pour ce motif', async () => {
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ client_id: 'c1' })), monter().deps), 'JETON_CLIENT_OAUTH')
  refus(await evaluerGardeMusicAdmin(entree(await jeton({ scope: 'email' })), monter().deps), 'JETON_CLIENT_OAUTH')
  // Jeux de claims d'une session classique relevés sur le banc (OAUTH_claims_session_classique.txt)
  const d = await evaluerGardeMusicAdmin(entree(await jeton({ app_metadata: { provider: 'email' }, user_metadata: {}, is_anonymous: false, phone: '' })), monter().deps)
  assert.equal(d.autorise, true)
})

test('T28', 'exceptions et échec du journal', async () => {
  const m1 = monter(); const d1 = await evaluerGardeMusicAdmin(entree(await jeton()), { ...m1.deps, verifierJwt: async () => { throw new Error('x') } })
  refus(d1, 'ERREUR_INTERNE')
  refus(await evaluerGardeMusicAdmin(entree(await jeton()), monter({ session: async () => { throw new Error('y') } }).deps), 'ERREUR_INTERNE')
  refus(await evaluerGardeMusicAdmin(entree(await jeton()), monter({ journalEchec: true }).deps), 'ERREUR_INTERNE', 'autorisation sans trace')
  refus(await evaluerGardeMusicAdmin(entree(null), monter({ journalEchec: true }).deps), 'JETON_ABSENT', 'refus conservé')
  refus(await evaluerGardeMusicAdmin({ ...entree(await jeton()), action: 'SUPPRIMER' as never }, monter().deps), 'ERREUR_INTERNE')
  refus(await evaluerGardeMusicAdmin(entree(await jeton(), 1.5), monter().deps), 'ERREUR_INTERNE')
})

test('T29', 'journal expurgé et analyse statique du module', async () => {
  const m = monter()
  const j = await jeton()
  await evaluerGardeMusicAdmin(entree(j), m.deps)
  await evaluerGardeMusicAdmin(entree(await jeton({ aal: 'aal1' })), m.deps)
  await evaluerGardeMusicAdmin({ ...entree(j), reference: 'Prénom Client' }, m.deps)
  const texte = JSON.stringify(m.journal)
  for (const interdit of [j, j.split('.')[2], 'eyJ', EMAIL, '@', 'Prénom', 'cookie', SESSION, ADMIN]) assert.ok(!texte.includes(interdit), 'journal contient : ' + interdit.slice(0, 12))
  const champs = ['v', 'id', 't', 'action', 'ref', 'decision', 'motif', 'u8', 's8', 'ageTotp', 'dep']
  for (const e of m.journal) assert.deepEqual(Object.keys(e).sort(), [...champs].sort())
  assert.equal(m.journal[2].ref, 'INVALIDE')

  const dossier = dirname(fileURLToPath(import.meta.url))
  const sources = readdirSync(dossier).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  assert.deepEqual(sources.sort(), ['configuration.ts', 'contrat.ts', 'garde.ts', 'journal.ts', 'sessionServeur.ts', 'verificationJwt.ts'])
  const interdits: Array<[string, RegExp]> = [
    ['createServiceClient', /createServiceClient/], ['SUPABASE_SERVICE_ROLE_KEY', /SUPABASE_SERVICE_ROLE_KEY/], ['.rpc(', /\.rpc\(/],
    ['.from(<littéral>)', /\.from\(\s*['"`]/], ['music_', /music_/], ['getClaims', /getClaims/], ['getSession', /getSession/],
    ['refreshSession', /refreshSession/], ['mfa.', /\bmfa\./], ['cookies(', /\bcookies\(/], ['next/headers', /next\/headers/],
  ]
  for (const f of sources) {
    const code = readFileSync(join(dossier, f), 'utf8')
    for (const [nom, re] of interdits) assert.ok(!re.test(code), `${f} contient ${nom}`)
    if (f !== 'verificationJwt.ts' && f !== 'sessionServeur.ts') assert.ok(!/\bfetch\(/.test(code), `${f} appelle fetch(`)
  }
})

test('T30', 'réseau limité à 2 lectures ; décision gelée, valeurs primitives', async () => {
  const m = monter({ authReponse: () => json({ id: ADMIN, aud: 'authenticated', email: EMAIL }) })
  const d = await evaluerGardeMusicAdmin(entree(await jeton()), m.deps)
  assert.equal(d.autorise, true)
  assert.deepEqual(m.appels, ['GET ' + URL_JWKS, 'GET ' + URL_USER])
  const verifier = (o: unknown) => {
    if (typeof o === 'function') assert.fail('fonction dans la décision')
    if (typeof o === 'object' && o !== null) { assert.ok(Object.isFrozen(o), 'non gelé'); for (const v of Object.values(o)) verifier(v) }
  }
  verifier(d)
  const r = await evaluerGardeMusicAdmin(entree(null), monter().deps); verifier(r)
})

test('T32', 'rejet serveur (bad_jwt) d\'un jeton localement valide : refus et cache JWKS purgé', async () => {
  const m = monter({ authReponse: () => json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }, 403) })
  refus(await evaluerGardeMusicAdmin(entree(await jeton()), m.deps), 'SIGNATURE_INVALIDE')
  const avant = m.appels.filter((a) => a.includes('jwks')).length
  await evaluerGardeMusicAdmin(entree(await jeton()), m.deps)
  const apres = m.appels.filter((a) => a.includes('jwks')).length
  assert.equal(apres, avant + 1, 'le JWKS doit être relu après purge')
})

async function main() {
  await initCle()
  // Maintient la boucle d'événements active : les minuteurs d'AbortSignal.timeout ne la retiennent pas.
  const maintien = setInterval(() => {}, 1000)
  let echecs = 0
  for (const [id, nom, fn] of tests) {
    try { await fn(); console.log(`PASS ${id} — ${nom}`) } catch (e) { echecs++; console.log(`FAIL ${id} — ${nom} :: ${(e as Error).message}`) }
  }
  console.log(`garde.test.ts : ${tests.length - echecs}/${tests.length} PASS`)
  clearInterval(maintien)
  if (echecs) process.exitCode = 1
}
main()
