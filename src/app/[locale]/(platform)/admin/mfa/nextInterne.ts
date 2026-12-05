// ============================================================
// /admin/mfa — validation stricte du paramètre `next` (APP-ADMIN-AAL2-01)
// ============================================================
// Fonction PURE, aucune dépendance réseau/serveur. Objet : empêcher
// toute redirection ouverte depuis `/{locale}/admin/mfa?next=...`.
// Contrairement à la validation déjà existante de
// `auth/callback/route.ts` (qui accepte tout chemin de MÊME ORIGINE),
// celle-ci est volontairement PLUS STRICTE : seule une destination
// RÉELLEMENT interne à l'espace admin (`/{locale}/admin` ou l'un de
// ses sous-chemins) est acceptée — `next` ne sert ici qu'à ramener un
// admin vers la page admin qu'il tentait d'atteindre avant d'être
// renvoyé compléter son MFA, jamais vers une destination arbitraire du
// site. Toute valeur non conforme retombe sur `/{locale}/admin`,
// jamais une exception.

export function resoudreDestinationAdminInterne(rawNext: string | null | undefined, locale: string): string {
  const base = `/${locale}/admin`

  if (!rawNext) return base

  // Rejet immédiat de toute forme susceptible de changer d'origine ou
  // de schéma avant même de tenter une résolution d'URL :
  // `//evil.com` (protocole-relatif), `\\evil.com` (certains
  // navigateurs normalisent `\` en `/`), tout schéma explicite
  // (`https:`, `javascript:`, ...). Un chemin interne légitime
  // commence toujours par un seul `/` suivi d'autre chose qu'un `/`.
  if (!rawNext.startsWith('/') || rawNext.startsWith('//') || rawNext.includes('\\')) {
    return base
  }

  try {
    // Origine fictive fixe : seule la cohérence relative de `rawNext`
    // avec CETTE origine nous intéresse (détecte une URL absolue vers
    // un autre hôte glissée dans le chemin) — jamais une vraie requête.
    const origineFictive = 'https://admin-interne.invalid'
    const url = new URL(rawNext, origineFictive)

    if (url.origin !== origineFictive) return base

    // Portée strictement admin : le chemin doit être `base` lui-même
    // ou un sous-chemin de `base` (jamais un simple préfixe textuel —
    // `/{locale}/administrateur-autre-chose` ne doit jamais passer).
    if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) {
      return base
    }

    // Chemin seul, jamais la query/fragment reconstruits depuis
    // `rawNext` (surface minimale, rien à réinjecter côté client).
    return url.pathname
  } catch {
    return base
  }
}
