// ============================================================
// Music Admin — limitation des tentatives de code TOTP (N7, ADMIN-02)
// ============================================================
// Réutilise la fonction SQL EXISTANTE music_limite_debit_verifier (migration
// 040, en Production) : fenêtre glissante exacte, partagée entre toutes les
// instances, clé hachée avec un sel en base. Aucune migration, aucun service
// nouveau. Clés propres à ce module (« mfa-totp:… »), sans collision possible
// avec les adresses IP de la prise de commande publique.
//
// Deux fenêtres, par administrateur (identifiant de compte) :
//   - 5 tentatives par 15 minutes ;
//   - 50 tentatives par 24 heures.
// Toute tentative compte (réussie ou non) : la fonction SQL enregistre chaque
// appel autorisé. Refus par défaut : erreur, exception ou réponse inattendue →
// tentative refusée (aucune vérification envoyée à Supabase Auth).
//
// LIMITE (documentée) : cette limitation protège le parcours de l'application.
// Un détenteur d'une session AAL1 valide pourrait appeler directement l'API
// Supabase Auth (/factors/{id}/verify) sans passer par ici ; seule la
// limitation de la plateforme s'applique alors (non relevée : N7 hébergé).

export type AppelRpc = (nom: string, params: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>

export type ResultatLimiteTotp = { autorise: true } | { autorise: false; reessayerDansS: number | null }

export const FENETRES_TOTP = Object.freeze([
  Object.freeze({ nom: '24h', limite: 50, fenetreS: 86_400 }),
  Object.freeze({ nom: '15m', limite: 5, fenetreS: 900 }),
])

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function creerLimiteTotp(appeler: AppelRpc) {
  return async function verifierLimiteTotp(userId: string): Promise<ResultatLimiteTotp> {
    if (typeof userId !== 'string' || !UUID.test(userId)) return { autorise: false, reessayerDansS: null }
    for (const f of FENETRES_TOTP) {
      let rep: { data: unknown; error: unknown }
      try {
        rep = await appeler('music_limite_debit_verifier', {
          p_adresse: `mfa-totp:${f.nom}:${userId.toLowerCase()}`,
          p_limite: f.limite,
          p_fenetre_s: f.fenetreS,
        })
      } catch {
        return { autorise: false, reessayerDansS: null }
      }
      if (rep.error) return { autorise: false, reessayerDansS: null }
      const d = rep.data as Record<string, unknown> | null
      if (!d || typeof d !== 'object' || typeof d.autorise !== 'boolean') return { autorise: false, reessayerDansS: null }
      if (!d.autorise) {
        const r = d.reessayer_dans
        return { autorise: false, reessayerDansS: typeof r === 'number' && Number.isInteger(r) && r > 0 ? r : null }
      }
    }
    return { autorise: true }
  }
}
