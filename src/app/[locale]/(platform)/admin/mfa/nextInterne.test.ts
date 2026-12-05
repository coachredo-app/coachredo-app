// ============================================================
// Tests OFFLINE — resoudreDestinationAdminInterne (APP-ADMIN-AAL2-01)
// ============================================================
// Fonction pure — aucune dépendance à exercer. Couvre en particulier
// les tentatives classiques de redirection ouverte, qui doivent TOUTES
// retomber sur `/{locale}/admin`.

import { resoudreDestinationAdminInterne } from './nextInterne'

let total = 0
let echecs = 0
function verifier(nom: string, condition: boolean, detail?: string): void {
  total += 1
  if (condition) {
    console.log(`PASS  ${nom}`)
  } else {
    echecs += 1
    console.log(`FAIL  ${nom}${detail ? ` — ${detail}` : ''}`)
  }
}

function main(): void {
  const DEFAUT = '/fr/admin'

  verifier('absent => défaut', resoudreDestinationAdminInterne(undefined, 'fr') === DEFAUT)
  verifier('null => défaut', resoudreDestinationAdminInterne(null, 'fr') === DEFAUT)
  verifier('chaîne vide => défaut', resoudreDestinationAdminInterne('', 'fr') === DEFAUT)

  verifier('destination admin exacte acceptée', resoudreDestinationAdminInterne('/fr/admin', 'fr') === '/fr/admin')
  verifier('sous-chemin admin accepté (app)', resoudreDestinationAdminInterne('/fr/admin/app', 'fr') === '/fr/admin/app')
  verifier('sous-chemin admin accepté (mfr)', resoudreDestinationAdminInterne('/fr/admin/mfr', 'fr') === '/fr/admin/mfr')
  verifier(
    'sous-chemin admin profond accepté (futur espace Music)',
    resoudreDestinationAdminInterne('/fr/admin/music/actions', 'fr') === '/fr/admin/music/actions'
  )

  // ── Redirections ouvertes classiques — toutes rejetées ──────────
  verifier('URL absolue vers un autre domaine => défaut', resoudreDestinationAdminInterne('https://evil.com/fr/admin', 'fr') === DEFAUT)
  verifier('protocole-relatif (//evil.com) => défaut', resoudreDestinationAdminInterne('//evil.com/fr/admin', 'fr') === DEFAUT)
  verifier('schéma javascript: => défaut', resoudreDestinationAdminInterne('javascript:alert(1)', 'fr') === DEFAUT)
  verifier('backslash (contournement navigateur) => défaut', resoudreDestinationAdminInterne('/\\evil.com/fr/admin', 'fr') === DEFAUT)
  verifier('chemin ne commençant pas par / => défaut', resoudreDestinationAdminInterne('evil.com', 'fr') === DEFAUT)
  verifier('userinfo trompeur (https://admin@evil.com) => défaut', resoudreDestinationAdminInterne('https://admin@evil.com/fr/admin', 'fr') === DEFAUT)

  // ── Hors périmètre admin (même origine, mais pas interne à /admin) ──
  verifier('même origine mais hors /admin (/fr/dashboard) => défaut, pas une destination admin', resoudreDestinationAdminInterne('/fr/dashboard', 'fr') === DEFAUT)
  verifier(
    'préfixe textuel trompeur (/fr/administrateur-autre-chose) => défaut, jamais un simple startsWith',
    resoudreDestinationAdminInterne('/fr/administrateur-autre-chose', 'fr') === DEFAUT
  )
  verifier('autre locale (/en/admin alors que locale=fr) => défaut, jamais mélangé', resoudreDestinationAdminInterne('/en/admin', 'fr') === DEFAUT)

  // ── Query/fragment toujours éliminés, même sur une destination valide ──
  // (surface minimale : seul le chemin a été audité, jamais la query.)
  verifier(
    'query string toujours éliminée, même sur une destination valide',
    resoudreDestinationAdminInterne('/fr/admin/app?tab=users', 'fr') === '/fr/admin/app'
  )
  verifier(
    'fragment toujours éliminé, même sur une destination valide',
    resoudreDestinationAdminInterne('/fr/admin/app#section', 'fr') === '/fr/admin/app'
  )

  console.log(`\n${total - echecs}/${total} vérifications passées.`)
  if (echecs > 0) {
    console.log(`${echecs} ÉCHEC(S).`)
    process.exitCode = 1
  } else {
    console.log('Toutes les vérifications sont passées.')
  }
}

main()
