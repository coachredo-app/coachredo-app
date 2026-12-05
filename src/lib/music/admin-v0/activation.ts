// ============================================================
// Music Admin Web V0 — arrêt d'urgence (D1)
// ============================================================
// Module pur. Le module n'est actif que si MUSIC_ADMIN_WEB_ENABLED vaut
// exactement « true ». Absente, vide ou toute autre valeur : inactif (404).

export function moduleActif(env: Record<string, string | undefined>): boolean {
  return env.MUSIC_ADMIN_WEB_ENABLED === 'true'
}
