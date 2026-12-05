// ============================================================
// Music Admin Web V0 — tests HORS LIGNE des modules purs (D1)
// ============================================================
// Données EXCLUSIVEMENT FICTIVES. Exécution : node scripts/music-admin-v0/executer-tests.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import {
  RE_REFERENCE, normaliserReference, verifierRefWave, verifierMotif, confirmationCochee, longueur, MAX_REF_WAVE, MAX_MOTIF,
} from '../../src/lib/music/admin-v0/validation'
import { genererJeton, empreinteJeton, baseLiens, lienQuestionnaire, lienResume, OCTETS_JETON } from '../../src/lib/music/admin-v0/lien'
import { messageErreur, codeSur, CODES_CONNUS, statutAffichable } from '../../src/lib/music/admin-v0/erreurs'
import { moduleActif } from '../../src/lib/music/admin-v0/activation'
import {
  prerempli, analyserFormulaire, normaliserSection, sectionDuChamp, etatResume, resumeFinal, texteResume,
} from '../../src/lib/music/admin-v0/brief'
import { SECTIONS_BRIEF, RECIT_BRIEF } from '../../src/lib/music/brief'
import { jetonBienForme } from '../../src/lib/music/jeton'
import type { BriefCourant, QuestionnaireAdmin, Suivi } from '../../src/lib/music/admin-v0/types'

const require = createRequire(import.meta.url)

// ── Validation ──
test('référence : format CRM-12345 uniquement, normalisation espaces/minuscules', () => {
  assert.equal(normaliserReference(' crm-00042 '), 'CRM-00042')
  for (const v of ['CRM-0042', 'CRM-000420', 'CRM00042', 'CRM-HIST-00001', '', null, 42, 'CRM-00042;drop', 'CRM-0004２']) {
    assert.equal(normaliserReference(v), null, String(v))
  }
  assert.ok(RE_REFERENCE.test('CRM-99999'))
})

test('référence Wave : obligatoire, sans contrôle, 120 caractères au plus (contrainte 020)', () => {
  assert.deepEqual(verifierRefWave('  TX-ABC-123  '), { ok: true, valeur: 'TX-ABC-123' })
  assert.deepEqual(verifierRefWave(''), { ok: false, code: 'REF_WAVE_REQUISE' })
  assert.deepEqual(verifierRefWave(undefined), { ok: false, code: 'REF_WAVE_REQUISE' })
  assert.deepEqual(verifierRefWave('A\nB'), { ok: false, code: 'REF_WAVE_INVALIDE' })
  assert.equal(verifierRefWave('x'.repeat(MAX_REF_WAVE)).ok, true)
  assert.deepEqual(verifierRefWave('x'.repeat(MAX_REF_WAVE + 1)), { ok: false, code: 'REF_WAVE_TROP_LONGUE' })
  assert.equal(verifierRefWave('é'.repeat(120)).ok, true, 'compte en caractères, pas en octets')
})

test('motif d’annulation : facultatif, 500 caractères au plus', () => {
  assert.deepEqual(verifierMotif(undefined), { ok: true, valeur: null })
  assert.deepEqual(verifierMotif('   '), { ok: true, valeur: null })
  assert.deepEqual(verifierMotif('Doublon\r\nfictif'), { ok: true, valeur: 'Doublon\nfictif' })
  assert.deepEqual(verifierMotif('x'.repeat(MAX_MOTIF + 1)), { ok: false, code: 'MOTIF_TROP_LONG' })
  assert.deepEqual(verifierMotif('a\u0000b'), { ok: false, code: 'MOTIF_INVALIDE' })
})

test('case de confirmation : seulement « on », « true » ou true', () => {
  for (const v of ['on', 'true', true]) assert.equal(confirmationCochee(v), true)
  for (const v of [undefined, null, '', 'off', false, 'yes', 1]) assert.equal(confirmationCochee(v), false)
  assert.equal(longueur('😀a'), 2)
})

// ── Jetons et liens ──
test('jeton : 32 octets aléatoires, base64url 43 caractères, empreinte SHA-256 identique à admin.mjs', async () => {
  const j = genererJeton()
  assert.equal(j.length, 43)
  assert.ok(jetonBienForme(j))
  assert.notEqual(genererJeton(), j)
  const admin = await import('../music-v0/admin.mjs')
  assert.equal(empreinteJeton(j), admin.empreinte(j))
  const fixe = Buffer.alloc(OCTETS_JETON, 7)
  assert.equal(genererJeton(() => fixe), admin.genererJeton(() => fixe))
  assert.throws(() => genererJeton(() => Buffer.alloc(8)), /ALEA_INSUFFISANT/)
})

test('liens : mêmes formats qu’admin.mjs, jeton dans le fragment, base contrôlée', async () => {
  const admin = await import('../music-v0/admin.mjs')
  const j = genererJeton()
  assert.equal(lienQuestionnaire(undefined, j), admin.construireLien(admin.BASE_PAR_DEFAUT, j))
  assert.equal(lienResume(undefined, j), admin.construireLienResume(admin.BASE_PAR_DEFAUT, j))
  assert.equal(lienQuestionnaire('http://127.0.0.1:3006/', j), 'http://127.0.0.1:3006/fr/music/questionnaire#t=' + j)
  assert.equal(baseLiens('https://www.coachredo.app/'), 'https://www.coachredo.app')
  for (const b of ['http://www.coachredo.app', 'https://x.test/chemin', 'https://x.test/?a=1', 'javascript:alert(1)', 'https://u:p@x.test', '', 'pas une url']) {
    assert.throws(() => baseLiens(b), /BASE_LIEN_INVALIDE/, b)
  }
})

// ── Erreurs ──
test('erreurs : codes connus traduits, tout le reste générique, jamais de texte brut', () => {
  assert.match(messageErreur('STATUT_INCOMPATIBLE', 'PAYÉE'), /statut actuel : PAYÉE/)
  assert.doesNotMatch(messageErreur('STATUT_INCOMPATIBLE', '<script>'), /script/)
  assert.equal(statutAffichable('INCONNU'), undefined)
  const brut = 'duplicate key value violates unique constraint "music_orders_pkey" — client Awa +221770000000'
  assert.equal(codeSur(brut), 'ERREUR_TECHNIQUE')
  assert.doesNotMatch(messageErreur(brut), /duplicate|Awa|221/)
  for (const c of CODES_CONNUS) assert.ok(messageErreur(c).length > 5)
  for (const c of ['COMMANDE_INTROUVABLE', 'QUESTIONNAIRE_INTROUVABLE', 'STATUT_INCOMPATIBLE', 'EMPREINTE_INVALIDE', 'EMPREINTE_DEJA_UTILISEE',
    'BRIEF_INTROUVABLE', 'BRIEF_DEJA_VALIDE', 'CORRECTION_EN_ATTENTE', 'CONTENU_INVALIDE']) assert.ok(CODES_CONNUS.includes(c), c)
})

test('arrêt d’urgence : actif uniquement si MUSIC_ADMIN_WEB_ENABLED === "true"', () => {
  assert.equal(moduleActif({ MUSIC_ADMIN_WEB_ENABLED: 'true' }), true)
  for (const v of [undefined, '', 'TRUE', '1', 'yes', 'true ', 'false']) assert.equal(moduleActif({ MUSIC_ADMIN_WEB_ENABLED: v }), false, String(v))
  assert.equal(moduleActif({}), false)
})

// ── Résumé : préremplissage, parité avec le Terminal V0, analyse ──
const Q_FICTIF: QuestionnaireAdmin = {
  reference: 'CRM-99901', statut: 'QUESTIONNAIRE_REÇU', beneficiaire_prenom: 'Mariam (fictif)', relation: 'Autre', relation_autre: 'Marraine (fictif)',
  occasion: 'Anniversaire', client_prenom: 'Awa (fictif)', envoye_le: '2026-11-26T10:00:00Z', consentement_le: '2026-11-26T10:00:00Z', consentement_version: 'v-fictive',
  responses: {
    etape1: { de_la_part: 'Moi uniquement', de_la_part_qui: '' },
    etape2: { souvenir_principal: 'Souvenir FICTIF principal.', souvenirs_supplementaires: ['Souvenir fictif 2.', ''] },
    etape3: { expression: 'Expression fictive', surnom: '', habitude: 'Geste fictif', lieu: '', chose_aimee: '', tradition: '', autre: '' },
    etape4: { message: 'Message central fictif.', emotions: ['Gratitude', 'Autre'], emotion_principale: 'Autre', emotion_autre: 'Fierté fictive' },
    etape5: { ambiance: 'Douce', style: 'Autre', style_autre: 'Afro-jazz fictif', voix: 'Féminine' },
    etape6: { a_inspiration: 'Oui', titre_artiste: 'Titre fictif', lien: '', aspects: ['La voix', 'Autre'], aspect_autre: 'Le tempo fictif' },
  },
}

test('préremplissage : identique au modèle de brief-modele (admin.mjs), sections et récit', async () => {
  const admin = await import('../music-v0/admin.mjs')
  const p = prerempli(Q_FICTIF)
  const viaTerminal = admin.parserBrief(admin.modeleBrief(Q_FICTIF))
  assert.ok(viaTerminal.contenu, 'le modèle du Terminal doit être analysable')
  const viaWeb = analyserFormulaire(p)
  assert.ok(viaWeb.ok)
  assert.deepEqual(viaWeb.contenu, viaTerminal.contenu, 'parité Web ↔ Terminal V0')
  assert.equal(p.relation, 'Marraine (fictif)')
  assert.equal(p.de_la_part, 'Awa (fictif) (seul·e)')
  assert.equal(p.emotions, 'Fierté fictive (principale), Gratitude')
  assert.match(p.direction_musicale, /Style : Afro-jazz fictif/)
  assert.match(p.direction_musicale, /aime : La voix, Le tempo fictif/)
  assert.equal(p[RECIT_BRIEF.cle], '')
})

test('préremplissage : questionnaire minimal ou mal formé, aucune exception', () => {
  const p = prerempli({ ...Q_FICTIF, relation: null, relation_autre: null, occasion: null, beneficiaire_prenom: null, responses: { etape2: 'x', etape4: null } as never })
  assert.equal(p.destinataire, '')
  assert.equal(p.relation, '—')
  assert.equal(p.emotions, '—')
  assert.equal(p.histoire, '')
})

test('analyse du formulaire : obligatoires, longueurs, facultatives omises, récit, clés inconnues ignorées', () => {
  const base = Object.fromEntries(SECTIONS_BRIEF.map((s) => [s.cle, s.requis ? 'Texte fictif ' + s.cle : '']))
  const ok = analyserFormulaire({ ...base, inconnue: 'ignorée', [RECIT_BRIEF.cle]: '  Récit fictif.  ' })
  assert.ok(ok.ok)
  assert.equal(ok.contenu.inconnue, undefined)
  assert.equal(ok.contenu.occasion, undefined, 'facultative vide omise')
  assert.equal(ok.contenu[RECIT_BRIEF.cle], 'Récit fictif.')
  const vide = analyserFormulaire({ ...base, histoire: '   \n  ' })
  assert.equal(vide.ok, false)
  assert.deepEqual(!vide.ok && vide.erreurs.map((e) => e.cle + ':' + e.code), ['histoire:requis'])
  const histoire = SECTIONS_BRIEF.find((s) => s.cle === 'histoire')!
  assert.ok(analyserFormulaire({ ...base, histoire: 'x'.repeat(histoire.max) }).ok)
  const long = analyserFormulaire({ ...base, histoire: 'x'.repeat(histoire.max + 1) })
  assert.deepEqual(!long.ok && long.erreurs.map((e) => e.code), ['longueur'])
  const recitLong = analyserFormulaire({ ...base, [RECIT_BRIEF.cle]: 'x'.repeat(RECIT_BRIEF.max + 1) })
  assert.equal(recitLong.ok, false)
  const type = analyserFormulaire({ ...base, message: ['tableau'] })
  assert.deepEqual(!type.ok && type.erreurs.map((e) => e.cle + ':' + e.code), ['message:type'])
  assert.equal(normaliserSection('a  \r\n\r\n\r\n\r\nb  '), 'a\n\nb')
})

test('analyse : mêmes règles que parserBrief (cas limites)', async () => {
  const admin = await import('../music-v0/admin.mjs')
  const champs: Record<string, string> = Object.fromEntries(SECTIONS_BRIEF.map((s) => [s.cle, s.requis ? 'Ligne 1   \n\n\n\nLigne 2' : '']))
  const texte = SECTIONS_BRIEF.map((s) => '## ' + s.titre + '\n' + champs[s.cle]).join('\n')
  const web = analyserFormulaire(champs)
  assert.ok(web.ok)
  assert.deepEqual(web.contenu, admin.parserBrief(texte).contenu)
})

test('sections JSON : même source que la page et la migration 022 (10 sections, 7 obligatoires)', () => {
  const sections = require('../../src/lib/music/brief-sections.json')
  assert.deepEqual(SECTIONS_BRIEF, sections)
  assert.equal(SECTIONS_BRIEF.length, 10)
  assert.equal(SECTIONS_BRIEF.filter((s) => s.requis).length, 7)
})

test('code de champ renvoyé par la base → section lisible', () => {
  assert.deepEqual(sectionDuChamp('histoire:requis'), { titre: 'Votre histoire et les souvenirs essentiels', code: 'requis' })
  assert.deepEqual(sectionDuChamp('structure'), { titre: 'structure du résumé', code: 'structure' })
  assert.equal(sectionDuChamp(undefined), null)
})

// ── État, validation client, résumé final ──
const BRIEF: BriefCourant = { version: 2, contenu: { destinataire: 'Mariam (fictif)' }, cree_le: null, maj_le: null, envoye_le: null, correction: null, correction_le: null, valide_le: null, version_validee: null, consentement_version: null }
const suivi = (b: Partial<BriefCourant> | null): Pick<Suivi, 'brief'> => ({ brief: b === null ? null : { ...BRIEF, ...b } })

test('état du résumé : aucun, brouillon, envoyé, correction demandée, validé', () => {
  assert.equal(etatResume(suivi(null)), 'aucun')
  assert.equal(etatResume(suivi({})), 'brouillon')
  assert.equal(etatResume(suivi({ envoye_le: 'd' })), 'envoye')
  assert.equal(etatResume(suivi({ envoye_le: 'd', correction_le: 'd', correction: 'fictive' })), 'correction_demandee')
  assert.equal(etatResume(suivi({ envoye_le: 'd', valide_le: 'd', version_validee: 2 })), 'valide')
})

test('résumé final : seulement si validé ET version validée = version courante', () => {
  assert.equal(resumeFinal(suivi({ envoye_le: 'd' })), null)
  assert.equal(resumeFinal(suivi({ valide_le: 'd', version_validee: 1 })), null, 'incohérence : jamais un autre contenu')
  const f = resumeFinal(suivi({ valide_le: '2026-11-26', version_validee: 2 }))
  assert.deepEqual(f, { version: 2, contenu: { destinataire: 'Mariam (fictif)' }, valide_le: '2026-11-26' })
  assert.equal(texteResume({ destinataire: 'Mariam (fictif)', recit: 'Récit fictif.' }), '## Pour qui\nMariam (fictif)\n\n## Récit client\nRécit fictif.\n')
})
