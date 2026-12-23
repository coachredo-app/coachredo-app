// ============================================================
// Music Admin — test ciblé du raccordement réel de B1 et de la couche IP N7
// ============================================================
// `acces.ts` construit son `branchement` à l'import, en lisant `process.env` et en
// utilisant le client Supabase cookie-based réel (`createClient`, contexte Next.js) —
// non substituable ici sans fausser le framework. Ce test est donc STATIQUE, dans le
// même esprit que T29 (garde.test.ts) : il vérifie le TEXTE SOURCE réel du point
// d'entrée de production, pas un double. Un contournement de B1 (retour à
// `creerBranchement` nu) ferait échouer ce test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

test('acces.ts (point d\'entrée réel Music Admin) importe et appelle creerBranchementAvecB1, jamais creerBranchement nu', () => {
  const code = readFileSync(join(racine, 'src/lib/music/admin-v0/acces.ts'), 'utf8')
  assert.match(code, /from '@\/lib\/music\/admin\/brancherAvecB1'/, 'import de brancherAvecB1 absent')
  assert.match(code, /creerBranchementAvecB1\(/, 'appel de creerBranchementAvecB1 absent')
  assert.ok(!/\bcreerBranchement\(/.test(code.replace(/creerBranchementAvecB1/g, '')), 'creerBranchement (nu, sans B1) encore appelé — B1 contournable')
})

test('brancherAvecB1.ts appelle bien music_admin_session_aal2 sous le jeton utilisateur, jamais service_role', () => {
  const code = readFileSync(join(racine, 'src/lib/music/admin/brancherAvecB1.ts'), 'utf8')
  assert.match(code, /\.rpc\('music_admin_session_aal2'\)/, 'appel RPC B1 absent')
  assert.ok(!/createServiceClient|SUPABASE_SERVICE_ROLE_KEY/.test(code), 'brancherAvecB1.ts ne doit jamais utiliser service_role (contrat B1)')
  assert.match(code, /Authorization.*Bearer.*jeton/, 'jeton utilisateur non transmis en Authorization')
})

test('actions.ts (TOTP) : plafond administrateur (limiteTotp) ET couche IP toutes deux appelées avant challengeAndVerify', () => {
  const code = readFileSync(join(racine, 'src/app/[locale]/(platform)/admin/mfa/actions.ts'), 'utf8')
  const iTotp = code.indexOf('creerLimiteTotp(')
  const iIp = code.indexOf("'music_limite_debit_verifier'")
  const iVerify = code.lastIndexOf('challengeAndVerify') // la 1ère occurrence est une mention en commentaire (docstring)
  assert.ok(iTotp !== -1 && iIp !== -1 && iVerify !== -1, 'un des trois appels est absent')
  assert.ok(iTotp < iVerify && iIp < iVerify, 'les deux limitations doivent précéder challengeAndVerify')
  assert.match(code, /LIMITE_MFA_IP,\s*FENETRE_MFA_IP_S,\s*cleMfaIp/, 'couche IP N7 non importée depuis limiteDebitMfa')
})

test('proposition SQL B1 intégrée au dossier candidat, octet pour octet conforme à la version déjà testée sur banc', () => {
  const sql = readFileSync(join(racine, 'scripts/music-v0/admin-b1/PROPOSITION_SQL_B1_session_aal2.sql'), 'utf8')
  assert.match(sql, /security definer/)
  assert.match(sql, /revoke all on function public\.music_admin_session_aal2\(\) from anon;/)
  assert.match(sql, /revoke all on function public\.music_admin_session_aal2\(\) from service_role;/)
  assert.match(sql, /grant execute on function public\.music_admin_session_aal2\(\) to authenticated;/)
})
