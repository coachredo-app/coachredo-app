#!/usr/bin/env node
// ============================================================
// Music Admin — lanceur unique des tests HORS LIGNE (ADMIN-02, écart E2)
// ============================================================
// Usage : npm run test:music-admin
// 1. Suites node:test de l'Admin Web (scripts/music-admin-v0/*.test.ts) ;
// 2. Tests de la garde AAL2 P3 (T01–T33), résolveur interne au dépôt.
// Échec si un processus échoue, si une ligne FAIL apparaît ou si la ligne de
// synthèse « N/N PASS » attendue est absente. Aucun réseau, aucune base.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const ICI = dirname(fileURLToPath(import.meta.url))
const RACINE = resolve(ICI, '../..')
let echec = false

const v0 = spawnSync(process.execPath, [join(ICI, 'executer-tests.mjs')], { cwd: RACINE, stdio: 'inherit' })
if (v0.status !== 0) echec = true

for (const [fichier, attendu] of [['verificationJwt.test.ts', 12], ['garde.test.ts', 21]]) {
  const r = spawnSync(process.execPath, ['--no-warnings', '--import', join(ICI, 'enregistrer-resolveur.mjs'), join(RACINE, 'src/lib/music/admin/garde', fichier)], { cwd: RACINE, encoding: 'utf8' })
  process.stdout.write(r.stdout ?? '')
  process.stderr.write(r.stderr ?? '')
  const synthese = new RegExp(`^${fichier.replace('.', '\\.')} : ${attendu}/${attendu} PASS$`, 'm')
  if (r.status !== 0 || /^FAIL /m.test(r.stdout ?? '') || !synthese.test(r.stdout ?? '')) {
    echec = true
    console.error(`ÉCHEC : ${fichier} (code ${r.status}, synthèse ${attendu}/${attendu} PASS ${synthese.test(r.stdout ?? '') ? 'présente' : 'ABSENTE'})`)
  }
}
// Tests du parcours MFA (69e0c44), même résolveur (JSX transpilé par TypeScript depuis ADMIN-02B).
for (const fichier of ['src/lib/admin.test.ts', 'src/app/[locale]/(platform)/admin/mfa/nextInterne.test.ts', 'src/app/[locale]/(platform)/admin/mfa/MfaEnrollment.test.tsx']) {
  const r = spawnSync(process.execPath, ['--no-warnings', '--import', join(ICI, 'enregistrer-resolveur.mjs'), join(RACINE, fichier)], { cwd: RACINE, encoding: 'utf8' })
  process.stdout.write(r.stdout ?? '')
  process.stderr.write(r.stderr ?? '')
  if (r.status !== 0 || !/Toutes les vérifications sont passées\./.test(r.stdout ?? '')) {
    echec = true
    console.error(`ÉCHEC : ${fichier} (code ${r.status})`)
  }
}
// GO4B (25/12) — garde de consultation (exigerConsultation/garde-pages.ts) contre B1 :
// AAL_INSUFFISANT/B1_REFUS/B1_INDISPONIBLE/AUTORISE + non-divulgation. Chaque fichier
// DOIT tourner dans SON PROPRE processus (limite documentée de `mock.module` une fois
// `garde-pages.ts` déjà importé dans un processus — cf. aide.ts) ; `--test` (lanceur
// natif) exécute un seul fichier par appel et renvoie un code non nul sur tout échec.
const DOSSIER_GO4B = join(RACINE, 'scripts/music-admin-v0/exigerConsultation-go4b')
for (const fichier of ['aalInsuffisant.test.ts', 'b1Refus.test.ts', 'b1Indisponible.test.ts', 'autorise.test.ts', 'nonDivulgation.test.ts']) {
  const r = spawnSync(
    process.execPath,
    ['--no-warnings', '--experimental-test-module-mocks', '--import', join(ICI, 'enregistrer-resolveur.mjs'), '--test', join(DOSSIER_GO4B, fichier)],
    { cwd: RACINE, encoding: 'utf8' },
  )
  process.stdout.write(r.stdout ?? '')
  process.stderr.write(r.stderr ?? '')
  if (r.status !== 0) {
    echec = true
    console.error(`ÉCHEC : exigerConsultation-go4b/${fichier} (code ${r.status})`)
  }
}
console.log(echec ? 'music-admin : ÉCHEC' : 'music-admin : TOUS LES TESTS PASS')
process.exitCode = echec ? 1 : 0
