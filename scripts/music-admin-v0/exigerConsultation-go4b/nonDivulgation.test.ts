// Exécution isolée requise (cf. aide.ts) :
//   node --no-warnings --experimental-test-module-mocks \
//     --import scripts/music-admin-v0/enregistrer-resolveur.mjs --test \
//     scripts/music-admin-v0/exigerConsultation-go4b/nonDivulgation.test.ts
//
// Compare le refus observable (digest next/navigation) pour B1_REFUS,
// B1_INDISPONIBLE et un motif non-AAL1 déjà existant (MODULE_INACTIF) : les
// trois doivent produire EXACTEMENT le même type de réponse observable
// (NEXT_HTTP_ERROR_FALLBACK;404), sans aucune fuite du motif technique interne.
// Chaque motif est évalué dans un processus Node séparé (via `node --eval`),
// pour respecter la contrainte d'isolation documentée dans aide.ts — un seul
// `mock.module`/import de `garde-pages.ts` par processus.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ICI = dirname(fileURLToPath(import.meta.url))
const RACINE = join(ICI, '../../..')
const RESOLVEUR = join(ICI, '../enregistrer-resolveur.mjs')

function digestPourMotif(motif: string): string {
  const script = `
    const { exigerAvecDecision, digestDe } = await import(${JSON.stringify(join(ICI, 'aide.ts'))})
    try {
      await exigerAvecDecision({ ok: false, decision: { autorise: false, motif: ${JSON.stringify(motif)}, reauthentificationTotp: false } })
      process.stdout.write('AUCUNE_EXCEPTION')
    } catch (e) {
      process.stdout.write(digestDe(e))
    }
  `
  const r = spawnSync(process.execPath, ['--no-warnings', '--experimental-test-module-mocks', '--import', RESOLVEUR, '--input-type=module', '--eval', script], {
    cwd: RACINE,
    encoding: 'utf8',
  })
  assert.equal(r.status, 0, `processus enfant en échec pour motif=${motif} : ${r.stderr}`)
  return r.stdout.trim()
}

test('non-divulgation : B1_REFUS et B1_INDISPONIBLE produisent exactement le même refus observable que MODULE_INACTIF (motif non-AAL1 déjà existant)', () => {
  const b1Refus = digestPourMotif('B1_REFUS')
  const b1Indisponible = digestPourMotif('B1_INDISPONIBLE')
  const moduleInactif = digestPourMotif('MODULE_INACTIF')
  assert.match(b1Refus, /^NEXT_HTTP_ERROR_FALLBACK;404/)
  assert.equal(b1Refus, b1Indisponible, 'B1_REFUS et B1_INDISPONIBLE doivent produire un refus observable identique')
  assert.equal(b1Refus, moduleInactif, 'un refus B1 ne doit pas être observable différemment d\'un refus déjà existant (MODULE_INACTIF)')
})
