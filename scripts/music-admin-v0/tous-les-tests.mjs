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
console.log(echec ? 'music-admin : ÉCHEC' : 'music-admin : TOUS LES TESTS PASS')
process.exitCode = echec ? 1 : 0
