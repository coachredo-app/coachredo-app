// ============================================================
// Music V0 — appel serveur de la limitation de débit (MUSIC-LAUNCH-08)
// ============================================================
// RPC music_limite_debit_verifier (service_role, SECURITY DEFINER) : stockage partagé entre instances,
// comptage atomique en base. Toute erreur, réponse inattendue ou dépassement du délai → « indisponible »
// (fermeture sûre : aucune création de commande sans limitation).

import { DELAI_LIMITE_MS, FENETRE_COMMANDES_S, LIMITE_COMMANDES, type ResultatLimite } from '../limiteDebit'

type AppelRpc = (nom: string, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>

// Client service_role existant (même accès que creerCommande.ts), chargé seulement à l'appel.
const rpcParDefaut: AppelRpc = async (nom, params) => {
  const { createServiceClient } = await import('@/lib/supabase/server')
  return createServiceClient().rpc(nom, params)
}

export async function verifierLimiteCommande(
  adresse: string | null,
  options: { rpc?: AppelRpc; delaiMs?: number } = {},
): Promise<ResultatLimite> {
  const rpc: AppelRpc = options.rpc ?? rpcParDefaut
  const delai = options.delaiMs ?? DELAI_LIMITE_MS
  let minuteur: ReturnType<typeof setTimeout> | undefined
  try {
    const expiration = new Promise<'EXPIRE'>((resoudre) => { minuteur = setTimeout(() => resoudre('EXPIRE'), delai) })
    const r = await Promise.race([
      Promise.resolve(rpc('music_limite_debit_verifier', { p_adresse: adresse, p_limite: LIMITE_COMMANDES, p_fenetre_s: FENETRE_COMMANDES_S })),
      expiration,
    ])
    if (r === 'EXPIRE' || r.error) return { indisponible: true }
    const d = r.data as { autorise?: unknown; reessayer_dans?: unknown } | null
    if (d && d.autorise === true) return { autorise: true }
    if (d && d.autorise === false) {
      const n = typeof d.reessayer_dans === 'number' && Number.isFinite(d.reessayer_dans) ? Math.min(Math.max(Math.ceil(d.reessayer_dans), 1), FENETRE_COMMANDES_S) : FENETRE_COMMANDES_S
      return { autorise: false, reessayerDans: n }
    }
    return { indisponible: true }
  } catch {
    return { indisponible: true }
  } finally {
    if (minuteur) clearTimeout(minuteur)
  }
}
