# Garde serveur Music Admin (AAL2 P3) — module autonome

GO isolé QG APP 5 (contrat v3 + addendum v3.1, 03/12/2026). **P3 non homologué. Module non branché** : aucune page, action, route ni RPC ne l'importe.

## Contenu (`src/lib/music/admin/garde/`)

| Fichier | Rôle |
|---|---|
| `contrat.ts` | Types, actions sensibles, motifs de refus, entrées et sorties |
| `configuration.ts` | `MUSIC_ADMIN_USER_ID` (UUID, source du rôle) et `MUSIC_AUTH_EMETTEUR` (égalité stricte avec `iss`) ; validation exacte |
| `garde.ts` | `evaluerGardeMusicAdmin(entree, deps)` : refus par défaut, décision gelée sans capacité |
| `verificationJwt.ts` | Vérification ES256 locale par WebCrypto avec le JWKS de l'émetteur, règles de compatibilité des clés, cache de 600 s, relecture forcée au plus 1 fois par 60 s, purge |
| `sessionServeur.ts` | Session active vérifiée par le serveur d'authentification (`GET /auth/v1/user`, clé publique, sans persistance ni renouvellement) |
| `journal.ts` | Journal expurgé : une ligne JSON par décision, 11 champs fermés |
| `verificationJwt.test.ts` | T06–T15, T31, T33 |
| `garde.test.ts` | T01–T05, T16–T30, T32 |

## Ordre des contrôles

1. Configuration.
2. Jeton présent.
3. Vérification locale ES256 : structure, `typ`, `crit`, `alg`, `kid`, signature, `exp`, `iat`, `nbf`.
4. Claims : `aud`, `iss`, `sub` et `session_id` (UUID), absence de `client_id` et de `scope`.
5. Session active selon le serveur.
6. Cohérence de l'utilisateur.
7. Rôle administrateur.
8. `aal2`.
9. Exactement une entrée TOTP de moins de 300 s (5 s de tolérance dans le futur).
10. Journal, puis décision. Un échec du journal sur une autorisation donne un refus.

## Exécution des tests (hors ligne)

Prérequis : Node ≥ 23.6 (suppression native des types TypeScript), `npm ci` effectué. Les imports relatifs du module sont sans extension (convention du dépôt). Pour les tests, un petit résolveur extérieur au dépôt ajoute `.ts` :

```js
// hooks.mjs
export async function resolve(s, c, next) {
  try { return await next(s, c) } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND' && /^\.\.?\//.test(s)) return next(s + '.ts', c)
    throw e
  }
}
// register.mjs
import { register } from 'node:module'
register(new URL('./hooks.mjs', import.meta.url))
```

```
node --no-warnings --import <chemin>/register.mjs src/lib/music/admin/garde/verificationJwt.test.ts
node --no-warnings --import <chemin>/register.mjs src/lib/music/admin/garde/garde.test.ts
```

Chaque fichier affiche `PASS`/`FAIL` par test, puis une ligne de synthèse `N/N PASS`. **L'absence de la ligne de synthèse vaut échec.**

## Limites connues

- Garanties de Supabase Auth hébergé non relevées : hook de jeton, révocation et sessions, limitation MFA, OAuth, paramètres TOTP et de session, retrait des clés.
- Le critère OAuth (`client_id`, `scope`) n'a pas d'effet discriminant démontré.
- Sur erreur réseau, la bibliothèque `auth-js` écrit l'erreur (`console.error`) dans les journaux, sans jeton.
- Le journal (journaux d'exécution Vercel) n'est ni durable ni immuable.
