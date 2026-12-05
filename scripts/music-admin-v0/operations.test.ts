// ============================================================
// Music Admin Web V0 — tests HORS LIGNE des opérations (D1)
// ============================================================
// Faux client RPC (aucun réseau, aucune base) ; données EXCLUSIVEMENT FICTIVES.
// Vérifie : signature SQL exacte, aucun appel si entrée invalide, traduction
// des erreurs, lien rendu une seule fois, journal sans donnée personnelle.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import {
  confirmerPaiement, regenererLien, revoquerLien, annulerCommande, lireQuestionnaire, lireSuivi, enregistrerBrief, envoyerBrief, type Contexte,
} from '../../src/lib/music/admin-v0/operations'
import { empreinteJeton } from '../../src/lib/music/admin-v0/lien'
import { SECTIONS_BRIEF } from '../../src/lib/music/brief'
import type { ClientRpc, EvenementJournal } from '../../src/lib/music/admin-v0/types'

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const REF = 'CRM-99901'
const FIXE = Buffer.alloc(32, 9)
const JETON_FIXE = FIXE.toString('base64url')

type Appel = { nom: string; params: Record<string, unknown> }
function faux(reponse: (a: Appel) => { data: unknown; error: unknown } | Promise<never>) {
  const appels: Appel[] = []
  const client: ClientRpc = { rpc: (nom, params) => { const a = { nom, params }; appels.push(a); return Promise.resolve(reponse(a)) as never } }
  const journal: EvenementJournal[] = []
  const ctx: Contexte = { client, alea: () => FIXE, journal: (e) => journal.push(e) }
  return { ctx, appels, journal }
}
const ok = (data: unknown) => () => ({ data, error: null })

// ── Signatures SQL V0 : lues dans les migrations du dépôt (source de vérité) ──
function signature(fichier: string, nom: string): string[] {
  const sql = readFileSync(resolve(RACINE, 'supabase/migrations', fichier), 'utf8')
  const m = new RegExp('create or replace function public\\.' + nom + '\\s*\\(([^)]*)\\)', 'i').exec(sql)
  assert.ok(m, nom + ' absente de ' + fichier)
  return m[1].split(',').map((p) => p.trim().split(/\s+/)[0]).filter(Boolean)
}
const ATTENDU: Record<string, [string, string[]]> = {
  music_confirmer_paiement: ['020_music_v0_commandes.sql', ['p_reference', 'p_ref_wave', 'p_empreinte']],
  music_regenerer_lien_questionnaire: ['020_music_v0_commandes.sql', ['p_reference', 'p_empreinte']],
  music_revoquer_lien_questionnaire: ['020_music_v0_commandes.sql', ['p_reference']],
  music_annuler_commande: ['020_music_v0_commandes.sql', ['p_reference', 'p_motif']],
  music_admin_questionnaire: ['022_music_v0_brief.sql', ['p_reference']],
  music_admin_brief_enregistrer: ['022_music_v0_brief.sql', ['p_reference', 'p_contenu']],
  music_admin_brief_envoyer: ['022_music_v0_brief.sql', ['p_reference', 'p_empreinte']],
  music_admin_brief_suivi: ['022_music_v0_brief.sql', ['p_reference']],
}

test('signatures : les 8 fonctions V0 existent avec ces paramètres exacts, accordées au seul service_role', () => {
  for (const [nom, [fichier, params]] of Object.entries(ATTENDU)) {
    assert.deepEqual(signature(fichier, nom), params, nom)
    const sql = readFileSync(resolve(RACINE, 'supabase/migrations', fichier), 'utf8')
    assert.match(sql, new RegExp('grant execute on function public\\.' + nom + '\\([^)]*\\) to service_role;'), nom + ' : grant service_role')
    assert.match(sql, new RegExp('revoke all on function public\\.' + nom + '\\([^)]*\\) from public, anon, authenticated;'), nom + ' : revoke')
  }
  // Aucune trace de la 030 dans la base de travail.
  assert.equal(readFileSync(resolve(RACINE, 'supabase/migrations/022_music_v0_brief.sql'), 'utf8').includes('music_admin_journaliser'), false)
})

async function appelsDe(): Promise<Appel[]> {
  const tous: Appel[] = []
  const enr = (data: unknown) => { const f = faux(ok(data)); return f }
  const cas: [Promise<unknown>, Appel[]][] = []
  for (const [fn, data, entree] of [
    [confirmerPaiement, { reference: REF, statut: 'PAYÉE', expire_le: 'x' }, { reference: REF, refWave: 'TX-FICTIF-1', confirmation: 'on' }],
    [regenererLien, { reference: REF, expire_le: 'x' }, { reference: REF }],
    [revoquerLien, { reference: REF }, { reference: REF, confirmation: 'on' }],
    [annulerCommande, { reference: REF }, { reference: REF, motif: 'Doublon fictif', confirmation: 'on' }],
    [lireQuestionnaire, { reference: REF, responses: {} }, { reference: REF }],
    [lireSuivi, { reference: REF, statut: 'PAYÉE' }, { reference: REF }],
    [enregistrerBrief, { reference: REF, version: 1 }, { reference: REF, champs: Object.fromEntries(SECTIONS_BRIEF.map((s) => [s.cle, 'Texte fictif'])) }],
    [envoyerBrief, { reference: REF, version: 1 }, { reference: REF, confirmation: 'on' }],
  ] as const) {
    const f = enr(data)
    cas.push([(fn as (c: Contexte, e: never) => Promise<unknown>)(f.ctx, entree as never), f.appels])
  }
  for (const [p, a] of cas) { await p; tous.push(...a) }
  return tous
}

test('appels : chaque opération appelle UNE fonction V0, avec exactement les paramètres de sa signature', async () => {
  const appels = await appelsDe()
  assert.equal(appels.length, 8)
  for (const a of appels) {
    assert.ok(ATTENDU[a.nom], 'fonction non autorisée : ' + a.nom)
    assert.deepEqual(Object.keys(a.params).sort(), [...ATTENDU[a.nom][1]].sort(), a.nom)
    assert.equal(a.params.p_reference, REF)
  }
  assert.deepEqual(appels.map((a) => a.nom).sort(), Object.keys(ATTENDU).sort())
})

test('paiement : succès → lien unique, empreinte seule envoyée, référence Wave nettoyée', async () => {
  const f = faux(ok({ reference: REF, statut: 'PAYÉE', expire_le: '2026-12-10T00:00:00Z' }))
  const r = await confirmerPaiement(f.ctx, { reference: ' crm-99901 ', refWave: '  TX-FICTIF-1 ', confirmation: 'on' })
  assert.ok(r.ok)
  assert.equal(r.valeur.lien, 'https://www.coachredo.app/fr/music/questionnaire#t=' + JETON_FIXE)
  assert.equal(r.valeur.expire_le, '2026-12-10T00:00:00Z')
  assert.deepEqual(f.appels[0].params, { p_reference: REF, p_ref_wave: 'TX-FICTIF-1', p_empreinte: empreinteJeton(JETON_FIXE) })
  assert.equal(JSON.stringify(f.appels).includes(JETON_FIXE), false, 'le jeton en clair n’est jamais envoyé à la base')
})

test('paiement : AUCUN appel si confirmation absente, référence Wave vide/trop longue, référence invalide', async () => {
  for (const [entree, code] of [
    [{ reference: REF, refWave: 'TX', confirmation: undefined }, 'CONFIRMATION_REQUISE'],
    [{ reference: REF, refWave: '', confirmation: 'on' }, 'REF_WAVE_REQUISE'],
    [{ reference: REF, refWave: 'x'.repeat(121), confirmation: 'on' }, 'REF_WAVE_TROP_LONGUE'],
    [{ reference: 'CRM-1', refWave: 'TX', confirmation: 'on' }, 'REFERENCE_INVALIDE'],
  ] as const) {
    const f = faux(ok({}))
    const r = await confirmerPaiement(f.ctx, entree)
    assert.equal(r.ok, false); assert.equal(!r.ok && r.code, code)
    assert.equal(f.appels.length, 0, code + ' : aucun appel')
  }
})

test('paiement : base de liens invalide → aucun appel (jamais de paiement confirmé sans lien constructible)', async () => {
  const f = faux(ok({ reference: REF, statut: 'PAYÉE', expire_le: 'x' }))
  const r = await confirmerPaiement({ ...f.ctx, base: 'http://evil.test' }, { reference: REF, refWave: 'TX', confirmation: 'on' })
  assert.equal(!r.ok && r.code, 'ERREUR_TECHNIQUE')
  assert.equal(f.appels.length, 0)
})

test('paiement : refus SQL traduits (statut, introuvable), erreurs techniques et exceptions jamais brutes', async () => {
  const st = await confirmerPaiement(faux(ok({ error: 'STATUT_INCOMPATIBLE', statut: 'PAYÉE' })).ctx, { reference: REF, refWave: 'TX', confirmation: 'on' })
  assert.equal(!st.ok && st.code, 'STATUT_INCOMPATIBLE'); assert.match(!st.ok ? st.message : '', /statut actuel : PAYÉE/)
  assert.equal(!st.ok && st.statut, 'PAYÉE')
  const intro = await confirmerPaiement(faux(ok({ error: 'COMMANDE_INTROUVABLE' })).ctx, { reference: REF, refWave: 'TX', confirmation: 'on' })
  assert.equal(!intro.ok && intro.code, 'COMMANDE_INTROUVABLE')
  const secret = 'permission denied for function music_confirmer_paiement — clé eyJhbGciOi.FAUX'
  const tech = await confirmerPaiement(faux(() => ({ data: null, error: { code: '42501', message: secret } })).ctx, { reference: REF, refWave: 'TX', confirmation: 'on' })
  assert.equal(!tech.ok && tech.code, 'ERREUR_TECHNIQUE'); assert.doesNotMatch(JSON.stringify(tech), /permission|eyJ|42501/)
  const exc = await confirmerPaiement(faux(() => Promise.reject(new Error(secret)) as never).ctx, { reference: REF, refWave: 'TX', confirmation: 'on' })
  assert.equal(!exc.ok && exc.code, 'ERREUR_TECHNIQUE'); assert.doesNotMatch(JSON.stringify(exc), /permission|eyJ/)
  const inconnu = await confirmerPaiement(faux(ok({ error: 'NOUVEAU_CODE_INCONNU <b>' })).ctx, { reference: REF, refWave: 'TX', confirmation: 'on' })
  assert.equal(!inconnu.ok && inconnu.code, 'ERREUR_TECHNIQUE')
  const vide = await confirmerPaiement(faux(ok(null)).ctx, { reference: REF, refWave: 'TX', confirmation: 'on' })
  assert.equal(!vide.ok && vide.code, 'REPONSE_INATTENDUE')
})

test('lien : régénérer rend un nouveau lien ; révoquer et annuler exigent la confirmation', async () => {
  const f = faux(ok({ reference: REF, expire_le: 'x' }))
  const r = await regenererLien(f.ctx, { reference: REF })
  assert.ok(r.ok); assert.equal(f.appels[0].params.p_empreinte, empreinteJeton(JETON_FIXE))
  for (const op of [revoquerLien, annulerCommande] as const) {
    const g = faux(ok({ reference: REF }))
    const x = await (op as (c: Contexte, e: object) => Promise<{ ok: boolean; code?: string }>)(g.ctx, { reference: REF, motif: null })
    assert.equal(x.code, 'CONFIRMATION_REQUISE'); assert.equal(g.appels.length, 0)
  }
  const a = faux(ok({ reference: REF }))
  assert.equal((await annulerCommande(a.ctx, { reference: REF, motif: '   ', confirmation: 'on' })).ok, true)
  assert.equal(a.appels[0].params.p_motif, null)
})

test('questionnaire et suivi : réponse vérifiée (référence identique), sinon REPONSE_INATTENDUE', async () => {
  const q = await lireQuestionnaire(faux(ok({ reference: REF, statut: 'QUESTIONNAIRE_REÇU', responses: { etape2: {} } })).ctx, { reference: REF })
  assert.ok(q.ok)
  const autre = await lireQuestionnaire(faux(ok({ reference: 'CRM-00001', responses: {} })).ctx, { reference: REF })
  assert.equal(!autre.ok && autre.code, 'REPONSE_INATTENDUE')
  const s = await lireSuivi(faux(ok({ reference: REF, statut: 'BRIEF_À_VALIDER', paye_le: 'p', questionnaire_envoye_le: 'q', brief: { version: 2 }, versions: [{ version: 1 }] })).ctx, { reference: REF })
  assert.ok(s.ok); assert.equal(s.valeur.versions.length, 1); assert.equal(s.valeur.brief?.version, 2)
  const sv = await lireSuivi(faux(ok({ reference: REF, statut: 'PAYÉE', brief: null })).ctx, { reference: REF })
  assert.ok(sv.ok); assert.equal(sv.valeur.brief, null); assert.deepEqual(sv.valeur.versions, [])
  const absent = await lireQuestionnaire(faux(ok({ error: 'QUESTIONNAIRE_INTROUVABLE' })).ctx, { reference: REF })
  assert.equal(!absent.ok && absent.code, 'QUESTIONNAIRE_INTROUVABLE')
})

test('résumé : section obligatoire vide → refus SANS appel ; contenu valide → p_contenu exact ; refus base traduit', async () => {
  const champs = Object.fromEntries(SECTIONS_BRIEF.map((s) => [s.cle, s.requis ? 'Texte fictif' : '']))
  const f0 = faux(ok({}))
  const r0 = await enregistrerBrief(f0.ctx, { reference: REF, champs: { ...champs, message: '  ' } })
  assert.equal(r0.ok, false); assert.equal(!r0.ok && r0.code, 'RESUME_INVALIDE'); assert.equal(f0.appels.length, 0)
  const f1 = faux(ok({ reference: REF, version: 3, envoye: false }))
  const r1 = await enregistrerBrief(f1.ctx, { reference: REF, champs })
  assert.ok(r1.ok); assert.equal(r1.ok && r1.valeur.version, 3)
  assert.deepEqual(f1.appels[0].params.p_contenu, Object.fromEntries(SECTIONS_BRIEF.filter((s) => s.requis).map((s) => [s.cle, 'Texte fictif'])))
  const r2 = await enregistrerBrief(faux(ok({ error: 'CONTENU_INVALIDE', champ: 'histoire:longueur' })).ctx, { reference: REF, champs })
  assert.equal(!r2.ok && r2.code, 'CONTENU_INVALIDE'); assert.equal(!r2.ok && 'champ' in r2 && r2.champ, 'histoire:longueur')
  const r3 = await enregistrerBrief(faux(ok({ error: 'CONTENU_INVALIDE', champ: '<img src=x>' })).ctx, { reference: REF, champs })
  assert.equal(!r3.ok && 'champ' in r3 && r3.champ, false, 'champ non conforme jamais propagé')
  const r4 = await enregistrerBrief(faux(ok({ error: 'BRIEF_DEJA_VALIDE' })).ctx, { reference: REF, champs })
  assert.equal(!r4.ok && r4.code, 'BRIEF_DEJA_VALIDE')
})

test('envoi du résumé : lien unique de résumé, correction en attente traduite, confirmation exigée', async () => {
  const f = faux(ok({ reference: REF, version: 2, envoye_le: 'e', expire_le: 'x', reenvoi: true }))
  const r = await envoyerBrief(f.ctx, { reference: REF, confirmation: 'on' })
  assert.ok(r.ok)
  assert.equal(r.valeur.lien, 'https://www.coachredo.app/fr/music/resume#t=' + JETON_FIXE)
  assert.equal(r.valeur.version, 2); assert.equal(r.valeur.reenvoi, true)
  const c = await envoyerBrief(faux(ok({ error: 'CORRECTION_EN_ATTENTE' })).ctx, { reference: REF, confirmation: 'on' })
  assert.equal(!c.ok && c.code, 'CORRECTION_EN_ATTENTE')
  const g = faux(ok({}))
  const sans = await envoyerBrief(g.ctx, { reference: REF, confirmation: '' })
  assert.equal(!sans.ok && sans.code, 'CONFIRMATION_REQUISE'); assert.equal(g.appels.length, 0)
})

test('journal : action, référence et code seulement — jamais lien, jeton, empreinte, réf. Wave, motif ni contenu', async () => {
  const tous: EvenementJournal[] = []
  const espion = (data: unknown) => { const f = faux(ok(data)); f.ctx.journal = (e) => tous.push(e); return f.ctx }
  await confirmerPaiement(espion({ reference: REF, statut: 'PAYÉE', expire_le: 'x' }), { reference: REF, refWave: 'TX-SECRET-WAVE', confirmation: 'on' })
  await annulerCommande(espion({ reference: REF }), { reference: REF, motif: 'Motif fictif confidentiel', confirmation: 'on' })
  await envoyerBrief(espion({ reference: REF, version: 1 }), { reference: REF, confirmation: 'on' })
  await enregistrerBrief(espion({ reference: REF, version: 1 }), { reference: REF, champs: Object.fromEntries(SECTIONS_BRIEF.map((s) => [s.cle, 'Histoire Mariam fictive'])) })
  await confirmerPaiement(espion({ error: 'STATUT_INCOMPATIBLE', statut: 'PAYÉE' }), { reference: REF, refWave: 'TX', confirmation: 'on' })
  const texte = JSON.stringify(tous)
  for (const interdit of [JETON_FIXE, empreinteJeton(JETON_FIXE), 'TX-SECRET-WAVE', 'Motif fictif', 'Mariam', 'http', '#t=']) assert.equal(texte.includes(interdit), false, interdit)
  for (const e of tous) assert.deepEqual(Object.keys(e).sort(), ['action', 'reference', 'resultat'])
  assert.deepEqual(tous.map((e) => e.resultat), ['ok', 'ok', 'ok', 'ok', 'STATUT_INCOMPATIBLE'])
})

test('journal défaillant : n’interrompt jamais l’opération', async () => {
  const f = faux(ok({ reference: REF, expire_le: 'x' }))
  const r = await regenererLien({ ...f.ctx, journal: () => { throw new Error('journal hors service') } }, { reference: REF })
  assert.ok(r.ok)
})
