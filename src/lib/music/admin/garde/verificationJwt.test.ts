// ============================================================
// Tests OFFLINE — garde Music Admin : adaptateur WebCrypto/JWKS
// T06–T15, T31, T33 (contrat v3 + addendum v3.1)
// ============================================================
// Zéro réseau, zéro Supabase : JWKS servi par un faux fetch espion,
// jetons ES256 signés pendant le test avec des clés générées en mémoire.

import assert from 'node:assert/strict'
import { creerVerificateurJwt } from './verificationJwt'
import { evaluerGardeMusicAdmin } from './garde'
import type { ConfigurationGarde, DependancesGarde, EntreeJournal } from './contrat'

const EMETTEUR = 'https://projet-test.example/auth/v1'
const URL_JWKS = EMETTEUR + '/.well-known/jwks.json'
const ADMIN = '11111111-2222-4333-8444-555555555555'
const SESSION = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const T0 = 1_800_000_000

const CONFIG: ConfigurationGarde = Object.freeze({
  adminUserId: ADMIN, emetteur: EMETTEUR, urlJwks: URL_JWKS, audience: 'authenticated', algorithme: 'ES256',
  fenetreTotpS: 300, toleranceFuturS: 5, delaiDependanceMs: 3000, ttlJwksS: 600, rafraichissementMinS: 60,
} as const)

const b64 = (o: unknown) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
type Paire = { publique: JsonWebKey; privee: CryptoKey }

async function paire(): Promise<Paire> {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pub = await crypto.subtle.exportKey('jwk', k.publicKey)
  return { publique: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }, privee: k.privateKey }
}
async function signer(entete: Record<string, unknown>, contenu: Record<string, unknown>, privee: CryptoKey) {
  const si = b64(entete) + '.' + b64(contenu)
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privee, new TextEncoder().encode(si))
  return si + '.' + Buffer.from(sig).toString('base64url')
}
const jwk = (p: Paire, kid: string, extra: Record<string, unknown> = {}) => ({ ...p.publique, kid, alg: 'ES256', use: 'sig', key_ops: ['verify'], ...extra })

function fauxFetch(etat: { reponse: () => Response | Promise<Response> }) {
  const appels: string[] = []
  const f = async (url: string, init?: { method?: string }) => {
    appels.push((init?.method ?? 'GET') + ' ' + url)
    return etat.reponse()
  }
  return { f, appels }
}
const json = (o: unknown, statut = 200) => new Response(JSON.stringify(o), { status: statut, headers: { 'content-type': 'application/json' } })

function contenu(maintenant: number, extra: Record<string, unknown> = {}) {
  return {
    aud: 'authenticated', iss: EMETTEUR, sub: ADMIN, session_id: SESSION, aal: 'aal2', role: 'authenticated',
    amr: [{ method: 'totp', timestamp: maintenant - 60 }, { method: 'password', timestamp: maintenant - 120 }],
    exp: maintenant + 600, iat: maintenant - 10, email: 'admin-fictif@exemple.test', ...extra,
  }
}

async function gardeAvec(verifierJwt: DependancesGarde['verifierJwt'], jeton: string, maintenant: number) {
  const journal: EntreeJournal[] = []
  const deps: DependancesGarde = {
    configuration: CONFIG,
    verifierJwt,
    verifierSessionServeur: async () => ({ ok: true, userId: ADMIN, banni: false }),
    journaliser: async (e) => { journal.push(e) },
  }
  return evaluerGardeMusicAdmin({ jetonAcces: jeton, action: 'CONFIRMER', reference: 'CRM-99001', maintenantS: maintenant }, deps)
}

const tests: Array<[string, string, () => Promise<void>]> = []
const test = (id: string, nom: string, fn: () => Promise<void>) => tests.push([id, nom, fn])

test('T06', 'algorithmes non autorisés refusés avant toute requête JWKS', async () => {
  const A = await paire()
  const { f, appels } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'k1')] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  for (const alg of ['none', 'HS256', 'RS256', 'ES384', 'es256']) {
    const j = b64({ alg, typ: 'JWT', kid: 'k1' }) + '.' + b64(contenu(T0)) + '.' + Buffer.from('x'.repeat(64)).toString('base64url')
    assert.deepEqual(await v.verifierJwt(j, T0), { ok: false, motif: 'ALGORITHME_REFUSE' }, alg)
  }
  const sansAlg = b64({ typ: 'JWT', kid: 'k1' }) + '.' + b64(contenu(T0)) + '.AAAA'
  assert.deepEqual(await v.verifierJwt(sansAlg, T0), { ok: false, motif: 'ALGORITHME_REFUSE' })
  assert.equal(appels.length, 0)
})

test('T07', 'kid absent ; kid inconnu après un rafraîchissement', async () => {
  const A = await paire()
  const { f, appels } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'k1')] }) })
  let h = 0
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f, horlogeMs: () => h })
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', typ: 'JWT' }, contenu(T0), A.privee), T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: '' }, contenu(T0), A.privee), T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  assert.equal(appels.length, 0)
  h = 1_000_000
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: 'inconnu' }, contenu(T0), A.privee), T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  assert.equal(appels.length, 1, 'chargement initial uniquement (rafraîchissement forcé limité à 1/60 s)')
  h += 61_000
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: 'inconnu' }, contenu(T0), A.privee), T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  assert.equal(appels.length, 2, 'un rafraîchissement forcé')
})

test('T08', 'contenu modifié ; autre clé même kid ; signature de longueur ≠ 64', async () => {
  const A = await paire(); const B = await paire()
  const { f } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'k1')] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  const bon = await signer({ alg: 'ES256', typ: 'JWT', kid: 'k1' }, contenu(T0), A.privee)
  assert.equal((await v.verifierJwt(bon, T0)).ok, true)
  const [e, , s] = bon.split('.')
  const modifie = e + '.' + b64(contenu(T0, { aal: 'aal2', sub: '99999999-2222-4333-8444-555555555555' })) + '.' + s
  assert.deepEqual(await v.verifierJwt(modifie, T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0), B.privee), T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  const court = bon.split('.').slice(0, 2).join('.') + '.' + Buffer.from(new Uint8Array(63)).toString('base64url')
  assert.deepEqual(await v.verifierJwt(court, T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
})

test('T09', 'jeton expiré (exp ≤ maintenant)', async () => {
  const A = await paire()
  const { f } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'k1')] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0, { exp: T0 }), A.privee), T0), { ok: false, motif: 'JETON_EXPIRE' })
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0, { exp: T0 - 100 }), A.privee), T0), { ok: false, motif: 'JETON_EXPIRE' })
  assert.equal((await v.verifierJwt(await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0, { exp: T0 + 1 }), A.privee), T0)).ok, true)
})

test('T10', 'audience autre, absente, tableau à plusieurs éléments (garde)', async () => {
  const A = await paire()
  const { f } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'k1')] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  for (const aud of ['autre-audience', undefined, ['authenticated', 'autre'], ['autre']]) {
    const d = await gardeAvec(v.verifierJwt, await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0, { aud }), A.privee), T0)
    assert.equal(d.autorise, false); if (!d.autorise) assert.equal(d.motif, 'AUDIENCE_INVALIDE', String(aud))
  }
  const ok = await gardeAvec(v.verifierJwt, await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0, { aud: ['authenticated'] }), A.privee), T0)
  assert.equal(ok.autorise, true)
})

test('T11', 'émetteur autre, absent, avec barre oblique finale (garde)', async () => {
  const A = await paire()
  const { f } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'k1')] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  for (const iss of ['https://autre.example/auth/v1', undefined, EMETTEUR + '/']) {
    const d = await gardeAvec(v.verifierJwt, await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0, { iss }), A.privee), T0)
    assert.equal(d.autorise, false); if (!d.autorise) assert.equal(d.motif, 'EMETTEUR_INVALIDE', String(iss))
  }
})

test('T12', 'JWKS contenant une composante privée : rejeté en bloc', async () => {
  const A = await paire()
  const alertes: string[] = []
  const { f } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'k1'), { ...jwk(A, 'k2'), d: 'secret-de-test' }] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f, alerte: (c) => alertes.push(c) })
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0), A.privee), T0), { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' })
  assert.deepEqual(alertes, ['JWKS_CLE_PRIVEE'])
})

test('T13', 'kid dupliqué ambigu ; autre kid toujours utilisable', async () => {
  const A = await paire(); const B = await paire(); const C = await paire()
  const { f } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'dup'), jwk(B, 'dup'), jwk(C, 'k3')] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  assert.deepEqual(await v.verifierJwt(await signer({ alg: 'ES256', kid: 'dup' }, contenu(T0), A.privee), T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  assert.equal((await v.verifierJwt(await signer({ alg: 'ES256', kid: 'k3' }, contenu(T0), C.privee), T0)).ok, true)
})

test('T14', 'clés incompatibles ignorées ; jeton visant l\'une d\'elles refusé', async () => {
  const A = await paire(); const X = await paire()
  const x31 = Buffer.from(new Uint8Array(31).fill(7)).toString('base64url')
  const incompatibles = [
    { kty: 'RSA', kid: 'rsa', n: 'AQAB', e: 'AQAB' },
    { kty: 'oct', kid: 'oct-pub-sans-k', alg: 'HS256' },
    { ...jwk(X, 'p384'), crv: 'P-384' },
    jwk(X, 'enc', { use: 'enc' }),
    jwk(X, 'sign', { key_ops: ['sign'] }),
    jwk(X, 'ops-vide', { key_ops: [] }),
    jwk(X, 'ops-mixte', { key_ops: ['verify', 'sign'] }),
    jwk(X, 'alg-autre', { alg: 'RS256' }),
    { ...jwk(X, 'x31'), x: x31 },
  ]
  const { f } = fauxFetch({ reponse: () => json({ keys: [jwk(A, 'bon'), ...incompatibles] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  for (const k of incompatibles) {
    const r = await v.verifierJwt(await signer({ alg: 'ES256', kid: k.kid }, contenu(T0), X.privee), T0)
    assert.deepEqual(r, { ok: false, motif: 'SIGNATURE_INVALIDE' }, String(k.kid))
  }
  assert.equal((await v.verifierJwt(await signer({ alg: 'ES256', kid: 'bon' }, contenu(T0), A.privee), T0)).ok, true)
  // Clé compatible sans alg/use/key_ops facultatifs : acceptée
  const { f: f2 } = fauxFetch({ reponse: () => json({ keys: [{ ...A.publique, kid: 'minimal' }] }) })
  const v2 = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f2 })
  assert.equal((await v2.verifierJwt(await signer({ alg: 'ES256', kid: 'minimal' }, contenu(T0), A.privee), T0)).ok, true)
})

test('T15', 'JWKS indisponible / invalide ; cache expiré + échec ; cache valide sans requête', async () => {
  const A = await paire()
  const jeton = await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0), A.privee)
  const cas: Array<() => Response | Promise<Response>> = [
    () => { throw new Error('réseau') },
    () => new Response('pas du json', { status: 200 }),
    () => json({ keys: [] }),
    () => json({ keys: Array.from({ length: 11 }, (_, i) => jwk(A, 'k' + i)) }),
    () => json({ erreur: 'x' }, 500),
    () => json({ pas_de_keys: true }),
  ]
  for (const reponse of cas) {
    const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: fauxFetch({ reponse }).f })
    assert.deepEqual(await v.verifierJwt(jeton, T0), { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' })
  }
  // Délai dépassé
  const lent = creerVerificateurJwt({ urlJwks: URL_JWKS, delaiMs: 20, fetch: (_u, init) => new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('délai')))) })
  assert.deepEqual(await lent.verifierJwt(jeton, T0), { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' })
  // Cache valide : aucune nouvelle requête ; cache expiré + échec : indisponible
  let h = 0; let enPanne = false
  const { f, appels } = fauxFetch({ reponse: () => { if (enPanne) throw new Error('panne'); return json({ keys: [jwk(A, 'k1')] }) } })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f, horlogeMs: () => h })
  assert.equal((await v.verifierJwt(jeton, T0)).ok, true)
  h += 599_000
  assert.equal((await v.verifierJwt(jeton, T0)).ok, true)
  assert.equal(appels.length, 1)
  h += 2_000; enPanne = true
  assert.deepEqual(await v.verifierJwt(jeton, T0), { ok: false, motif: 'DEPENDANCE_INDISPONIBLE' })
})

test('T31', 'nouvelle clé publiée après le dernier rafraîchissement : refus < 60 s, acceptation après', async () => {
  const A = await paire(); const N = await paire()
  let cles: unknown[] = [jwk(A, 'k1')]
  let h = 0
  const { f } = fauxFetch({ reponse: () => json({ keys: cles }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f, horlogeMs: () => h })
  assert.equal((await v.verifierJwt(await signer({ alg: 'ES256', kid: 'k1' }, contenu(T0), A.privee), T0)).ok, true)
  cles = [jwk(A, 'k1'), jwk(N, 'k2')]
  const nouveau = await signer({ alg: 'ES256', kid: 'k2' }, contenu(T0), N.privee)
  h += 30_000
  assert.deepEqual(await v.verifierJwt(nouveau, T0), { ok: false, motif: 'SIGNATURE_INVALIDE' })
  h += 31_000
  assert.equal((await v.verifierJwt(nouveau, T0)).ok, true)
})

test('T33', 'JWKS RSA uniquement, jeton RS256 : ALGORITHME_REFUSE sans requête', async () => {
  const { f, appels } = fauxFetch({ reponse: () => json({ keys: [{ kty: 'RSA', kid: 'r1', alg: 'RS256', n: 'AQAB', e: 'AQAB' }] }) })
  const v = creerVerificateurJwt({ urlJwks: URL_JWKS, fetch: f })
  const j = b64({ alg: 'RS256', typ: 'JWT', kid: 'r1' }) + '.' + b64(contenu(T0)) + '.' + Buffer.from(new Uint8Array(256)).toString('base64url')
  assert.deepEqual(await v.verifierJwt(j, T0), { ok: false, motif: 'ALGORITHME_REFUSE' })
  assert.equal(appels.length, 0)
})

async function main() {
  // Maintient la boucle d'événements active : les minuteurs d'AbortSignal.timeout ne la retiennent pas.
  const maintien = setInterval(() => {}, 1000)
  let echecs = 0
  for (const [id, nom, fn] of tests) {
    try { await fn(); console.log(`PASS ${id} — ${nom}`) } catch (e) { echecs++; console.log(`FAIL ${id} — ${nom} :: ${(e as Error).message}`) }
  }
  console.log(`verificationJwt.test.ts : ${tests.length - echecs}/${tests.length} PASS`)
  clearInterval(maintien)
  if (echecs) process.exitCode = 1
}
main()
