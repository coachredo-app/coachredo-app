#!/usr/bin/env node
// ============================================================
// Music V0 — commande d'administration locale (LOTS 1 et 3, D-058)
// ============================================================
// Usage (depuis la racine de coachredo-app, .env.local présent) :
//
//   Paiement et lien (LOT 1)
//   node scripts/music-v0/admin.mjs confirmer CRM-00005 <référence Wave>
//   node scripts/music-v0/admin.mjs regenerer CRM-00005
//   node scripts/music-v0/admin.mjs revoquer  CRM-00005
//   node scripts/music-v0/admin.mjs annuler   CRM-00005 [motif]
//
//   Questionnaire et brief (LOT 3)
//   node scripts/music-v0/admin.mjs questionnaire CRM-00005
//   node scripts/music-v0/admin.mjs brief-modele  CRM-00005 <fichier.txt>
//   node scripts/music-v0/admin.mjs brief         CRM-00005 <fichier.txt>
//   node scripts/music-v0/admin.mjs brief-envoyer CRM-00005
//   node scripts/music-v0/admin.mjs suivi         CRM-00005
//
// « confirmer » : à lancer UNIQUEMENT après avoir vérifié la réception du
// paiement dans Wave. Le jeton du lien privé est généré ici par
// crypto.randomBytes(32) (256 bits, base64url), seule son empreinte SHA-256
// est envoyée à la base, et le lien complet est affiché UNE SEULE FOIS.
//
// Brief = RÉSUMÉ DE LA DEMANDE du client — pas les paroles. Fiche interne
// (10 sections) préparée par Coach Redouane ; récit client facultatif
// (« ## Récit client »), rédigé avec un outil d'IA à partir de la fiche puis
// relu et validé par Coach Redouane (décision QG App, 2026-10-28) : s'il
// existe, le client ne voit que le récit.
// « brief-modele » écrit un fichier texte prérempli avec les réponses du
// questionnaire ; Coach Redouane le réécrit, puis « brief »
// l'enregistre (brouillon), puis « brief-envoyer » l'envoie : nouveau lien
// privé (l'ancien ne fonctionne plus), affiché une seule fois.
// Le fichier du brief contient des données personnelles : il doit rester
// HORS de tout dépôt Git (la commande refuse un chemin dans ce dépôt).
//
// Rien n'est journalisé. Variables lues dans l'environnement ou .env.local
// (jamais affichées) : NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Base du lien : https://www.coachredo.app (MUSIC_BASE_URL pour une autre base).

import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, sep } from 'node:path'

export const OCTETS_JETON = 32
export const BASE_PAR_DEFAUT = 'https://www.coachredo.app'
const RE_REFERENCE = /^CRM-\d{5}$/
export const RACINE_DEPOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
/** Sections du brief : source unique partagée avec la page et la migration 022. */
export const SECTIONS_BRIEF = JSON.parse(readFileSync(resolve(RACINE_DEPOT, 'src/lib/music/brief-sections.json'), 'utf8'))
/** Récit client facultatif : source unique partagée avec la page et la migration 029. */
export const RECIT_BRIEF = JSON.parse(readFileSync(resolve(RACINE_DEPOT, 'src/lib/music/brief-recit.json'), 'utf8'))

const COMMANDES = ['confirmer', 'regenerer', 'revoquer', 'annuler', 'questionnaire', 'brief-modele', 'brief', 'brief-envoyer', 'suivi', 'recette']
const USAGE = 'Usage : node scripts/music-v0/admin.mjs <' + COMMANDES.join('|') + '> CRM-XXXXX [référence Wave | motif | fichier]\n' +
  '        confirmer CRM-XXXXX <référence Wave>                          paiement réel (vérification humaine obligatoire)\n' +
  '        confirmer CRM-XXXXX --simulation E2E-SIMULATION-<suffixe>     confirmation simulée (commande de recette), sans encaissement\n' +
  '        recette   CRM-XXXXX <motif>                                   déclare une commande de RECETTE (irréversible ; C2)'

/* ── Confirmation Wave (C1, MUSIC-LAUNCH-03) ──
   Garde-fous côté Terminal, sans changement SQL :
   - référence Wave obligatoire (4 à 120 caractères, sans caractère de contrôle) ;
   - séparation stricte : une référence de simulation n'est acceptée qu'avec --simulation, et --simulation
     n'accepte qu'une référence E2E-SIMULATION-… ;
   - statut relu avant toute demande (music_admin_brief_suivi, lecture seule) : seule EN_ATTENTE_PAIEMENT est admise ;
   - vérification humaine explicite : l'opérateur tape CONFIRMER (paiement réel) ou SIMULATION (simulation) ;
   - la base reste la protection définitive (verrou de ligne et contrôle du statut dans music_confirmer_paiement).
   LIMITE : l'unicité d'une référence Wave entre commandes n'est PAS contrôlée ici (aucun accès en lecture aux
   références ; correction C2, SQL). Le registre reste obligatoire. */
export const PREFIXE_SIMULATION = 'E2E-SIMULATION-'
export const MONTANT_FCFA = '29 900 FCFA'
const RE_SIMULATION = /^E2E-|SIMULATION/i

/** Clé de rapprochement pour le registre : majuscules, sans espaces ni séparateurs. */
export function cleRegistre(ref) {
  return String(ref).toUpperCase().replace(/[\s\-_.]/g, '')
}

/** Contrôle de la référence Wave. Renvoie { ok: true, ref } ou { ok: false, motif }. */
export function verifierRefWave(brute, simulation) {
  const ref = typeof brute === 'string' ? brute.trim() : ''
  if (!ref) return { ok: false, motif: 'référence Wave obligatoire' }
  if (/[\u0000-\u001f\u007f]/.test(ref)) return { ok: false, motif: 'référence Wave invalide (caractère de contrôle)' }
  if (ref.length < 4 || ref.length > 120) return { ok: false, motif: 'référence Wave invalide (4 à 120 caractères)' }
  if (simulation) {
    if (!ref.toUpperCase().startsWith(PREFIXE_SIMULATION) || ref.length <= PREFIXE_SIMULATION.length) {
      return { ok: false, motif: 'une simulation exige une référence ' + PREFIXE_SIMULATION + '<suffixe>' }
    }
  } else if (RE_SIMULATION.test(ref)) {
    return { ok: false, motif: 'référence de simulation refusée pour un paiement réel (utiliser --simulation)' }
  }
  return { ok: true, ref }
}

/** Question posée à l'opérateur ; null si aucun terminal interactif (refus). */
async function demanderTerminal(question) {
  if (!process.stdin.isTTY) return null
  const { createInterface } = await import('node:readline/promises')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try { return await rl.question(question) } finally { rl.close() }
}

/** Jeton de lien privé : `octets` aléatoires cryptographiques, base64url. */
export function genererJeton(source = randomBytes) {
  const octets = source(OCTETS_JETON)
  if (!Buffer.isBuffer(octets) || octets.length < OCTETS_JETON) throw new Error('ALEA_INSUFFISANT')
  return octets.toString('base64url')
}

/** Empreinte SHA-256 hexadécimale — identique à src/lib/music/jeton.ts. */
export function empreinte(jeton) {
  return createHash('sha256').update(jeton, 'utf8').digest('hex')
}

export function construireLien(base, jeton) {
  return base.replace(/\/+$/, '') + '/fr/music/questionnaire#t=' + jeton
}

export function construireLienResume(base, jeton) {
  return base.replace(/\/+$/, '') + '/fr/music/resume#t=' + jeton
}

/** Date lisible (heure de Dakar = UTC). */
export function dateLisible(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(d) + ' (heure de Dakar)'
}

/* ── Questionnaire : affichage humain ── */

const DETAILS = [
  ['expression', 'Phrase ou expression'], ['surnom', 'Surnom'], ['habitude', 'Habitude ou geste'], ['lieu', 'Lieu important'],
  ['chose_aimee', 'Plat, activité ou chose aimée'], ['tradition', 'Tradition'], ['autre', 'Autre détail'],
]
const ou = (v, defaut = '—') => (typeof v === 'string' && v.trim() !== '' ? v : defaut)
const relationLisible = (q) => (q.relation === 'Autre' ? ou(q.relation_autre, 'Autre') : ou(q.relation))
const deLaPart = (r, q) => (r.etape1?.de_la_part === 'Plusieurs personnes' ? ou(r.etape1.de_la_part_qui) : r.etape1?.de_la_part === 'Moi uniquement' ? ou(q.client_prenom, 'Le client') + ' (seul·e)' : '—')
const autre = (v, precision) => (v === 'Autre' && precision ? precision : v)

function emotionsLisibles(e = {}) {
  const liste = (e.emotions ?? []).map((x) => autre(x, e.emotion_autre))
  if (!liste.length) return '—'
  const principale = autre(e.emotion_principale, e.emotion_autre)
  const autres = liste.filter((x) => x !== principale)
  return principale ? principale + ' (principale)' + (autres.length ? ', ' + autres.join(', ') : '') : liste.join(', ')
}

function inspirationLisible(i = {}) {
  if (i.a_inspiration !== 'Oui') return i.a_inspiration === 'Non' ? 'Aucune' : '—'
  const parts = [i.titre_artiste, i.lien].filter((x) => x && x.trim())
  const aspects = (i.aspects ?? []).map((x) => autre(x, i.aspect_autre))
  return (parts.join(' — ') || '—') + (aspects.length ? ' (aime : ' + aspects.join(', ') + ')' : '')
}

export function afficherQuestionnaire(q) {
  const r = q.responses ?? {}
  const l = []
  const titre = (t) => l.push('', '── ' + t + ' ──')
  l.push('Questionnaire ' + q.reference + ' — reçu le ' + dateLisible(q.envoye_le) + ' (statut : ' + q.statut + ')')
  titre('Pour qui')
  l.push('Bénéficiaire     : ' + ou(q.beneficiaire_prenom), 'Relation         : ' + relationLisible(q), 'Occasion         : ' + ou(q.occasion), 'De la part de     : ' + deLaPart(r, q))
  titre('Souvenirs')
  l.push('Souvenir principal :', '  ' + ou(r.etape2?.souvenir_principal).replace(/\n/g, '\n  '))
  const sup = r.etape2?.souvenirs_supplementaires ?? []
  if (sup.length) sup.forEach((s, i) => l.push('Autre souvenir ' + (i + 1) + ' :', '  ' + s.replace(/\n/g, '\n  ')))
  else l.push('Souvenirs facultatifs : aucun')
  titre('Petits détails')
  const det = DETAILS.filter(([k]) => ou(r.etape3?.[k], '') !== '')
  if (det.length) det.forEach(([k, t]) => l.push(t + ' : ' + r.etape3[k]))
  else l.push('Aucun')
  titre('Message central')
  l.push('  ' + ou(r.etape4?.message).replace(/\n/g, '\n  '), 'Émotions : ' + emotionsLisibles(r.etape4))
  titre('La chanson')
  l.push('Ambiance : ' + ou(r.etape5?.ambiance), 'Style    : ' + ou(autre(r.etape5?.style, r.etape5?.style_autre), 'non précisé'), 'Voix     : ' + ou(r.etape5?.voix))
  l.push('Référence musicale : ' + inspirationLisible(r.etape6))
  l.push('', 'Consentement questionnaire : ' + dateLisible(q.consentement_le) + ' (version ' + ou(q.consentement_version) + ')')
  return l.join('\n')
}

/* ── Brief : fichier texte ── */
// Format : une section par titre « ## <titre exact> » ; les lignes qui
// commencent par « // » sont des commentaires ignorés.

export function modeleBrief(q) {
  const r = q.responses ?? {}
  const sup = (r.etape2?.souvenirs_supplementaires ?? []).filter(Boolean)
  const det = DETAILS.filter(([k]) => ou(r.etape3?.[k], '') !== '').map(([k, t]) => t + ' : ' + r.etape3[k])
  const direction = [
    'Ambiance : ' + ou(r.etape5?.ambiance),
    'Style : ' + ou(autre(r.etape5?.style, r.etape5?.style_autre), 'au choix de CoachRedo Music'),
    'Voix : ' + ou(r.etape5?.voix),
    'Référence musicale : ' + inspirationLisible(r.etape6),
  ]
  const prerempli = {
    destinataire: ou(q.beneficiaire_prenom, ''),
    relation: relationLisible(q),
    occasion: ou(q.occasion, ''),
    de_la_part: deLaPart(r, q),
    histoire: [ou(r.etape2?.souvenir_principal, ''), ...sup].filter(Boolean).join('\n\n'),
    details: det.join('\n'),
    message: ou(r.etape4?.message, ''),
    emotions: emotionsLisibles(r.etape4),
    direction_musicale: direction.join('\n'),
    points_particuliers: '',
  }
  const l = [
    '// Brief ' + q.reference + ' — RÉSUMÉ DE LA DEMANDE du client, à relire et réécrire par Coach Redouane.',
    '// Ce ne sont PAS les paroles de la chanson. Aucune génération automatique.',
    '// Prérempli mécaniquement avec les réponses du questionnaire : reformulez chaque section',
    '// avec des phrases claires que le client pourra vérifier.',
    '// Les lignes commençant par « // » sont ignorées. Ne modifiez pas les titres « ## ».',
    '// Sections obligatoires : ' + SECTIONS_BRIEF.filter((s) => s.requis).map((s) => s.titre).join(', ') + '.',
    '// Fichier personnel : ne le placez jamais dans un dépôt Git.',
  ]
  for (const s of SECTIONS_BRIEF) {
    l.push('', '## ' + s.titre)
    if (!s.requis) l.push('// Facultatif — laissez vide si rien à signaler.')
    if (prerempli[s.cle]) l.push(prerempli[s.cle])
  }
  l.push('', '## ' + RECIT_BRIEF.titre,
    '// Facultatif — récit narratif montré au client À LA PLACE des sections ci-dessus.',
    '// Rédigé à partir de la fiche ci-dessus uniquement (sans coordonnées), relu et validé par Coach Redouane.',
    '// Paragraphes séparés par une ligne vide. ' + RECIT_BRIEF.max + ' caractères au maximum. Vide = le client voit les sections.')
  return l.join('\n') + '\n'
}

/** Fichier texte → contenu du brief, ou liste d'erreurs lisibles. */
export function parserBrief(texte) {
  const erreurs = []
  const parTitre = new Map([...SECTIONS_BRIEF, RECIT_BRIEF].map((s) => [s.titre, s]))
  const valeurs = {}
  let courante = null
  const lignes = String(texte).replace(/\r\n?/g, '\n').split('\n')
  for (const brute of lignes) {
    if (/^\s*\/\//.test(brute)) continue
    const m = /^##\s+(.+?)\s*$/.exec(brute)
    if (m) {
      const s = parTitre.get(m[1])
      if (!s) { erreurs.push('Titre inconnu : « ' + m[1] + ' »'); courante = null; continue }
      if (s.cle in valeurs) { erreurs.push('Section en double : « ' + s.titre + ' »'); courante = null; continue }
      courante = s
      valeurs[s.cle] = []
      continue
    }
    if (!courante) {
      if (brute.trim() !== '') erreurs.push('Texte hors section : « ' + brute.trim().slice(0, 40) + ' »')
      continue
    }
    valeurs[courante.cle].push(brute.replace(/\s+$/, ''))
  }
  const contenu = {}
  for (const s of SECTIONS_BRIEF) {
    const t = (valeurs[s.cle] ?? []).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    if (!(s.cle in valeurs)) { erreurs.push('Section manquante : « ' + s.titre + ' »'); continue }
    if (t === '') { if (s.requis) erreurs.push('Section obligatoire vide : « ' + s.titre + ' »'); continue }
    if (t.length > s.max) { erreurs.push('Section trop longue : « ' + s.titre + ' » (' + t.length + ' / ' + s.max + ' caractères)'); continue }
    contenu[s.cle] = t
  }
  // Récit client : section facultative (absente ou vide = pas de récit).
  const recit = (valeurs[RECIT_BRIEF.cle] ?? []).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  if (recit.length > RECIT_BRIEF.max) erreurs.push('Section trop longue : « ' + RECIT_BRIEF.titre + ' » (' + recit.length + ' / ' + RECIT_BRIEF.max + ' caractères)')
  else if (recit !== '') contenu[RECIT_BRIEF.cle] = recit
  return erreurs.length ? { erreurs } : { contenu }
}

export function afficherBrief(contenu) {
  const l = []
  for (const s of SECTIONS_BRIEF) {
    if (!contenu[s.cle]) continue
    l.push('', '── ' + s.titre + ' ──', contenu[s.cle])
  }
  if (contenu[RECIT_BRIEF.cle]) l.push('', '── ' + RECIT_BRIEF.titre + ' (seul texte montré au client) ──', contenu[RECIT_BRIEF.cle])
  return l.join('\n')
}

/** Chemin d'un fichier de brief : refusé s'il est dans ce dépôt (données personnelles). */
export function cheminHorsDepot(chemin, racine = RACINE_DEPOT) {
  const abs = resolve(chemin)
  return abs === racine || abs.startsWith(racine + sep) ? null : abs
}

export function afficherSuivi(s) {
  const l = ['Suivi ' + s.reference + ' — statut : ' + s.statut + (s.nature === 'recette' ? '  *** COMMANDE DE RECETTE — NON COMMERCIALE ***' : '')]
  if (s.nature !== undefined) {
    l.push('Nature                  : ' + s.nature + (s.paiement_nature ? ' — paiement ' + (s.paiement_nature === 'simule' ? 'SIMULÉ (aucun encaissement)' : 'réel') : ''))
    if (s.vente_reelle !== undefined) l.push('Vente réelle            : ' + (s.vente_reelle ? 'OUI' : 'NON (aucun chiffre d\'affaires, aucune livraison commerciale, aucun remboursement)'))
    if (s.encaissement_ouvert !== undefined) l.push('Encaissement réel       : ' + (s.encaissement_ouvert ? 'OUVERT' : 'FERMÉ'))
    if (s.ref_wave_cle) l.push('Référence Wave (clé)    : ' + s.ref_wave_cle)
    l.push('CGV acceptées           : ' + (s.cgv_version ? s.cgv_version + ' — ' + dateLisible(s.cgv_acceptee_le) : 'non enregistrées (commande antérieure à C2)'))
  }
  l.push('Paiement confirmé       : ' + dateLisible(s.paye_le))
  l.push('Questionnaire reçu      : ' + dateLisible(s.questionnaire_envoye_le))
  const b = s.brief
  if (!b) {
    l.push('Brief                   : aucun')
  } else {
    const etat = b.valide_le ? 'VALIDÉ (verrouillé)' : b.correction_le ? 'correction demandée par le client' : b.envoye_le ? 'envoyé, en attente du client' : 'brouillon interne (non envoyé)'
    l.push('Brief                   : version ' + b.version + ' — ' + etat)
    l.push('  Envoyé au client      : ' + dateLisible(b.envoye_le))
    if (b.correction_le) {
      l.push('  Correction demandée   : ' + dateLisible(b.correction_le) + ' (version ' + b.version + ')')
      l.push('  « ' + b.correction.replace(/\n/g, '\n    ') + ' »')
      l.push('  → Rédigez la version ' + (b.version + 1) + ' (brief ' + s.reference + ' <fichier>), puis brief-envoyer.')
    }
  }
  const versions = s.versions ?? []
  if (versions.length) {
    l.push('', 'Historique des versions envoyées :')
    for (const v of versions) {
      const issue = v.valide_le ? 'VALIDÉE le ' + dateLisible(v.valide_le) : v.correction_le ? 'correction demandée le ' + dateLisible(v.correction_le) + ' : « ' + v.correction.replace(/\n/g, ' ') + ' »' : 'sans réponse du client'
      l.push('  v' + v.version + ' — envoyée le ' + dateLisible(v.envoye_le) + ' — ' + issue)
    }
  }
  l.push('')
  if (b && b.valide_le) {
    l.push('Version validée         : ' + b.version_validee + ' (consentement ' + b.consentement_version + ')')
    l.push('DÉBUT DU DÉLAI DE 5 JOURS OUVRÉS : ' + dateLisible(b.valide_le))
  } else {
    l.push('Délai de 5 jours ouvrés : NON DÉMARRÉ (il démarre uniquement à la validation du brief par le client)')
  }
  return l.join('\n')
}

/**
 * Exécute une commande. `rpc(nom, params)` renvoie `{ data, error }` (client
 * Supabase service_role). `afficher` reçoit la sortie destinée à l'opérateur.
 * `fichiers` : { lire, ecrire, existe } (injectés pour les tests).
 */
export async function executer(args, {
  rpc, afficher, source = randomBytes, base = BASE_PAR_DEFAUT, racine = RACINE_DEPOT,
  fichiers = { lire: (c) => readFileSync(c, 'utf8'), ecrire: (c, t) => writeFileSync(c, t, { encoding: 'utf8', flag: 'wx', mode: 0o600 }), existe: existsSync },
  demander = demanderTerminal,
}) {
  const [commande, reference, ...reste] = args
  if (!COMMANDES.includes(commande) || !RE_REFERENCE.test(reference ?? '')) {
    afficher(USAGE)
    return 2
  }

  const appeler = async (nom, params) => {
    const { data, error } = await rpc(nom, params)
    if (error) { afficher('Échec : erreur technique (' + (error.code ?? 'inconnue') + ').'); return null }
    if (data && data.error) {
      afficher('Refusé : ' + data.error + (data.statut ? ' (statut actuel : ' + data.statut + ')' : '') + (data.champ ? ' (section : ' + data.champ + ')' : ''))
      return null
    }
    return data
  }

  // ── Questionnaire et brief (LOT 3) ──
  if (commande === 'questionnaire') {
    const q = await appeler('music_admin_questionnaire', { p_reference: reference })
    if (!q) return 1
    afficher(afficherQuestionnaire(q))
    return 0
  }
  if (commande === 'brief-modele' || commande === 'brief') {
    if (!reste[0]) { afficher('Indiquez le fichier du brief : ' + commande + ' ' + reference + ' <fichier.txt>'); return 2 }
    const chemin = cheminHorsDepot(reste[0], racine)
    if (!chemin) { afficher('Refusé : le fichier du brief contient des données personnelles et doit rester hors du dépôt Git.'); return 2 }
    if (commande === 'brief-modele') {
      if (fichiers.existe(chemin)) { afficher('Refusé : le fichier existe déjà (aucun écrasement) : ' + chemin); return 2 }
      const q = await appeler('music_admin_questionnaire', { p_reference: reference })
      if (!q) return 1
      fichiers.ecrire(chemin, modeleBrief(q))
      afficher('Modèle de brief écrit : ' + chemin)
      afficher('Réécrivez-le, puis : node scripts/music-v0/admin.mjs brief ' + reference + ' "' + chemin + '"')
      return 0
    }
    if (!fichiers.existe(chemin)) { afficher('Fichier introuvable : ' + chemin); return 2 }
    const p = parserBrief(fichiers.lire(chemin))
    if (p.erreurs) { afficher('Brief non enregistré :\n- ' + p.erreurs.join('\n- ')); return 1 }
    const r = await appeler('music_admin_brief_enregistrer', { p_reference: reference, p_contenu: p.contenu })
    if (!r) return 1
    afficher('Brief enregistré — ' + reference + ', version ' + r.version + ' (brouillon interne, PAS encore envoyé au client).')
    afficher(afficherBrief(p.contenu))
    afficher('', 'Pour l\'envoyer au client : node scripts/music-v0/admin.mjs brief-envoyer ' + reference)
    return 0
  }
  if (commande === 'brief-envoyer') {
    const jeton = genererJeton(source)
    const r = await appeler('music_admin_brief_envoyer', { p_reference: reference, p_empreinte: empreinte(jeton) })
    if (!r) return 1
    afficher((r.reenvoi ? 'Brief renvoyé' : 'Brief envoyé') + ' — ' + reference + ', version ' + r.version + ' (tout lien précédent ne fonctionne plus).')
    afficher('Lien privé du résumé à envoyer au client (affiché une seule fois, valable jusqu\'au ' + dateLisible(r.expire_le) + ') :')
    afficher(construireLienResume(base, jeton))
    return 0
  }
  // ── C2 : déclarer une commande de recette (migration NNN requise) ──
  if (commande === 'recette') {
    const motif = reste.join(' ').trim()
    if (!motif) { afficher('Indiquez le motif : recette ' + reference + ' <motif>'); return 2 }
    const s = await appeler('music_admin_brief_suivi', { p_reference: reference })
    if (!s) return 1
    if (s.nature === undefined) { afficher('Refusé : base non migrée (C2) — la nature des commandes est inconnue.'); return 1 }
    if (s.nature !== 'commerciale' || s.statut !== 'EN_ATTENTE_PAIEMENT') {
      afficher('Refusé : seule une commande commerciale EN_ATTENTE_PAIEMENT peut devenir une recette (statut ' + s.statut + ', nature ' + s.nature + ').'); return 1
    }
    const r0 = await demander('RECETTE — ' + reference + " deviendra une commande de RECETTE, définitivement : jamais du chiffre d'affaires, jamais un paiement réel, jamais une livraison réelle. Tapez RECETTE pour continuer : ")
    if ((r0 ?? '').trim() !== 'RECETTE') { afficher('Annulé : aucune modification.'); return 1 }
    const r = await appeler('music_marquer_recette', { p_reference: reference, p_motif: motif })
    if (!r) return 1
    afficher('Commande de RECETTE — ' + reference + ' (journalisé). Confirmation possible uniquement avec --simulation.')
    return 0
  }
  if (commande === 'suivi') {
    const s = await appeler('music_admin_brief_suivi', { p_reference: reference })
    if (!s) return 1
    afficher(afficherSuivi(s))
    return 0
  }

  // ── Paiement et lien (LOT 1) ──
  let jeton = null
  let nom, params, simulation = false
  if (commande === 'confirmer') {
    simulation = reste.includes('--simulation')
    const v = verifierRefWave(reste.filter((x) => x !== '--simulation').join(' '), simulation)
    if (!v.ok) { afficher('Refusé : ' + v.motif + '. Aucune confirmation envoyée.'); return 2 }
    // Statut relu AVANT toute demande à l'opérateur (lecture seule) : aucune confirmation répétée ou incohérente.
    const s = await appeler('music_admin_brief_suivi', { p_reference: reference })
    if (!s) return 1
    if (s.statut !== 'EN_ATTENTE_PAIEMENT') {
      afficher('Refusé : la commande ' + reference + ' est au statut ' + s.statut + ' (seule EN_ATTENTE_PAIEMENT peut être confirmée). Aucune confirmation envoyée.')
      return 1
    }
    // C2 : séparation recette / commerce selon la nature enregistrée en base.
    if (simulation && s.nature !== 'recette') {
      afficher('Refusé : ' + reference + " n'est pas une commande de recette (" + (s.nature ?? 'base non migrée') + "). Déclarer d'abord : recette " + reference + ' <motif>. Aucune confirmation envoyée.')
      return 1
    }
    if (!simulation && s.encaissement_ouvert === false) {
      afficher('Refusé : encaissement réel FERMÉ (barrière en base, ouverture sur décision du QG APP uniquement). Aucune confirmation envoyée.')
      return 1
    }
    if (!simulation && s.nature !== undefined && s.nature !== 'commerciale') {
      afficher('Refusé : ' + reference + ' est une commande de RECETTE : aucun paiement réel possible. Aucune confirmation envoyée.')
      return 1
    }
    const attendu = simulation ? 'SIMULATION' : 'CONFIRMER'
    const question = simulation
      ? 'SIMULATION — ' + reference + ', référence « ' + v.ref + ' ». Aucun paiement réel, aucune preuve d\'encaissement. Tapez SIMULATION pour continuer : '
      : 'PAIEMENT RÉEL — ' + reference + ', référence Wave « ' + v.ref + ' » (registre : ' + cleRegistre(v.ref) + ').\n' +
        'Vérifié DANS L\'APPLICATION WAVE : paiement reçu, montant exact ' + MONTANT_FCFA + ', date postérieure à la commande,\n' +
        'et référence ABSENTE du registre ? Tapez CONFIRMER pour continuer : '
    const reponse = await demander(question)
    if ((reponse ?? '').trim() !== attendu) { afficher('Annulé : vérification humaine non confirmée. Aucune confirmation envoyée.'); return 1 }
    jeton = genererJeton(source)
    nom = 'music_confirmer_paiement'
    params = { p_reference: reference, p_ref_wave: v.ref, p_empreinte: empreinte(jeton) }
    if (simulation) params.p_simulation = true // C2 ; un paiement réel garde 3 paramètres (compatible avant et après la migration)
  } else if (commande === 'regenerer') {
    jeton = genererJeton(source)
    nom = 'music_regenerer_lien_questionnaire'
    params = { p_reference: reference, p_empreinte: empreinte(jeton) }
  } else if (commande === 'revoquer') {
    nom = 'music_revoquer_lien_questionnaire'
    params = { p_reference: reference }
  } else {
    nom = 'music_annuler_commande'
    params = { p_reference: reference, p_motif: reste.join(' ') || null }
  }

  const { data, error } = await rpc(nom, params)
  if (error) { afficher('Échec : erreur technique (' + (error.code ?? 'inconnue') + ').'); return 1 }
  if (data && data.error) { afficher('Refusé : ' + data.error + (data.statut ? ' (statut actuel : ' + data.statut + ')' : '')); return 1 }

  if (jeton) {
    if (commande === 'confirmer' && simulation) {
      afficher('Confirmation SIMULÉE — ' + reference + ' (référence ' + params.p_ref_wave + ' ; aucun encaissement, aucune preuve de paiement). L\'ancien lien éventuel ne fonctionne plus.')
    } else if (commande === 'confirmer') {
      afficher('Paiement confirmé — ' + reference + ' (l\'ancien lien éventuel ne fonctionne plus). Inscrire IMMÉDIATEMENT au registre la référence Wave (clé ' + cleRegistre(params.p_ref_wave) + ').')
    } else {
      afficher('Nouveau lien — ' + reference + ' (l\'ancien lien éventuel ne fonctionne plus).')
    }
    afficher('Lien privé du questionnaire (affiché une seule fois, valable jusqu\'au ' + data.expire_le + ') :')
    afficher(construireLien(base, jeton))
  } else if (commande === 'revoquer') {
    afficher('Lien révoqué — ' + reference + '.')
  } else {
    afficher('Commande annulée — ' + reference + '.')
    // Règle centrale M1 : seul un paiement réel d'une commande commerciale ouvre un remboursement (CGV art. 10).
    const s = await appeler('music_admin_brief_suivi', { p_reference: reference })
    if (s && s.vente_reelle === true) afficher('Vente réelle : remboursement à traiter selon les CGV (art. 10) et la procédure opérateur.')
    else if (s && s.vente_reelle === false) afficher('Aucun remboursement : commande non encaissée (recette, paiement simulé ou non payée).')
  }
  return 0
}

function lireEnv() {
  const env = { ...process.env }
  const fichier = resolve(RACINE_DEPOT, '.env.local')
  if (existsSync(fichier)) {
    for (const ligne of readFileSync(fichier, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(ligne)
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  return env
}

async function principal() {
  const env = lireEnv()
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Configuration manquante : NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (.env.local).')
    process.exit(2)
  }
  const { createClient } = await import('@supabase/supabase-js')
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const code = await executer(process.argv.slice(2), {
    rpc: (nom, params) => client.rpc(nom, params),
    afficher: (texte) => console.log(texte),
    base: env.MUSIC_BASE_URL || BASE_PAR_DEFAUT,
  })
  process.exit(code)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch(() => { console.error('Échec : erreur inattendue.'); process.exit(1) })
}
