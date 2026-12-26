// Exécution isolée requise (cf. aide.ts) :
//   node --no-warnings --experimental-test-module-mocks \
//     --import scripts/music-admin-v0/enregistrer-resolveur.mjs --test \
//     scripts/music-admin-v0/exigerConsultation-go4b/autorise.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exigerAvecDecision } from './aide'

test('AUTORISE (P3 ET B1 autorisent) => consultation permise, aucune exception levée', async () => {
  const ctx = await exigerAvecDecision({ ok: true })
  assert.ok(ctx, 'un contexte doit être renvoyé')
})
