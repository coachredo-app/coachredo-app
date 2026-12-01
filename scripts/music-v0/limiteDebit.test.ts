// ============================================================
// MUSIC-LAUNCH-08 — tests OFFLINE de la limitation de débit de POST /api/music/commandes
// ============================================================
// Doubles locaux uniquement (aucun réseau, aucune base). L'atomicité RÉELLE est prouvée par le banc SQL
// (run-db-test-limite-debit.sh) ; ici : place du contrôle, réponses 429 / 503, fermeture sûre, non-régression.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { traiterCreationCommande, type DependancesCreation, type ResultatRpcCreation } from '../../src/lib/music/creationCommande'
import type { CommandeValidee } from '../../src/lib/music/commande'
import { adresseClient, LIMITE_COMMANDES, FENETRE_COMMANDES_S, type ResultatLimite } from '../../src/lib/music/limiteDebit'
import { verifierLimiteCommande } from '../../src/lib/music/server/limiteDebit'

let passes = 0, echecs = 0
function ok(nom: string, cond: boolean) { if (cond) { passes++; console.log('PASS  ' + nom) } else { echecs++; console.log('ÉCHEC ' + nom) } }
const ORIGINE = 'https://www.coachredo.com'
const MAINTENANT = new Date('2026-10-20T10:00:00Z')
const corpsValide = (cle: string) => JSON.stringify({
  cle_idempotence: cle, prenom: 'Awa', email: 'awa@exemple.invalid', whatsapp_indicatif: '+221', whatsapp_numero: '700000000',
  relation: 'Mon père', relation_autre: '', beneficiaire_prenom: 'Moussa', occasion: 'Hommage', date_souhaitee: null, site_web: '',
  // MUSIC-LAUNCH-09 (intégration avec C2) : acceptation des CGV exigée par la validation C2 ; seul changement de ce fichier.
  cgv_acceptee: true, cgv_version: 'cgv-music-v0-2026-10',
})
const cle = (i: number) => `3f2a1c9e-8b4d-4e6f-9a1b-${String(i).padStart(12, '0')}`

// Double de stockage partagé ATOMIQUE (sérialisation par clé, délais aléatoires pour entrelacer les appels).
function stockageAtomique(limite = LIMITE_COMMANDES) {
  const comptes = new Map<string, number>(); const files = new Map<string, Promise<unknown>>(); let appels = 0
  const limiter = (adresse: string | null): Promise<ResultatLimite> => {
    appels++
    const k = adresse ?? 'adresse-inconnue'
    const suite = (files.get(k) ?? Promise.resolve()).then(async () => {
      await new Promise((r) => setTimeout(r, Math.random() * 5))
      const n = comptes.get(k) ?? 0
      if (n >= limite) return { autorise: false as const, reessayerDans: FENETRE_COMMANDES_S }
      comptes.set(k, n + 1); return { autorise: true as const }
    })
    files.set(k, suite); return suite
  }
  return { limiter, appels: () => appels }
}

async function scenarios() {
  const journal: string[] = []
  const deps = (limiter: DependancesCreation['limiter'], creees: CommandeValidee[]): DependancesCreation => {
    let n = 4
    return {
      originesAutorisees: [ORIGINE], journaliser: (c) => journal.push(c), maintenant: () => MAINTENANT, limiter,
      creer: async (c): Promise<ResultatRpcCreation> => { creees.push(c); return { reference: 'CRM-' + String(++n).padStart(5, '0'), existante: false } },
    }
  }
  const post = (i: number, adresse: string | null = '203.0.113.10') => ({ methode: 'POST', origine: ORIGINE, typeContenu: 'application/json', corps: corpsValide(cle(i)), adresse })

  // 1. Cinq requêtes puis dépassement
  {
    const s = stockageAtomique(); const creees: CommandeValidee[] = []; const d = deps(s.limiter, creees); const statuts: number[] = []
    for (let i = 1; i <= 7; i++) statuts.push((await traiterCreationCommande(post(i), d)).statut)
    ok('1. même adresse : 5 créations (201) puis 429, 429', JSON.stringify(statuts) === '[201,201,201,201,201,429,429]')
    ok('1. aucune création au-delà du seuil (5 appels à la RPC de création)', creees.length === 5)
    const r = await traiterCreationCommande(post(8), d)
    ok('1. 429 : corps générique TROP_DE_REQUETES, Retry-After en secondes, en-têtes CORS conservés',
      r.statut === 429 && JSON.stringify(r.corps) === '{"error":"TROP_DE_REQUETES"}' && r.enTetes['Retry-After'] === '600' && r.enTetes['Access-Control-Allow-Origin'] === ORIGINE)
    const autre = await traiterCreationCommande(post(9, '203.0.113.11'), d)
    ok('1. autre adresse : indépendante (201)', autre.statut === 201)
  }
  // 2. Concurrence : 20 requêtes simultanées, même adresse
  {
    const s = stockageAtomique(); const creees: CommandeValidee[] = []; const d = deps(s.limiter, creees)
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => traiterCreationCommande(post(100 + i), d)))
    ok('2. 20 requêtes simultanées : exactement 5 créations, 15 refus 429', res.filter((r) => r.statut === 201).length === 5 && res.filter((r) => r.statut === 429).length === 15 && creees.length === 5)
  }
  // 3. Indisponibilité du stockage
  {
    const creees: CommandeValidee[] = []
    let r = await traiterCreationCommande(post(200), deps(async () => ({ indisponible: true }), creees))
    ok('3. stockage indisponible : 503 SERVICE_TEMPORAIREMENT_INDISPONIBLE, Retry-After 60, aucune création',
      r.statut === 503 && JSON.stringify(r.corps) === '{"error":"SERVICE_TEMPORAIREMENT_INDISPONIBLE"}' && r.enTetes['Retry-After'] === '60' && creees.length === 0)
    r = await traiterCreationCommande(post(201), deps(async () => { throw new Error('réseau') }, creees))
    ok('3. exception du limiteur : 503, aucune création', r.statut === 503 && creees.length === 0)
    const t0 = Date.now()
    const lent = await verifierLimiteCommande('203.0.113.1', { rpc: () => new Promise(() => {}), delaiMs: 50 })
    ok('3. stockage qui ne répond pas : « indisponible » après le délai (≈ 50 ms)', 'indisponible' in lent && Date.now() - t0 < 1000)
    ok('3. erreur RPC → indisponible', 'indisponible' in (await verifierLimiteCommande('x', { rpc: async () => ({ data: null, error: { code: '42501' } }) })))
    ok('3. exception réseau du client → indisponible', 'indisponible' in (await verifierLimiteCommande('x', { rpc: async () => { throw new Error('ECONNRESET') } })))
    ok('3. réponse inattendue (null, chaîne, champ manquant) → indisponible',
      ['indisponible' in (await verifierLimiteCommande('x', { rpc: async () => ({ data: null, error: null }) })),
       'indisponible' in (await verifierLimiteCommande('x', { rpc: async () => ({ data: 'oui', error: null }) })),
       'indisponible' in (await verifierLimiteCommande('x', { rpc: async () => ({ data: { error: 'PARAMETRES_INVALIDES' }, error: null }) }))].every(Boolean))
    const envoye: Record<string, unknown>[] = []
    const okr = await verifierLimiteCommande('198.51.100.2', { rpc: async (_n, p) => { envoye.push(p); return { data: { autorise: true, restant: 4 }, error: null } } })
    ok('3. réponse « autorisé » : paramètres 5 / 600 / adresse transmis à la RPC', 'autorise' in okr && okr.autorise && JSON.stringify(envoye[0]) === '{"p_adresse":"198.51.100.2","p_limite":5,"p_fenetre_s":600}')
    const ref = await verifierLimiteCommande('x', { rpc: async () => ({ data: { autorise: false, reessayer_dans: 123.4 }, error: null }) })
    ok('3. réponse « refusé » : délai arrondi au supérieur (124 s)', 'autorise' in ref && !ref.autorise && ref.reessayerDans === 124)
  }
  // 4. Non-régression du parcours normal et place du contrôle
  {
    const s = stockageAtomique(); const creees: CommandeValidee[] = []; const d = deps(s.limiter, creees)
    const r = await traiterCreationCommande(post(300), d)
    ok('4. parcours normal : 201 et référence seule', r.statut === 201 && JSON.stringify(r.corps) === '{"reference":"CRM-00005"}')
    const avant = s.appels()
    await traiterCreationCommande({ ...post(301), methode: 'OPTIONS', corps: '' }, d)
    await traiterCreationCommande({ ...post(302), origine: 'https://exemple.invalid' }, d)
    await traiterCreationCommande({ ...post(303), methode: 'GET' }, d)
    ok('4. préflight OPTIONS, origine refusée (403) et méthode GET (405) : non comptés', s.appels() === avant)
    const sans = await traiterCreationCommande(post(304), deps(undefined, []))
    ok('4. sans limiteur injecté : comportement d\'origine inchangé (201)', sans.statut === 201)
    const avantCorps = s.appels()
    const inval = await traiterCreationCommande({ ...post(305), corps: '{pas du json' }, d)
    ok('4. corps invalide : compté (contrôle avant lecture du corps) puis 400', inval.statut === 400 && s.appels() === avantCorps + 1)
  }
  // 5. Adresse du client : source fiable uniquement
  {
    const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null })
    ok('5. x-forwarded-for : première adresse retenue', adresseClient(h({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })) === '203.0.113.7')
    ok('5. IPv6 acceptée (normalisée en minuscules)', adresseClient(h({ 'x-forwarded-for': '2001:DB8::1' })) === '2001:db8::1')
    ok('5. x-real-ip et x-vercel-forwarded-for ignorés', adresseClient(h({ 'x-real-ip': '203.0.113.8', 'x-vercel-forwarded-for': '203.0.113.9' })) === null)
    ok('5. valeur invalide ou injectée → null (clé commune, jamais exemptée)',
      [adresseClient(h({ 'x-forwarded-for': 'abc' })), adresseClient(h({ 'x-forwarded-for': '999.1.1.1' })), adresseClient(h({ 'x-forwarded-for': "1.2.3.4'; drop" })), adresseClient(h({}))].every((v) => v === null))
    const s = stockageAtomique(); const creees: CommandeValidee[] = []; const d = deps(s.limiter, creees)
    const st: number[] = []; for (let i = 0; i < 6; i++) st.push((await traiterCreationCommande(post(400 + i, null), d)).statut)
    ok('5. adresse inconnue : limitée comme une adresse (5 puis 429)', JSON.stringify(st) === '[201,201,201,201,201,429]')
  }
  // 6. Câblage de la route et indépendance du domaine
  {
    const route = readFileSync(join(__dirname, '../../../src/app/api/music/commandes/route.ts'), 'utf8')
    ok('6. route : limiteur et adresse toujours fournis en production', /limiter: \(adresse\) => verifierLimiteCommande\(adresse\)/.test(route) && /adresse: adresseClient\(request\.headers\)/.test(route))
    const lib = readFileSync(join(__dirname, '../../../src/lib/music/creationCommande.ts'), 'utf8') + readFileSync(join(__dirname, '../../../src/lib/music/limiteDebit.ts'), 'utf8')
    ok('6. aucune dépendance au domaine (Host) ni compteur en mémoire dans la limitation', !/['"]host['"]/i.test(lib) && !/new Map|setInterval/.test(lib))
  }
  ok('journaux : codes techniques uniquement (aucune adresse IP)', journal.length > 0 && !journal.some((c) => /\d+\.\d+\.\d+\.\d+|:/.test(c)))
}

scenarios().then(() => { console.log(`\n${passes}/${passes + echecs} PASS`); if (echecs > 0) process.exit(1) })
