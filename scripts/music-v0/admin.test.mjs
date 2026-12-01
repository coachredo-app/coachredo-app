// Tests hors ligne de la commande d'administration Music V0 (aucun réseau,
// aucune base). Exécution : node scripts/music-v0/admin.test.mjs
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { genererJeton, empreinte, construireLien, executer, OCTETS_JETON, afficherQuestionnaire, modeleBrief, parserBrief, cheminHorsDepot, afficherSuivi, dateLisible, SECTIONS_BRIEF, RECIT_BRIEF, afficherBrief, RACINE_DEPOT } from './admin.mjs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

let reussis = 0, echecs = 0
const ok = (nom, cond, detail = '') => { if (cond) { reussis++; console.log('PASS ', nom) } else { echecs++; console.log('ÉCHEC', nom, detail) } }

/* ── Génération : crypto.randomBytes, au moins 32 octets ── */
const appels = []
const espion = (n) => { appels.push(n); return randomBytes(n) }
const j = genererJeton(espion)
ok('genererJeton appelle la source d’aléa (randomBytes par défaut) avec 32 octets', appels.length === 1 && appels[0] === 32 && OCTETS_JETON >= 32, JSON.stringify(appels))
ok('jeton = 32 octets encodés base64url (43 caractères, sans remplissage)', /^[A-Za-z0-9_-]{43}$/.test(j) && Buffer.from(j, 'base64url').length === 32)
const src = readFileSync(new URL('./admin.mjs', import.meta.url), 'utf8')
ok('source par défaut = crypto.randomBytes (aucun UUID, aucun Math.random)', /import \{ randomBytes, createHash \} from 'node:crypto'/.test(src) && /genererJeton\(source = randomBytes\)/.test(src) && !/randomUUID|gen_random_uuid|Math\.random/.test(src))
ok('aléa insuffisant refusé', (() => { try { genererJeton(() => Buffer.alloc(31)); return false } catch (e) { return e.message === 'ALEA_INSUFFISANT' } })())
const lot = new Set(Array.from({ length: 1000 }, () => genererJeton()))
ok('1000 jetons générés : tous distincts', lot.size === 1000)

/* ── Empreinte et lien ── */
ok('empreinte = SHA-256 hexadécimale (vecteur connu, identique à sha256() SQL et jeton.ts)', empreinte('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
ok('lien : /fr/music/questionnaire#t=<jeton>', construireLien('https://www.coachredo.app/', 'ABC') === 'https://www.coachredo.app/fr/music/questionnaire#t=ABC')

/* ── Commandes : seule l’empreinte part vers la base ── */
const faux = (reponse) => {
  const envois = []
  return { envois, rpc: async (nom, params) => { envois.push({ nom, params }); return reponse(nom, params) } }
}
const sortie = []
const afficher = (t) => sortie.push(t)
// C1 (MUSIC-LAUNCH-03) : confirmer relit le statut (music_admin_brief_suivi) puis demande une vérification humaine.
// Faux serveur par fonction ; `demander` injecté (aucun terminal interactif dans les tests).
const serveur = (statut, confirmation, nature) => faux((nom) => nom === 'music_admin_brief_suivi'
  ? { data: { reference: 'CRM-00005', statut, paye_le: null, brief: null, versions: [], ...(nature ? { nature } : {}) }, error: null }
  : nom === 'music_marquer_recette' ? { data: { reference: 'CRM-00005', nature: 'recette' }, error: null } : confirmation)
const CONF_OK = { data: { reference: 'CRM-00005', statut: 'PAYÉE', expire_le: '2026-12-19T10:00:00Z' }, error: null }
const questions = []
const repondre = (r) => async (q) => { questions.push(q); return r }
{
  const f = serveur('EN_ATTENTE_PAIEMENT', CONF_OK)
  const code = await executer(['confirmer', 'CRM-00005', 'WAVE-TX', '123'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  const lien = sortie.find((t) => t.includes('#t='))
  const jeton = lien && lien.split('#t=')[1]
  const conf = f.envois.filter((e) => e.nom === 'music_confirmer_paiement')
  const envoye = JSON.stringify(f.envois)
  ok('confirmer : relit le statut puis appelle music_confirmer_paiement(référence, réf. Wave, empreinte)', code === 0 && f.envois.length === 2 && f.envois[0].nom === 'music_admin_brief_suivi' && conf.length === 1 && conf[0].params.p_reference === 'CRM-00005' && conf[0].params.p_ref_wave === 'WAVE-TX 123', envoye)
  ok('confirmer : l’empreinte envoyée = SHA-256 du jeton affiché ; le jeton en clair n’est jamais envoyé', !!jeton && conf[0].params.p_empreinte === createHash('sha256').update(jeton, 'utf8').digest('hex') && !envoye.includes(jeton))
  ok('confirmer : lien complet affiché une seule fois', sortie.filter((t) => t.includes('#t=')).length === 1 && lien === 'https://www.coachredo.app/fr/music/questionnaire#t=' + jeton && /^[A-Za-z0-9_-]{43}$/.test(jeton))
  ok('C1 confirmer réel : question humaine posée une fois (Wave, 29 900 FCFA, référence, registre) ; rappel du registre affiché', questions.length === 1 && /APPLICATION WAVE/.test(questions[0]) && questions[0].includes('29 900 FCFA') && questions[0].includes('WAVE-TX 123') && /registre/.test(questions[0]) && sortie.some((t) => t.includes('Paiement confirmé') && t.includes('WAVETX123')))
}
{
  sortie.length = 0
  const f = serveur('EN_ATTENTE_PAIEMENT', { data: { error: 'STATUT_INCOMPATIBLE', statut: 'PAYÉE' }, error: null })
  const code = await executer(['confirmer', 'CRM-00005', 'T_ABCD1234'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  ok('confirmer refusé par la base (double confirmation concurrente) : code 1, aucun lien affiché', code === 1 && !sortie.some((t) => t.includes('#t=')) && sortie.some((t) => t.includes('STATUT_INCOMPATIBLE')))
}
// ── C1 : cas négatifs (aucune confirmation envoyée) ──
const c1 = async (nom, args, { statut = 'EN_ATTENTE_PAIEMENT', reponse = 'CONFIRMER', codeAttendu, suiviAttendu, motif }) => {
  sortie.length = 0; questions.length = 0
  const f = serveur(statut, CONF_OK)
  const code = await executer(args, { rpc: f.rpc, afficher, demander: repondre(reponse) })
  const conf = f.envois.filter((e) => e.nom === 'music_confirmer_paiement').length
  const suivi = f.envois.filter((e) => e.nom === 'music_admin_brief_suivi').length
  ok('C1 ' + nom, code === codeAttendu && conf === 0 && suivi === suiviAttendu && !sortie.some((t) => t.includes('#t=')) && (!motif || sortie.some((t) => motif.test(t))), JSON.stringify({ code, conf, suivi, sortie }))
}
await c1('sans référence Wave : refus, aucun appel réseau', ['confirmer', 'CRM-00005'], { codeAttendu: 2, suiviAttendu: 0, motif: /obligatoire/ })
await c1('référence vide (espaces) : refus, aucun appel réseau', ['confirmer', 'CRM-00005', '   '], { codeAttendu: 2, suiviAttendu: 0, motif: /obligatoire/ })
await c1('référence trop courte (3 caractères) : refus', ['confirmer', 'CRM-00005', 'T_1'], { codeAttendu: 2, suiviAttendu: 0, motif: /4 à 120/ })
await c1('référence de plus de 120 caractères : refus', ['confirmer', 'CRM-00005', 'T'.repeat(121)], { codeAttendu: 2, suiviAttendu: 0, motif: /4 à 120/ })
await c1('référence avec caractère de contrôle : refus', ['confirmer', 'CRM-00005', 'T_AB\u0007CD'], { codeAttendu: 2, suiviAttendu: 0, motif: /contrôle/ })
await c1('paiement réel avec une référence E2E-SIMULATION- : refus', ['confirmer', 'CRM-00005', 'E2E-SIMULATION-RECETTE'], { codeAttendu: 2, suiviAttendu: 0, motif: /--simulation/ })
await c1('paiement réel avec une référence contenant SIMULATION : refus', ['confirmer', 'CRM-00005', 'T_simulation_01'], { codeAttendu: 2, suiviAttendu: 0, motif: /--simulation/ })
await c1('--simulation avec une référence réelle : refus', ['confirmer', 'CRM-00005', '--simulation', 'T_ABCD1234'], { codeAttendu: 2, suiviAttendu: 0, motif: /E2E-SIMULATION-/ })
await c1('--simulation avec le seul préfixe : refus', ['confirmer', 'CRM-00005', '--simulation', 'E2E-SIMULATION-'], { codeAttendu: 2, suiviAttendu: 0, motif: /E2E-SIMULATION-/ })
await c1('commande déjà PAYÉE (confirmation répétée) : refus avant toute question', ['confirmer', 'CRM-00005', 'T_ABCD1234'], { statut: 'PAYÉE', codeAttendu: 1, suiviAttendu: 1, motif: /PAYÉE/ })
await c1('commande ANNULÉE : refus', ['confirmer', 'CRM-00005', 'T_ABCD1234'], { statut: 'ANNULÉE', codeAttendu: 1, suiviAttendu: 1, motif: /ANNULÉE/ })
await c1('commande BRIEF_VALIDÉ : refus', ['confirmer', 'CRM-00005', 'T_ABCD1234'], { statut: 'BRIEF_VALIDÉ', codeAttendu: 1, suiviAttendu: 1 })
await c1('vérification humaine refusée (réponse « non ») : aucune confirmation', ['confirmer', 'CRM-00005', 'T_ABCD1234'], { reponse: 'non', codeAttendu: 1, suiviAttendu: 1, motif: /non confirmée/ })
await c1('réponse en minuscules « confirmer » : refus (saisie exacte exigée)', ['confirmer', 'CRM-00005', 'T_ABCD1234'], { reponse: 'confirmer', codeAttendu: 1, suiviAttendu: 1 })
await c1('aucun terminal interactif (réponse nulle) : refus', ['confirmer', 'CRM-00005', 'T_ABCD1234'], { reponse: null, codeAttendu: 1, suiviAttendu: 1 })
await c1('paiement réel validé par « SIMULATION » : refus', ['confirmer', 'CRM-00005', 'T_ABCD1234'], { reponse: 'SIMULATION', codeAttendu: 1, suiviAttendu: 1 })
await c1('simulation validée par « CONFIRMER » : refus', ['confirmer', 'CRM-00005', '--simulation', 'E2E-SIMULATION-RECETTE'], { reponse: 'CONFIRMER', codeAttendu: 1, suiviAttendu: 1 })
{
  sortie.length = 0
  const f = faux(() => ({ data: { error: 'COMMANDE_INTROUVABLE' }, error: null }))
  const code = await executer(['confirmer', 'CRM-09999', 'T_ABCD1234'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  ok('C1 commande introuvable à la relecture : refus, aucune confirmation', code === 1 && f.envois.length === 1 && f.envois[0].nom === 'music_admin_brief_suivi')
}
{
  sortie.length = 0
  const f = faux(() => ({ data: null, error: { code: 'PGRST', message: 'détail interne' } }))
  const code = await executer(['confirmer', 'CRM-00005', 'T_ABCD1234'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  ok('C1 erreur technique à la relecture du statut : refus, aucune confirmation, aucun détail interne', code === 1 && f.envois.length === 1 && !sortie.some((t) => t.includes('détail interne')))
}
{
  sortie.length = 0; questions.length = 0
  const f = serveur('EN_ATTENTE_PAIEMENT', CONF_OK, 'recette')
  const code = await executer(['confirmer', 'CRM-00005', '--simulation', 'E2E-SIMULATION-RECETTE-20261127'], { rpc: f.rpc, afficher, demander: repondre('SIMULATION') })
  const conf = f.envois.filter((e) => e.nom === 'music_confirmer_paiement')
  ok('C1 simulation : référence E2E-SIMULATION- transmise telle quelle, question « SIMULATION », sortie sans « Paiement confirmé »', code === 0 && conf.length === 1 && conf[0].params.p_ref_wave === 'E2E-SIMULATION-RECETTE-20261127' && /Aucun paiement réel/.test(questions[0]) && sortie.some((t) => t.includes('Confirmation SIMULÉE')) && !sortie.some((t) => t.includes('Paiement confirmé')))
}
{
  sortie.length = 0
  const f = serveur('EN_ATTENTE_PAIEMENT', CONF_OK)
  const code = await executer(['confirmer', 'CRM-00005', '  T_ABCD1234  '], { rpc: f.rpc, afficher, demander: repondre(' CONFIRMER ') })
  const conf = f.envois.filter((e) => e.nom === 'music_confirmer_paiement')
  ok('C1 référence réelle : espaces de bord retirés, valeur transmise sans autre transformation ; réponse tolérée aux espaces de bord', code === 0 && conf.length === 1 && conf[0].params.p_ref_wave === 'T_ABCD1234')
}
// ── C2 : nature recette / commerciale, commande « recette », p_simulation ──
{
  sortie.length = 0
  const f = serveur('EN_ATTENTE_PAIEMENT', CONF_OK, 'recette')
  await executer(['confirmer', 'CRM-00005', '--simulation', 'E2E-SIMULATION-R1'], { rpc: f.rpc, afficher, demander: repondre('SIMULATION') })
  const conf = f.envois.find((e) => e.nom === 'music_confirmer_paiement')
  ok('C2 simulation sur commande de recette : p_simulation = true transmis', !!conf && conf.params.p_simulation === true)
}
{
  sortie.length = 0
  const f = serveur('EN_ATTENTE_PAIEMENT', CONF_OK, 'commerciale')
  await executer(['confirmer', 'CRM-00005', 'T_ABCD1234'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  const conf = f.envois.find((e) => e.nom === 'music_confirmer_paiement')
  ok('C2 paiement réel sur commande commerciale : 3 paramètres seulement (aucun p_simulation)', !!conf && !('p_simulation' in conf.params) && Object.keys(conf.params).length === 3)
}
await c1('C2 simulation sur commande commerciale (ou base non migrée) : refus avant toute question', ['confirmer', 'CRM-00005', '--simulation', 'E2E-SIMULATION-R1'], { codeAttendu: 1, suiviAttendu: 1, motif: /pas une commande de recette/ })
{
  sortie.length = 0; questions.length = 0
  const f = serveur('EN_ATTENTE_PAIEMENT', CONF_OK, 'recette')
  const code = await executer(['confirmer', 'CRM-00005', 'T_ABCD1234'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  ok('C2 paiement réel sur commande de RECETTE : refus, aucune question, aucune confirmation', code === 1 && questions.length === 0 && !f.envois.some((e) => e.nom === 'music_confirmer_paiement') && sortie.some((t) => /RECETTE/.test(t)))
}
for (const [nom, reponse, nature, statut, attendu, marque] of [
  ['recette : commande commerciale en attente, « RECETTE » tapé → marquée', 'RECETTE', 'commerciale', 'EN_ATTENTE_PAIEMENT', 0, 1],
  ['recette : réponse différente → aucune modification', 'oui', 'commerciale', 'EN_ATTENTE_PAIEMENT', 1, 0],
  ['recette : commande déjà payée → refus', 'RECETTE', 'commerciale', 'PAYÉE', 1, 0],
  ['recette : déjà recette → refus', 'RECETTE', 'recette', 'EN_ATTENTE_PAIEMENT', 1, 0],
  ['recette : base non migrée (nature inconnue) → refus', 'RECETTE', undefined, 'EN_ATTENTE_PAIEMENT', 1, 0],
]) {
  sortie.length = 0
  const f = serveur(statut, CONF_OK, nature)
  const code = await executer(['recette', 'CRM-00005', 'Recette', 'fictive'], { rpc: f.rpc, afficher, demander: repondre(reponse) })
  const m = f.envois.filter((e) => e.nom === 'music_marquer_recette')
  ok('C2 ' + nom, code === attendu && m.length === marque && (!marque || m[0].params.p_motif === 'Recette fictive'))
}
{
  sortie.length = 0
  const f = serveur('EN_ATTENTE_PAIEMENT', CONF_OK, 'commerciale')
  const code = await executer(['recette', 'CRM-00005'], { rpc: f.rpc, afficher, demander: repondre('RECETTE') })
  ok('C2 recette sans motif : refus, aucun appel', code === 2 && f.envois.length === 0)
}
{
  const t = afficherSuivi({ reference: 'CRM-00009', statut: 'PAYÉE', paye_le: null, nature: 'recette', paiement_nature: 'simule', ref_wave_cle: 'E2ESIMULATIONR1', cgv_version: 'cgv-music-v0-2026-10', cgv_acceptee_le: '2026-11-27T10:00:00Z', brief: null, versions: [] })
  ok('C2 suivi : bandeau RECETTE, paiement SIMULÉ, CGV affichées', /COMMANDE DE RECETTE/.test(t) && /SIMULÉ/.test(t) && t.includes('cgv-music-v0-2026-10'))
  const t0 = afficherSuivi({ reference: 'CRM-00005', statut: 'PAYÉE', paye_le: null, brief: null, versions: [] })
  ok('C2 suivi avant migration : affichage inchangé (aucune ligne nature/CGV)', !/Nature|CGV/.test(t0))
}
// ── LAUNCH-07 : barrière d'encaissement, règle centrale vente_reelle ──
{
  sortie.length = 0; questions.length = 0
  const f = faux((nom) => nom === 'music_admin_brief_suivi'
    ? { data: { reference: 'CRM-00005', statut: 'EN_ATTENTE_PAIEMENT', nature: 'commerciale', encaissement_ouvert: false, brief: null, versions: [] }, error: null } : CONF_OK)
  const code = await executer(['confirmer', 'CRM-00005', 'T_ABCD1234'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  ok('L07 paiement réel, encaissement FERMÉ : refus avant toute question, aucune confirmation', code === 1 && questions.length === 0 && !f.envois.some((e) => e.nom === 'music_confirmer_paiement') && sortie.some((t) => /FERMÉ/.test(t)))
}
{
  sortie.length = 0
  const f = faux((nom) => nom === 'music_admin_brief_suivi'
    ? { data: { reference: 'CRM-00005', statut: 'EN_ATTENTE_PAIEMENT', nature: 'recette', encaissement_ouvert: false, brief: null, versions: [] }, error: null } : CONF_OK)
  const code = await executer(['confirmer', 'CRM-00005', '--simulation', 'E2E-SIMULATION-L07'], { rpc: f.rpc, afficher, demander: repondre('SIMULATION') })
  ok('L07 simulation sur recette, encaissement FERMÉ : acceptée (la barrière ne vise que le réel)', code === 0 && f.envois.some((e) => e.nom === 'music_confirmer_paiement' && e.params.p_simulation === true))
}
{
  sortie.length = 0
  const f = faux((nom) => nom === 'music_admin_brief_suivi'
    ? { data: { reference: 'CRM-00005', statut: 'EN_ATTENTE_PAIEMENT', nature: 'commerciale', encaissement_ouvert: true, brief: null, versions: [] }, error: null }
    : { data: { error: 'ENCAISSEMENT_FERME' }, error: null })
  const code = await executer(['confirmer', 'CRM-00005', 'T_ABCD1234'], { rpc: f.rpc, afficher, demander: repondre('CONFIRMER') })
  ok('L07 la base refuse (ENCAISSEMENT_FERME) malgré un suivi « ouvert » : code 1, aucun lien', code === 1 && !sortie.some((t) => t.includes('#t=')) && sortie.some((t) => t.includes('ENCAISSEMENT_FERME')))
}
for (const [nom, vr, motif] of [
  ['annulation d\'une vente réelle : remboursement à traiter', true, /remboursement à traiter/],
  ['annulation d\'une recette ou d\'une commande non encaissée : aucun remboursement', false, /Aucun remboursement/],
]) {
  sortie.length = 0
  const f = faux((n) => n === 'music_admin_brief_suivi' ? { data: { reference: 'CRM-00005', statut: 'ANNULÉE', nature: vr ? 'commerciale' : 'recette', vente_reelle: vr, brief: null, versions: [] }, error: null } : { data: { reference: 'CRM-00005' }, error: null })
  const code = await executer(['annuler', 'CRM-00005', 'motif'], { rpc: f.rpc, afficher })
  ok('L07 ' + nom, code === 0 && sortie.some((t) => motif.test(t)))
}
{
  sortie.length = 0
  const f = faux((n) => n === 'music_admin_brief_suivi' ? { data: { reference: 'CRM-00005', statut: 'ANNULÉE', brief: null, versions: [] }, error: null } : { data: { reference: 'CRM-00005' }, error: null })
  const code = await executer(['annuler', 'CRM-00005', 'motif'], { rpc: f.rpc, afficher })
  ok('L07 annulation avant migration (vente_reelle inconnue) : aucun message de remboursement inventé', code === 0 && !sortie.some((t) => /remboursement/i.test(t)))
}
{
  const t = afficherSuivi({ reference: 'CRM-00009', statut: 'PAYÉE', paye_le: null, nature: 'recette', paiement_nature: 'simule', vente_reelle: false, encaissement_ouvert: false, brief: null, versions: [] })
  ok('L07 suivi : « Vente réelle : NON » et « Encaissement réel : FERMÉ »', /Vente réelle\s+: NON/.test(t) && /Encaissement réel\s+: FERMÉ/.test(t))
}
{
  const { cleRegistre, verifierRefWave } = await import('./admin.mjs')
  ok('C1 clé de registre : majuscules, sans espaces ni séparateurs', cleRegistre('t_ab-cd.12 34') === 'TABCD1234' && cleRegistre('FAH.4827.1734') === 'FAH48271734')
  ok('C1 formes officielles Wave acceptées (T_…, T…, FAH.…, pt-…)', ['T_ABCDEF123', 'TABCDEF123', 'FAH.4827.1734', 'pt-1abc2def'].every((r) => verifierRefWave(r, false).ok))
}
{
  sortie.length = 0
  const f = faux(() => ({ data: null, error: { code: 'PGRST', message: 'détail interne' } }))
  const code = await executer(['regenerer', 'CRM-00005'], { rpc: f.rpc, afficher })
  ok('erreur technique : aucun lien affiché, pas de détail interne', code === 1 && !sortie.some((t) => t.includes('#t=') || t.includes('détail interne')))
}
{
  sortie.length = 0
  const f = faux(() => ({ data: { reference: 'CRM-00005', expire_le: 'x' }, error: null }))
  await executer(['regenerer', 'CRM-00005'], { rpc: f.rpc, afficher })
  const e1 = f.envois[0].params.p_empreinte
  await executer(['regenerer', 'CRM-00005'], { rpc: f.rpc, afficher })
  ok('regenerer : nouveau jeton à chaque fois, seule l’empreinte envoyée', f.envois.every((x) => x.nom === 'music_regenerer_lien_questionnaire' && /^[0-9a-f]{64}$/.test(x.params.p_empreinte) && Object.keys(x.params).join() === 'p_reference,p_empreinte') && e1 !== f.envois[1].params.p_empreinte)
}
{
  sortie.length = 0
  const f = faux(() => ({ data: { reference: 'CRM-00005', lien_revoque: true }, error: null }))
  const code = await executer(['revoquer', 'CRM-00005'], { rpc: f.rpc, afficher })
  ok('revoquer : appelle music_revoquer_lien_questionnaire, aucun jeton généré', code === 0 && f.envois[0].nom === 'music_revoquer_lien_questionnaire' && !sortie.some((t) => t.includes('#t=')))
}
{
  sortie.length = 0
  const f = faux(() => ({ data: {}, error: null }))
  const c1 = await executer(['confirmer', 'crm-5'], { rpc: f.rpc, afficher })
  const c2 = await executer(['supprimer', 'CRM-00005'], { rpc: f.rpc, afficher })
  ok('référence ou commande invalide : usage affiché, aucun appel à la base', c1 === 2 && c2 === 2 && f.envois.length === 0)
}

/* ══ LOT 3 — questionnaire, brief, suivi ══ */
const Q = {
  reference: 'CRM-00005', statut: 'QUESTIONNAIRE_REÇU', client_prenom: 'Awa', beneficiaire_prenom: 'Fatou', relation: 'Ma mère', relation_autre: null, occasion: 'Anniversaire',
  envoye_le: '2026-10-20T18:30:00Z', consentement_le: '2026-10-20T18:30:00Z', consentement_version: 'v0-2026-10',
  responses: {
    etape_courante: 8,
    etape1: { de_la_part: 'Plusieurs personnes', de_la_part_qui: 'Ses enfants Awa et Moussa' },
    etape2: { souvenir_principal: 'Les dimanches au marché de Sandaga.', souvenirs_supplementaires: ['Son thiéboudienne du vendredi.'] },
    etape3: { expression: '', surnom: 'Yaay', habitude: '', lieu: 'Rufisque', chose_aimee: '', tradition: '', autre: '' },
    etape4: { message: 'Merci pour ta force.', emotions: ['Se sentir aimé(e)', 'Ressentir de la fierté'], emotion_principale: 'Se sentir aimé(e)', emotion_autre: '' },
    etape5: { ambiance: 'Douce et émouvante', style: 'Autre', style_autre: 'Mbalax doux', voix: 'Féminine' },
    etape6: { a_inspiration: 'Oui', titre_artiste: 'Titre — Artiste', lien: 'https://youtu.be/abc', aspects: ['La voix', 'Autre'], aspect_autre: 'les chœurs' },
  },
}
{
  const t = afficherQuestionnaire(Q)
  const attendus = ['CRM-00005', 'Fatou', 'Ma mère', 'Anniversaire', 'Ses enfants Awa et Moussa', 'Les dimanches au marché de Sandaga.', 'Son thiéboudienne du vendredi.', 'Surnom : Yaay', 'Lieu important : Rufisque', 'Merci pour ta force.', 'Se sentir aimé(e) (principale), Ressentir de la fierté', 'Douce et émouvante', 'Mbalax doux', 'Féminine', 'Titre — Artiste — https://youtu.be/abc (aime : La voix, les chœurs)']
  ok('questionnaire : affichage humain de tous les champs demandés', attendus.every((x) => t.includes(x)), attendus.filter((x) => !t.includes(x)).join(' | '))
  ok('questionnaire : aucun JSON brut', !/[{}[\]"]|etape\d|_qui|souvenir_principal/.test(t))
  const moi = afficherQuestionnaire({ ...Q, responses: { ...Q.responses, etape1: { de_la_part: 'Moi uniquement', de_la_part_qui: '' } } })
  ok('questionnaire : « Moi uniquement » → prénom du client', moi.includes('De la part de     : Awa (seul·e)'))
  sortie.length = 0
  const f = faux((nom) => ({ data: nom === 'music_admin_questionnaire' ? Q : null, error: null }))
  ok('commande questionnaire : appelle music_admin_questionnaire(référence) et affiche', (await executer(['questionnaire', 'CRM-00005'], { rpc: f.rpc, afficher })) === 0 && f.envois[0].nom === 'music_admin_questionnaire' && sortie.join('\n').includes('Sandaga'))
  sortie.length = 0
  const g = faux(() => ({ data: { error: 'STATUT_INCOMPATIBLE', statut: 'PAYÉE' }, error: null }))
  ok('commande questionnaire : commande incompatible refusée (code 1, message clair)', (await executer(['questionnaire', 'CRM-00006'], { rpc: g.rpc, afficher })) === 1 && sortie.some((x) => x.includes('STATUT_INCOMPATIBLE') && x.includes('PAYÉE')))
}
{
  const m = modeleBrief(Q)
  ok('modèle de brief : 10 titres « ## » exacts, avertissement « pas les paroles »', SECTIONS_BRIEF.every((x) => m.includes('\n## ' + x.titre + '\n')) && m.includes('PAS les paroles') && m.includes('Aucune génération automatique'))
  const p = parserBrief(m)
  ok('modèle prérempli relu sans modification : brief valide (aller-retour)', !!p.contenu && p.contenu.destinataire === 'Fatou' && p.contenu.de_la_part === 'Ses enfants Awa et Moussa' && p.contenu.histoire.includes('Sandaga') && p.contenu.histoire.includes('thiéboudienne') && p.contenu.direction_musicale.includes('Mbalax doux') && !('points_particuliers' in p.contenu), JSON.stringify(p.erreurs))
  ok('parser : commentaires « // » ignorés (lien https:// conservé)', !/RÉSUMÉ DE LA DEMANDE|Facultatif — laissez vide|dépôt Git/.test(JSON.stringify(p.contenu)) && p.contenu.direction_musicale.includes('https://youtu.be/abc'))
  const titres = SECTIONS_BRIEF.map((x) => '## ' + x.titre)
  const base = titres.map((t, i) => t + '\n' + (SECTIONS_BRIEF[i].requis ? 'Texte ' + i : '')).join('\n')
  ok('parser : fichier minimal valide (sections facultatives vides)', !!parserBrief(base).contenu)
  ok('parser : titre inconnu refusé', parserBrief(base + '\n## Paroles\nla la').erreurs?.some((e) => e.includes('Titre inconnu')))
  ok('parser : section en double refusée', parserBrief(base + '\n## Pour qui\nX').erreurs?.some((e) => e.includes('double')))
  ok('parser : section manquante refusée', parserBrief(base.replace('## Le message central\nTexte 6', '')).erreurs?.some((e) => e.includes('manquante')))
  ok('parser : section obligatoire vide refusée', parserBrief(base.replace('Texte 6', '   ')).erreurs?.some((e) => e.includes('obligatoire vide')))
  ok('parser : texte hors section refusé', parserBrief('Bonjour\n' + base).erreurs?.some((e) => e.includes('hors section')))
  ok('parser : longueur maximale (mêmes limites que la base)', parserBrief(base.replace('Texte 0', 'a'.repeat(121))).erreurs?.some((e) => e.includes('trop longue')) && !!parserBrief(base.replace('Texte 0', 'a'.repeat(120))).contenu)
  // Récit client (migration 029)
  ok('récit : définition partagée (brief-recit.json)', RECIT_BRIEF.cle === 'recit' && RECIT_BRIEF.titre === 'Récit client' && RECIT_BRIEF.requis === false && RECIT_BRIEF.max === 6000)
  ok('modèle : section « ## Récit client » facultative et vide, après les 10 sections', m.includes('\n## Récit client\n') && m.indexOf('## Récit client') > m.indexOf('## Points particuliers à respecter') && !('recit' in p.contenu))
  const avecRecit = base + '\n## Récit client\n// commentaire ignoré\nPremier paragraphe.\n\nSecond paragraphe.\n'
  const pr = parserBrief(avecRecit)
  ok('parser : récit lu (paragraphes conservés, commentaires ignorés), sections inchangées', pr.contenu?.recit === 'Premier paragraphe.\n\nSecond paragraphe.' && pr.contenu?.destinataire === 'Texte 0', JSON.stringify(pr.erreurs))
  ok('parser : récit absent ou vide → pas de clé recit', !('recit' in parserBrief(base).contenu) && !('recit' in parserBrief(base + '\n## Récit client\n   \n').contenu))
  ok('parser : récit à la limite accepté, au-delà refusé', parserBrief(base + '\n## Récit client\n' + 'a'.repeat(6000)).contenu?.recit.length === 6000
    && parserBrief(base + '\n## Récit client\n' + 'a'.repeat(6001)).erreurs?.some((e) => e.includes('Récit client') && e.includes('trop longue')))
  ok('parser : récit en double refusé', parserBrief(avecRecit + '\n## Récit client\nEncore').erreurs?.some((e) => e.includes('double')))
  ok('affichage console : récit signalé comme seul texte montré au client', afficherBrief(pr.contenu).includes('Récit client (seul texte montré au client)'))
}
{
  ok('chemin du brief : refusé dans le dépôt Git, accepté ailleurs', cheminHorsDepot(join(RACINE_DEPOT, 'brief.txt')) === null && cheminHorsDepot(join(RACINE_DEPOT, 'scripts', 'x.txt')) === null && cheminHorsDepot(RACINE_DEPOT) === null && cheminHorsDepot(join(tmpdir(), 'brief.txt')) !== null)
  const disque = new Map()
  const fichiers = { lire: (c) => disque.get(c), ecrire: (c, t) => { if (disque.has(c)) throw new Error('EEXIST'); disque.set(c, t) }, existe: (c) => disque.has(c) }
  const chemin = join(tmpdir(), 'brief-CRM-00005.txt')
  sortie.length = 0
  const f = faux((nom) => nom === 'music_admin_questionnaire' ? { data: Q, error: null } : nom === 'music_admin_brief_enregistrer' ? { data: { reference: 'CRM-00005', version: 1, envoye: false }, error: null } : { data: null, error: null })
  ok('brief-modele : refuse un fichier dans le dépôt (aucun appel)', (await executer(['brief-modele', 'CRM-00005', join(RACINE_DEPOT, 'brief.txt')], { rpc: f.rpc, afficher, fichiers })) === 2 && f.envois.length === 0)
  ok('brief-modele : écrit le modèle hors dépôt', (await executer(['brief-modele', 'CRM-00005', chemin], { rpc: f.rpc, afficher, fichiers })) === 0 && disque.get(chemin).includes('## Pour qui'))
  ok('brief-modele : n’écrase jamais un fichier existant', (await executer(['brief-modele', 'CRM-00005', chemin], { rpc: f.rpc, afficher, fichiers })) === 2)
  ok('brief : refuse un fichier dans le dépôt', (await executer(['brief', 'CRM-00005', join(RACINE_DEPOT, 'b.txt')], { rpc: f.rpc, afficher, fichiers })) === 2)
  sortie.length = 0
  const n0 = f.envois.length
  ok('brief : fichier valide → music_admin_brief_enregistrer(contenu), version affichée, « PAS encore envoyé »', (await executer(['brief', 'CRM-00005', chemin], { rpc: f.rpc, afficher, fichiers })) === 0 && f.envois[n0].nom === 'music_admin_brief_enregistrer' && f.envois[n0].params.p_contenu.destinataire === 'Fatou' && sortie.some((x) => x.includes('version 1') && x.includes('PAS encore envoyé')))
  disque.set(chemin, '## Pour qui\nFatou')
  const n1 = f.envois.length
  sortie.length = 0
  ok('brief : fichier invalide → rien envoyé à la base, erreurs lisibles', (await executer(['brief', 'CRM-00005', chemin], { rpc: f.rpc, afficher, fichiers })) === 1 && f.envois.length === n1 && sortie.join().includes('Section manquante'))
}
{
  sortie.length = 0
  const appelsAlea = []
  const espion2 = (n) => { appelsAlea.push(n); return randomBytes(n) }
  const f = faux(() => ({ data: { reference: 'CRM-00005', version: 2, envoye_le: '2026-10-21T08:00:00Z', expire_le: '2026-12-20T08:00:00Z', reenvoi: false }, error: null }))
  const code = await executer(['brief-envoyer', 'CRM-00005'], { rpc: f.rpc, afficher, source: espion2 })
  const lien = sortie.find((t) => t.includes('#t='))
  const jeton = lien && lien.split('#t=')[1]
  ok('brief-envoyer : randomBytes(32), seule l’empreinte envoyée à music_admin_brief_envoyer', code === 0 && appelsAlea.join() === '32' && f.envois[0].nom === 'music_admin_brief_envoyer' && f.envois[0].params.p_empreinte === createHash('sha256').update(jeton, 'utf8').digest('hex') && !JSON.stringify(f.envois).includes(jeton))
  ok('brief-envoyer : lien /fr/music/resume#t=<jeton 43 car.> affiché une seule fois, version indiquée', lien === 'https://www.coachredo.app/fr/music/resume#t=' + jeton && /^[A-Za-z0-9_-]{43}$/.test(jeton) && sortie.filter((t) => t.includes('#t=')).length === 1 && sortie.some((t) => t.includes('version 2')))
  sortie.length = 0
  const g = faux(() => ({ data: { error: 'CORRECTION_EN_ATTENTE' }, error: null }))
  ok('brief-envoyer refusé (correction en attente) : aucun lien affiché', (await executer(['brief-envoyer', 'CRM-00005'], { rpc: g.rpc, afficher })) === 1 && !sortie.some((t) => t.includes('#t=')) && sortie.some((t) => t.includes('CORRECTION_EN_ATTENTE')))
}
{
  const avant = afficherSuivi({ reference: 'CRM-00005', statut: 'BRIEF_À_VALIDER', paye_le: '2026-10-20T10:00:00Z', questionnaire_envoye_le: '2026-10-20T18:30:00Z',
    brief: { version: 1, envoye_le: '2026-10-21T08:00:00Z', correction: 'Le prénom est Fatou Binetou.', correction_le: '2026-10-21T09:00:00Z', valide_le: null, version_validee: null },
    versions: [{ version: 1, envoye_le: '2026-10-21T08:00:00Z', correction: 'Le prénom est Fatou Binetou.', correction_le: '2026-10-21T09:00:00Z', valide_le: null }] })
  ok('suivi : correction du client lisible (texte, date, version) + prochaine étape', avant.includes('Le prénom est Fatou Binetou.') && avant.includes('Correction demandée') && avant.includes('(version 1)') && avant.includes('Rédigez la version 2'))
  ok('suivi avant validation : délai de 5 jours ouvrés NON DÉMARRÉ', avant.includes('NON DÉMARRÉ') && !avant.includes('DÉBUT DU DÉLAI'))
  const apres = afficherSuivi({ reference: 'CRM-00005', statut: 'BRIEF_VALIDÉ', paye_le: '2026-10-20T10:00:00Z', questionnaire_envoye_le: '2026-10-20T18:30:00Z',
    brief: { version: 2, envoye_le: '2026-10-21T11:00:00Z', correction: null, correction_le: null, valide_le: '2026-10-21T12:15:00Z', version_validee: 2, consentement_version: 'brief-v0-2026-10' },
    versions: [{ version: 1, envoye_le: '2026-10-21T08:00:00Z', correction: 'Le prénom est Fatou Binetou.', correction_le: '2026-10-21T09:00:00Z', valide_le: null }, { version: 2, envoye_le: '2026-10-21T11:00:00Z', correction: null, correction_le: null, valide_le: '2026-10-21T12:15:00Z' }] })
  ok('suivi après validation : version validée 2 + DÉBUT DU DÉLAI = date de validation', apres.includes('Version validée         : 2') && apres.includes('DÉBUT DU DÉLAI DE 5 JOURS OUVRÉS : ' + dateLisible('2026-10-21T12:15:00Z')) && apres.includes('v1 — envoyée') && apres.includes('v2 — envoyée') && apres.includes('VALIDÉE'))
  ok('dates en heure de Dakar, lisibles', dateLisible('2026-10-21T12:15:00Z') === 'mercredi 21 octobre 2026 à 12:15 (heure de Dakar)', dateLisible('2026-10-21T12:15:00Z'))
  sortie.length = 0
  const f = faux(() => ({ data: { reference: 'CRM-00005', statut: 'QUESTIONNAIRE_REÇU', brief: null, versions: [] }, error: null }))
  ok('commande suivi : appelle music_admin_brief_suivi', (await executer(['suivi', 'CRM-00005'], { rpc: f.rpc, afficher })) === 0 && f.envois[0].nom === 'music_admin_brief_suivi' && sortie.join().includes('aucun'))
}

console.log(`\n${reussis}/${reussis + echecs} PASS`)
process.exit(echecs ? 1 : 0)
