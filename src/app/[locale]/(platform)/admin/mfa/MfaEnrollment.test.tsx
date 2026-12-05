// ============================================================
// Tests OFFLINE — MfaEnrollment, affichage initial (APP-ADMIN-AAL2-01)
// ============================================================
// Même discipline que DeclencherAnalyseBouton.test.tsx (MFR) :
// `renderToStaticMarkup`, sans DOM/JSDOM, aucune nouvelle dépendance.
// Couvre uniquement le rendu INITIAL selon `etatInitial` — ni clic ni
// soumission ne sont simulés (`renderToStaticMarkup` ne distribue
// aucun événement) ; la logique des Server Actions elles-mêmes est
// hors périmètre de ce fichier (nécessite une session Supabase réelle,
// non simulable offline — voir le rapport de mission pour la limite
// explicite correspondante).

import { renderToStaticMarkup } from 'react-dom/server'
import { MfaEnrollment } from './MfaEnrollment'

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
  // 'INSCRIRE' — aucun facteur vérifié encore.
  {
    const html = renderToStaticMarkup(
      <MfaEnrollment destination="/fr/admin" etatInitial="INSCRIRE" factorIdExistant={null} />
    )
    verifier('INSCRIRE => bouton de configuration présent', html.includes('Configurer l'))
    verifier('INSCRIRE => jamais le champ de code affiché avant un premier clic', !html.includes('id="code-totp"'))
    verifier('INSCRIRE => jamais de QR code affiché avant un premier clic', !html.includes('<img'))
  }

  // 'VERIFIER' — facteur déjà vérifié (reprise de session AAL1 → AAL2).
  {
    const html = renderToStaticMarkup(
      <MfaEnrollment destination="/fr/admin/app" etatInitial="VERIFIER" factorIdExistant="facteur-fictif-1" />
    )
    verifier('VERIFIER => champ de code affiché directement, sans étape d\'inscription', html.includes('id="code-totp"'))
    verifier('VERIFIER => jamais le bouton de première configuration', !html.includes('Configurer l'))
    verifier('VERIFIER => jamais de QR code/secret affiché (déjà inscrit, rien à ré-afficher)', !html.includes('<img') && !html.includes('<code'))
  }

  // 'VERIFIER' annoncé mais sans factorId transmis (incohérence
  // défensive, ne devrait jamais survenir en usage normal) => retombe
  // sur le parcours d'inscription plutôt que d'afficher un champ de
  // code inexploitable sans identifiant de facteur.
  {
    const html = renderToStaticMarkup(
      <MfaEnrollment destination="/fr/admin" etatInitial="VERIFIER" factorIdExistant={null} />
    )
    verifier(
      'VERIFIER sans factorId => repli défensif sur INSCRIRE, jamais un champ de code orphelin',
      html.includes('Configurer l')
    )
  }

  console.log(`\n${total - echecs}/${total} vérifications passées.`)
  if (echecs > 0) {
    console.log(`${echecs} ÉCHEC(S).`)
    process.exitCode = 1
  } else {
    console.log('Toutes les vérifications sont passées.')
  }
}

main()
