// ============================================================
// GO4B (25/12) — aide partagée pour les tests comportementaux isolés de la
// garde de consultation (exigerConsultation, garde-pages.ts)
// ============================================================
// Chaque scénario doit être exécuté dans SON PROPRE processus Node, avant tout
// autre import de `@/lib/music/admin-v0/garde-pages` dans ce processus : une
// fois ce module importé (et donc son import de `./acces` résolu et mis en
// cache par le graphe ESM), un second `mock.module` sur le même spécificateur
// au sein du MÊME processus ne remplace plus de façon fiable la liaison déjà
// établie (constaté expérimentalement le 25/12 — limitation de l'API
// expérimentale `node:test` `mock.module`, pas un défaut du code applicatif).
// D'où l'isolation stricte par processus, un scénario par fichier.
import { mock } from 'node:test'

export type Decision =
  | { ok: true }
  | { ok: false; decision: { autorise: false; motif: string; reauthentificationTotp: boolean } }

export async function exigerAvecDecision(decision: Decision) {
  mock.module('@/lib/music/admin-v0/acces', {
    namedExports: {
      accesMusicAdmin: async () => (decision.ok ? { ok: true, client: {} } : decision),
      contexteDepuis: (client: unknown) => ({ client, base: undefined, journal: async () => {} }),
    },
  })
  const { exigerConsultation } = await import('@/lib/music/admin-v0/garde-pages')
  return exigerConsultation('fr', '/fr/admin/music', null)
}

export function digestDe(e: unknown): string {
  return (e as { digest?: string })?.digest ?? ''
}
