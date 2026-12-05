// ============================================================
// Music Admin Web V0 — tests HORS LIGNE de D2 (logique des Server Actions)
// ============================================================
// Faux client, faux contexte ; données EXCLUSIVEMENT FICTIVES. Aucun réseau.
// Ces tests NE valident PAS le parcours de bout en bout (banc connecté requis).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creerActions, referenceRecherchee } from '../../src/lib/music/admin-v0/actions-serveur'
import { Verrous } from '../../src/lib/music/admin-v0/verrou'
import { ligneJournal } from '../../src/lib/music/admin-v0/journal'
import { actionsDisponibles, blocsQuestionnaire, texteQuestionnaire, libelleStatut, dateLisible } from '../../src/lib/music/admin-v0/affichage'
import { SECTIONS_BRIEF } from '../../src/lib/music/brief'
import type { Contexte } from '../../src/lib/music/admin-v0/operations'
import type { ClientRpc, EvenementJournal, QuestionnaireAdmin } from '../../src/lib/music/admin-v0/types'

const REF = 'CRM-99902'
type Appel = { nom: string; params: Record<string, unknown> }
function contexte(reponse: (a: Appel) => unknown, opts: { delai?: number } = {}) {
  const appels: Appel[] = []
  const journal: EvenementJournal[] = []
  const client: ClientRpc = {
    rpc: async (nom, params) => {
      const a = { nom, params }; appels.push(a)
      if (opts.delai) await new Promise((r) => setTimeout(r, opts.delai))
      return { data: reponse(a), error: null }
    },
  }
  const ctx: Contexte = { client, alea: () => Buffer.alloc(32, 5), journal: (e) => journal.push(e) }
  return { ctx, appels, journal }
}
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f }
const INIT = { ok: null, message: '' }

test('garde : contexte refusé (non admin ou arrêt d’urgence) → ACCES_REFUSE, AUCUN appel', async () => {
  let appele = 0
  const a = creerActions(async () => { appele++; return { ok: false, reauthentification: false } })
  for (const [nom, f] of [
    ['confirmerPaiement', form({ reference: REF, ref_wave: 'TX', confirmation: 'on' })],
    ['regenererLien', form({ reference: REF, confirmation: 'on' })],
    ['revoquerLien', form({ reference: REF, confirmation: 'on' })],
    ['annulerCommande', form({ reference: REF, confirmation: 'on' })],
    ['enregistrerResume', form({ reference: REF })],
    ['envoyerResume', form({ reference: REF, confirmation: 'on' })],
  ] as const) {
    const e = await (a as Record<string, (p: typeof INIT, f: FormData) => Promise<{ ok: boolean | null; message: string; lien?: string }>>)[nom](INIT, f)
    assert.equal(e.ok, false, nom); assert.match(e.message, /Accès refusé/, nom); assert.equal(e.lien, undefined)
  }
  assert.equal(appele, 6, 'la garde est évaluée à CHAQUE action')
})

test('paiement : confirmation + référence Wave exigées ; succès → lien unique dans l’état, pas dans le journal', async () => {
  const c = contexte(() => ({ reference: REF, statut: 'PAYÉE', expire_le: '2026-12-10T00:00:00Z' }))
  const a = creerActions(async () => ({ ok: true, ctx: c.ctx }))
  const sans = await a.confirmerPaiement(INIT, form({ reference: REF, ref_wave: 'TX-FICTIF' }))
  assert.equal(sans.ok, false); assert.equal(c.appels.length, 0)
  const ok = await a.confirmerPaiement(INIT, form({ reference: REF, ref_wave: 'TX-FICTIF', confirmation: 'on' }))
  assert.equal(ok.ok, true); assert.match(ok.lien ?? '', /^https:\/\/www\.coachredo\.app\/fr\/music\/questionnaire#t=[A-Za-z0-9_-]{43}$/)
  assert.equal(c.appels.length, 1)
  assert.equal(JSON.stringify(c.journal).includes(ok.lien!.split('#t=')[1]), false)
  assert.equal(JSON.stringify(c.journal).includes('TX-FICTIF'), false)
})

test('double soumission : deux validations simultanées → UN seul appel SQL, la seconde refusée', async () => {
  const c = contexte(() => ({ reference: REF, statut: 'PAYÉE', expire_le: 'x' }), { delai: 50 })
  const a = creerActions(async () => ({ ok: true, ctx: c.ctx }))
  const f = () => form({ reference: REF, ref_wave: 'TX', confirmation: 'on' })
  const [x, y] = await Promise.all([a.confirmerPaiement(INIT, f()), a.confirmerPaiement(INIT, f())])
  assert.equal(c.appels.length, 1)
  assert.deepEqual([x.ok, y.ok].sort(), [false, true])
  assert.match((x.ok ? y : x).message, /déjà en cours/)
  // Après la fin : nouvelle tentative possible (la base refusera alors le doublon : STATUT_INCOMPATIBLE).
  const c2 = contexte(() => ({ error: 'STATUT_INCOMPATIBLE', statut: 'PAYÉE' }))
  const a2 = creerActions(async () => ({ ok: true, ctx: c2.ctx }))
  const z = await a2.confirmerPaiement(INIT, f())
  assert.equal(z.ok, false); assert.match(z.message, /statut actuel : PAYÉE/)
})

test('double soumission : régénérer et révoquer partagent le même verrou (aucun lien croisé)', async () => {
  const c = contexte(() => ({ reference: REF, expire_le: 'x' }), { delai: 50 })
  const a = creerActions(async () => ({ ok: true, ctx: c.ctx }))
  const [x, y] = await Promise.all([
    a.regenererLien(INIT, form({ reference: REF, confirmation: 'on' })),
    a.revoquerLien(INIT, form({ reference: REF, confirmation: 'on' })),
  ])
  assert.equal(c.appels.length, 1); assert.equal([x.ok, y.ok].filter(Boolean).length, 1)
})

test('verrou : expiration de sécurité, libération après erreur, clés indépendantes', async () => {
  let t = 0
  const v = new Verrous(() => t, 1000)
  assert.equal(v.prendre('a'), true); assert.equal(v.prendre('a'), false); assert.equal(v.prendre('b'), true)
  t = 1001; assert.equal(v.prendre('a'), true, 'verrou expiré')
  const w = new Verrous()
  await assert.rejects(w.sous('k', async () => { throw new Error('échec fictif') }, () => 'occupé'))
  assert.equal(await w.sous('k', async () => 'libre', () => 'occupé'), 'libre', 'verrou libéré après une erreur')
})

test('régénérer : confirmation exigée ; succès → lien du questionnaire', async () => {
  const c = contexte(() => ({ reference: REF, expire_le: 'x' }))
  const a = creerActions(async () => ({ ok: true, ctx: c.ctx }))
  assert.equal((await a.regenererLien(INIT, form({ reference: REF }))).ok, false)
  assert.equal(c.appels.length, 0)
  const r = await a.regenererLien(INIT, form({ reference: REF, confirmation: 'on' }))
  assert.equal(r.ok, true); assert.match(r.lien ?? '', /questionnaire#t=/)
})

test('résumé : champs section_* seulement, erreurs par section sans appel, envoi → lien de résumé', async () => {
  const c = contexte((a) => (a.nom === 'music_admin_brief_enregistrer' ? { reference: REF, version: 2, envoye: false } : { reference: REF, version: 2, expire_le: 'x', reenvoi: false }))
  const a = creerActions(async () => ({ ok: true, ctx: c.ctx }))
  const vide = await a.enregistrerResume(INIT, form({ reference: REF, section_message: 'Seulement le message fictif' }))
  assert.equal(vide.ok, false); assert.ok((vide.erreurs ?? []).some((e) => /obligatoire/.test(e))); assert.equal(c.appels.length, 0)
  const champs: Record<string, string> = { reference: REF, intrus: 'ignoré', 'section_cle_inconnue': 'ignorée' }
  for (const s of SECTIONS_BRIEF) champs['section_' + s.cle] = s.requis ? 'Texte fictif ' + s.cle : ''
  const ok = await a.enregistrerResume(INIT, form(champs))
  assert.equal(ok.ok, true); assert.equal(ok.version, 2)
  assert.deepEqual(Object.keys(c.appels[0].params.p_contenu as object).sort(), SECTIONS_BRIEF.filter((s) => s.requis).map((s) => s.cle).sort())
  const env = await a.envoyerResume(INIT, form({ reference: REF, confirmation: 'on' }))
  assert.equal(env.ok, true); assert.match(env.lien ?? '', /\/fr\/music\/resume#t=/)
})

test('référence invalide dans le formulaire → refus sans appel ; recherche normalisée', async () => {
  const c = contexte(() => ({}))
  const a = creerActions(async () => ({ ok: true, ctx: c.ctx }))
  for (const ref of ['', 'CRM-1', '../CRM-00001', 'CRM-00001?x=1']) {
    assert.equal((await a.annulerCommande(INIT, form({ reference: ref, confirmation: 'on' }))).ok, false, ref)
  }
  assert.equal(c.appels.length, 0)
  assert.deepEqual(referenceRecherchee(form({ reference: ' crm-00042 ' })), { ok: true, reference: 'CRM-00042' })
  assert.equal(referenceRecherchee(form({ reference: 'CRM-00042/../x' })).ok, false)
})

test('journal : ligne sûre (champs inattendus remplacés), aucun contenu libre', () => {
  const l = JSON.parse(ligneJournal({ action: 'confirmer_paiement', reference: REF, resultat: 'ok' }, new Date('2026-11-26T00:00:00Z')))
  assert.deepEqual(Object.keys(l).sort(), ['action', 'horodatage', 'module', 'reference', 'resultat'])
  const m = JSON.parse(ligneJournal({ action: 'xx' as never, reference: 'Awa +221770000000', resultat: 'texte libre https://x.test/#t=abc' }))
  assert.equal(m.action, 'inconnue'); assert.equal(m.reference, 'CRM-?????'); assert.equal(m.resultat, 'AUTRE')
})

test('actions disponibles : alignées sur les conditions SQL V0 (commande commerciale, encaissement ouvert)', () => {
  const s = (statut: string, paye: boolean, q = false) => actionsDisponibles({ statut, paye_le: paye ? 'p' : null, questionnaire_envoye_le: q ? 'q' : null, nature: 'commerciale', encaissement_ouvert: true })
  assert.deepEqual(s('EN_ATTENTE_PAIEMENT', false), { confirmerPaiement: true, regenererLien: false, revoquerLien: false, annuler: true, questionnaire: false, resume: false })
  assert.deepEqual(s('PAYÉE', true), { confirmerPaiement: false, regenererLien: true, revoquerLien: true, annuler: true, questionnaire: false, resume: false })
  assert.deepEqual(s('QUESTIONNAIRE_REÇU', true, true), { confirmerPaiement: false, regenererLien: true, revoquerLien: true, annuler: false, questionnaire: true, resume: true })
  assert.deepEqual(s('BRIEF_VALIDÉ', true, true).annuler, false)
  assert.deepEqual(s('ANNULÉE', true, true), { confirmerPaiement: false, regenererLien: false, revoquerLien: false, annuler: false, questionnaire: false, resume: false })
  assert.equal(libelleStatut('PAYÉE'), 'Payée — questionnaire à remplir'); assert.equal(libelleStatut('<x>'), 'Statut inconnu')
  assert.equal(dateLisible(null), '—'); assert.equal(dateLisible('pas une date'), '—')
})

test('questionnaire : blocs et texte copiable, mêmes rubriques que le Terminal, sans exception sur données incomplètes', async () => {
  const q: QuestionnaireAdmin = { reference: REF, statut: 'QUESTIONNAIRE_REÇU', beneficiaire_prenom: 'Mariam (fictif)', relation: 'Ma mère', relation_autre: null, occasion: null,
    client_prenom: 'Awa (fictif)', envoye_le: '2026-11-26T10:00:00Z', consentement_le: null, consentement_version: null,
    responses: { etape1: { de_la_part: 'Moi uniquement' }, etape2: { souvenir_principal: 'Souvenir fictif.', souvenirs_supplementaires: [] }, etape4: { message: 'Message fictif.', emotions: ['Gratitude'] } } }
  const t = texteQuestionnaire(q)
  for (const titre of ['Pour qui', 'Souvenirs', 'Petits détails', 'Message central', 'La chanson']) assert.match(t, new RegExp('── ' + titre + ' ──'))
  assert.match(t, /Bénéficiaire : Mariam \(fictif\)/); assert.match(t, /De la part de : Awa \(fictif\) \(seul·e\)/); assert.match(t, /Émotions : Gratitude/)
  const admin = await import('../music-v0/admin.mjs')
  const terminal: string = admin.afficherQuestionnaire(q)
  for (const ligne of ['Souvenir fictif.', 'Message fictif.', 'Ma mère', 'Mariam (fictif)']) assert.ok(terminal.includes(ligne) && t.includes(ligne), ligne)
  assert.doesNotThrow(() => blocsQuestionnaire({ ...q, responses: { etape2: null, etape3: 'x' } as never }))
})
