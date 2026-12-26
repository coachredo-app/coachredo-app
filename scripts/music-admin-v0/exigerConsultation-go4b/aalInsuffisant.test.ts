// Exécution isolée requise (cf. aide.ts) :
//   node --no-warnings --experimental-test-module-mocks \
//     --import scripts/music-admin-v0/enregistrer-resolveur.mjs --test \
//     scripts/music-admin-v0/exigerConsultation-go4b/aalInsuffisant.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exigerAvecDecision, digestDe } from './aide'

test('AAL_INSUFFISANT (AAL natif réellement insuffisant) => redirection vers /admin/mfa, avec le retour préservé', async () => {
  await assert.rejects(
    () => exigerAvecDecision({ ok: false, decision: { autorise: false, motif: 'AAL_INSUFFISANT', reauthentificationTotp: true } }),
    (e: unknown) => {
      const digest = digestDe(e)
      assert.match(digest, /^NEXT_REDIRECT;/, 'doit être une redirection Next, pas un 404')
      assert.ok(digest.includes('/fr/admin/mfa'), 'doit rediriger vers /admin/mfa')
      assert.ok(digest.includes(encodeURIComponent('/fr/admin/music')), 'le retour (next=) doit être préservé')
      return true
    },
  )
})
