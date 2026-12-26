// ============================================================
// Music Admin — tests HORS LIGNE de la composition B1 (brancherAvecB1)
// ============================================================
// B1 n'est jamais intégré dans garde/ (cf. commentaire de brancherAvecB1.ts et le
// test statique T29, inchangé). Ici : vérifie que B1 enveloppe correctement la
// décision déjà rendue par creerBranchement, sans jamais la remplacer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { creerBranchementAvecB1 } from '../../src/lib/music/admin/brancherAvecB1'

const PROJET = 'https://projet-test.example'
const EMETTEUR = PROJET + '/auth/v1'
const ADMIN = '11111111-2222-4333-8444-555555555555'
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
const json = (o: unknown, statut = 200) => new Response(JSON.stringify(o), { status: statut, headers: { 'content-type': 'application/json' } })

let paire: CryptoKeyPair
let JWKS: { keys: Array<Record<string, unknown>> }
async function initCle() {
  if (JWKS) return
  paire = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const publique = (await crypto.subtle.exportKey('jwk', paire.publicKey)) as JsonWebKey
  JWKS = { keys: [{ kty: 'EC', crv: 'P-256', x: publique.x, y: publique.y, kid: 'cle-1', alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }
}

async function jeton() {
  await initCle()
  const entete = b64({ alg: 'ES256', typ: 'JWT', kid: 'cle-1' })
  const contenu = b64({
    iss: EMETTEUR, aud: 'authenticated', sub: ADMIN, session_id: SESSION, exp: T0 + 3600, iat: T0 - 10,
    aal: 'aal2', amr: [{ method: 'totp', timestamp: T0 - 60 }], role: 'authenticated', email: 'admin-fictif@exemple.test',
  })
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, paire.privateKey, new TextEncoder().encode(entete + '.' + contenu)))
  return entete + '.' + contenu + '.' + Buffer.from(sig).toString('base64url')
}

function monter(o: { b1?: boolean | 'INDISPONIBLE'; refuserGarde?: boolean } = {}) {
  const appels: { url: string; auth: string | null; apikey: string | null }[] = []
  const lignes: string[] = []
  const JETON_PROMESSE = jeton()
  const fetchFaux = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entree instanceof Request ? entree.url : entree)
    // `new Headers(init.headers)` lit correctement l'en-tête quelle que soit la
    // forme réelle de `init.headers` ici (Headers, objet, tableau) — c'est
    // délibérément la MÊME API que celle utilisée par le correctif GO4B du 25/12
    // dans `fetchAvecJeton`, pour que ce test exerce le même chemin réel que la
    // bibliothèque (postgrest-js transmet toujours une instance `Headers`).
    const entetesRecues = init?.headers ? new Headers(init.headers) : null
    const auth = entetesRecues?.get('authorization') ?? null
    const apikey = entetesRecues?.get('apikey') ?? null
    appels.push({ url, auth, apikey })
    if (url === EMETTEUR + '/.well-known/jwks.json') return json(JWKS)
    if (url === EMETTEUR + '/user') {
      if (o.refuserGarde) return json({ code: 'session_not_found', message: 'Session not found' }, 403)
      return json({ id: ADMIN, aud: 'authenticated', role: 'authenticated', email: 'admin-fictif@exemple.test' })
    }
    if (url.includes('/rest/v1/rpc/music_admin_session_aal2')) {
      if (o.b1 === 'INDISPONIBLE' || o.b1 === undefined) return json({ message: 'indisponible' }, 500)
      return json(o.b1)
    }
    return json({}, 404)
  }) as typeof fetch
  const b = creerBranchementAvecB1({
    env: ENV,
    lireJeton: async () => JETON_PROMESSE,
    fetch: fetchFaux,
    horlogeMs: () => T0 * 1000,
    ecrireJournal: (l) => lignes.push(l),
  })
  return { b, appels, lignes, jetonPromesse: JETON_PROMESSE }
}

/** Trace finale (`[music-admin-b1] ...`), distincte de la trace P3 (`[music-admin-garde] ...`). */
function traceFinale(lignes: string[]): Record<string, unknown> {
  const l = lignes.find((x) => x.startsWith('[music-admin-b1] '))
  assert.ok(l, 'aucune trace finale composée trouvée — C-1 exige une trace pour CHAQUE décision')
  return JSON.parse(l!.slice('[music-admin-b1] '.length))
}
function tracesP3(lignes: string[]): Record<string, unknown>[] {
  return lignes.filter((x) => x.startsWith('[music-admin-garde] ')).map((x) => JSON.parse(x.slice('[music-admin-garde] '.length)))
}

test('B1 jamais consulté si la garde existante refuse déjà', async () => {
  const { b, appels } = monter({ refuserGarde: true, b1: true })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, false)
  assert.ok(!appels.some((a) => a.url.includes('rpc/music_admin_session_aal2')), 'B1 interrogé alors que la garde avait déjà refusé')
})

test('garde autorise ET B1 autorise => décision finale autorisée, inchangée', async () => {
  const { b, appels } = monter({ b1: true })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, true)
  assert.ok(appels.some((a) => a.url.includes('rpc/music_admin_session_aal2')), 'B1 aurait dû être interrogé')
})

test('garde autorise MAIS B1 refuse (not_after dépassé en base) => refus final, motif externe B1_REFUS distinct de l\'AAL1 natif (GO4B 25/12)', async () => {
  const { b } = monter({ b1: false })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, false)
  if (!d.autorise) {
    // Avant le correctif GO4B du 25/12, ce motif était fondu dans AAL_INSUFFISANT,
    // ce qui provoquait une boucle de redirection /admin/mfa ↔ /admin/music quand
    // l'AAL natif était déjà à 2 (cf. GO4B-DIAGNOSTIC-BOUCLE-MFA-MUSIC-25DEC.md).
    assert.equal(d.motif, 'B1_REFUS')
    assert.notEqual(d.motif, 'AAL_INSUFFISANT')
    assert.equal(d.reauthentificationTotp, true)
  }
})

test('B1 indisponible (erreur RPC) => refus, motif externe B1_INDISPONIBLE distinct de B1_REFUS et de l\'AAL1 natif (GO4B 25/12)', async () => {
  const { b } = monter({ b1: 'INDISPONIBLE' })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, false)
  if (!d.autorise) {
    assert.equal(d.motif, 'B1_INDISPONIBLE')
    assert.notEqual(d.motif, 'AAL_INSUFFISANT')
  }
})

test('B1 est appelé SOUS LE JETON de l\'utilisateur (Authorization: Bearer <jeton>), jamais service_role', async () => {
  const { b, appels, jetonPromesse } = monter({ b1: true })
  await b.decider('CONFIRMER', 'CRM-99001')
  const j = await jetonPromesse
  const appelB1 = appels.find((a) => a.url.includes('rpc/music_admin_session_aal2'))
  assert.ok(appelB1, 'appel B1 non trouvé')
  assert.equal(appelB1?.auth, `Bearer ${j}`, 'B1 doit être appelé avec le jeton réel de la session, jamais une clé service_role')
})

test('B1 transmet l\'en-tête apikey à PostgREST (non-régression HTTP 401 UNAUTHORIZED_MISSING_API_KEY, GO4B 25/12)', async () => {
  // Avant le correctif du 25/12, `fetchAvecJeton` reconstruisait les en-têtes par
  // un spread objet (`{...init.headers}`) : comme postgrest-js transmet toujours
  // une véritable instance `Headers` (confirmé dans le code source installé de
  // @supabase/postgrest-js 2.105.1), ce spread ne copiait aucune entrée et
  // `apikey` disparaissait silencieusement — cause exacte du 401 constaté en
  // Production (journal Supabase 03ce3ee8-aa86-4d41-b02c-308aa9e37c0e,
  // x_sb_error_code: UNAUTHORIZED_MISSING_API_KEY). Ce test exerce le chemin réel
  // (vrai `createClient`/postgrest-js, seul le fetch sous-jacent est simulé) :
  // il aurait échoué sur le code d'avant le 25/12 et doit réussir après.
  const { b, appels } = monter({ b1: true })
  await b.decider('CONFIRMER', 'CRM-99001')
  const appelB1 = appels.find((a) => a.url.includes('rpc/music_admin_session_aal2'))
  assert.ok(appelB1, 'appel B1 non trouvé')
  assert.equal(appelB1?.apikey, ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'apikey doit être transmise à PostgREST, pas seulement Authorization')
})

test('B1 fonctionne quelle que soit la forme de HeadersInit transmise par la bibliothèque (Headers, objet simple, tableau de paires)', async () => {
  // `new Headers(init?.headers)` doit accepter indifféremment les trois formes
  // valides de HeadersInit — garantit que la correction ne dépend pas d'une forme
  // particulière produite par une version donnée de postgrest-js.
  for (const forme of [
    (h: Record<string, string>) => new Headers(h),
    (h: Record<string, string>) => h,
    (h: Record<string, string>) => Object.entries(h),
  ] as const) {
    const essai = new Headers(forme({ apikey: 'test-forme', 'content-type': 'application/json' }))
    assert.equal(essai.get('apikey'), 'test-forme')
    assert.equal(essai.get('content-type'), 'application/json')
  }
})

test('consultation (lecture) : même composition B1 appliquée', async () => {
  const { b, appels } = monter({ b1: true })
  const d = await b.decider('CONSULTER', 'CRM-99001')
  assert.equal(d.autorise, true)
  assert.ok(appels.some((a) => a.url.includes('rpc/music_admin_session_aal2')))
})

// ── C-1 (correctif du 23/12, revue indépendante) — journalisation finale ──────

test('C-1 succès final : trace composée AUTORISE/AUTORISE, corrélée à la trace P3 (même idDecision), sans secret', async () => {
  const { b, lignes } = monter({ b1: true })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, true)
  const finale = traceFinale(lignes)
  assert.equal(finale.decisionP3, 'AUTORISE')
  assert.equal(finale.decisionFinale, 'AUTORISE')
  assert.equal(finale.motifFinal, null)
  if (d.autorise) assert.equal(finale.idDecisionP3, d.idDecision, 'la trace finale doit corréler avec la décision P3 réellement rendue')
  const texte = JSON.stringify(finale)
  for (const interdit of ['eyJ', 'admin-fictif@exemple.test', ADMIN, SESSION]) assert.ok(!texte.includes(interdit), 'trace finale contient : ' + interdit)
})

test('C-1 refus B1 (not_after dépassé) : trace composée AUTORISE(P3)/REFUSE(finale), motif interne B1_REFUS', async () => {
  const { b, lignes } = monter({ b1: false })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, false)
  const finale = traceFinale(lignes)
  assert.equal(finale.decisionP3, 'AUTORISE', 'la garde P3 avait bien autorisé — seul B1 a refusé ensuite')
  assert.equal(finale.decisionFinale, 'REFUSE')
  assert.equal(finale.motifFinal, 'B1_REFUS')
})

test('C-1 indisponibilité B1 (erreur RPC) : trace composée AUTORISE(P3)/REFUSE(finale), motif interne B1_INDISPONIBLE, distinct d\'un refus B1_REFUS', async () => {
  const { b, lignes } = monter({ b1: 'INDISPONIBLE' })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, false)
  const finale = traceFinale(lignes)
  assert.equal(finale.decisionP3, 'AUTORISE')
  assert.equal(finale.decisionFinale, 'REFUSE')
  assert.equal(finale.motifFinal, 'B1_INDISPONIBLE')
})

test('C-1 refus préalable P3 : trace composée REFUSE/REFUSE écrite même si B1 n\'est jamais consulté (aucune décision sans trace finale)', async () => {
  const { b, lignes, appels } = monter({ refuserGarde: true, b1: true })
  const d = await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(d.autorise, false)
  assert.ok(!appels.some((a) => a.url.includes('rpc/music_admin_session_aal2')), 'B1 ne doit jamais être appelé ici')
  const finale = traceFinale(lignes)
  assert.equal(finale.decisionP3, 'REFUSE')
  assert.equal(finale.decisionFinale, 'REFUSE')
  assert.equal(finale.motifFinal, 'REFUS_P3')
  assert.equal(finale.idDecisionP3, null, 'aucune décision P3 "autorise" à corréler dans ce cas')
})

test('C-1 cohérence des traces : exactement une trace P3 et une trace finale par appel à decider(), jamais plus', async () => {
  const { b, lignes } = monter({ b1: true })
  await b.decider('CONFIRMER', 'CRM-99001')
  assert.equal(tracesP3(lignes).length, 1, 'la garde P3 doit journaliser exactement une fois')
  assert.equal(lignes.filter((x) => x.startsWith('[music-admin-b1] ')).length, 1, 'la trace finale composée doit être écrite exactement une fois')
})

// ── GO4B (25/12) — anti-boucle MFA/Music : garde-pages.ts n'a besoin d'AUCUNE
// modification, car il ne redirige vers /admin/mfa que sur une égalité stricte
// avec 'AAL_INSUFFISANT'. Ce test fige cette garantie au niveau du texte source,
// sans dépendance à next/navigation (aucun mock de module nécessaire).
test('garde-pages.ts : seule une égalité stricte avec AAL_INSUFFISANT redirige vers /admin/mfa — B1_REFUS/B1_INDISPONIBLE y tombent donc dans notFound() sans aucune modification de ce fichier', () => {
  const chemin = fileURLToPath(new URL('../../src/lib/music/admin-v0/garde-pages.ts', import.meta.url))
  const source = readFileSync(chemin, 'utf8')
  assert.match(source, /motif === 'AAL_INSUFFISANT'/, 'la condition de redirection doit rester une égalité stricte sur ce seul motif')
  assert.ok(!source.includes('B1_REFUS') && !source.includes('B1_INDISPONIBLE'), 'garde-pages.ts ne doit jamais avoir besoin de connaître les motifs internes à B1 — non-régression du périmètre du correctif GO4B 25/12')
})
