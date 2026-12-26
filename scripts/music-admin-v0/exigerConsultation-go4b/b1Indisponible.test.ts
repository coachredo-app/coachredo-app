// Exécution isolée requise (cf. aide.ts) :
//   node --no-warnings --experimental-test-module-mocks \
//     --import scripts/music-admin-v0/enregistrer-resolveur.mjs --test \
//     scripts/music-admin-v0/exigerConsultation-go4b/b1Indisponible.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exigerAvecDecision, digestDe } from './aide'

test('B1_INDISPONIBLE (P3 autorise, B1 techniquement indisponible) => refus 404, JAMAIS de redirection vers /admin/mfa (non-régression boucle GO4B 25/12)', async () => {
  await assert.rejects(
    () => exigerAvecDecision({ ok: false, decision: { autorise: false, motif: 'B1_INDISPONIBLE', reauthentificationTotp: true } }),
    (e: unknown) => {
      const digest = digestDe(e)
      assert.match(digest, /^NEXT_HTTP_ERROR_FALLBACK;404/, 'doit être un 404, jamais une redirection')
      assert.ok(!digest.includes('admin/mfa'), 'ne doit jamais mentionner /admin/mfa — sinon boucle possible')
      return true
    },
  )
})
