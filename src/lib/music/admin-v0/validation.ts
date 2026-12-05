// ============================================================
// Music Admin Web V0 — validation des entrées (D1)
// ============================================================
// Module pur. Toute entrée venant du navigateur est validée ICI, avant tout
// appel SQL. Les limites reprennent les contraintes de la migration 020.

/** Référence de commande (D-058) : CRM- suivi de 5 chiffres. */
export const RE_REFERENCE = /^CRM-\d{5}$/
/** music_orders_ref_wave_longueur (020). */
export const MAX_REF_WAVE = 120
/** music_orders_motif_longueur (020). */
export const MAX_MOTIF = 500

// Caractères de contrôle (sauf aucun pour les champs sur une ligne).
const RE_CONTROLE = /[\u0000-\u001f\u007f]/

export function referenceValide(v: unknown): v is string {
  return typeof v === 'string' && RE_REFERENCE.test(v)
}

/** Normalise la référence saisie (espaces, minuscules) puis la valide ; null si invalide. */
export function normaliserReference(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const r = v.trim().toUpperCase()
  return RE_REFERENCE.test(r) ? r : null
}

/** Longueur en caractères (points de code), comme char_length côté PostgreSQL. */
export function longueur(t: string): number {
  return [...t].length
}

export type Verification = { ok: true; valeur: string } | { ok: false; code: string }

/** Référence Wave : obligatoire pour le web (le Terminal l'acceptait vide), une ligne, 120 caractères au plus. */
export function verifierRefWave(v: unknown): Verification {
  if (typeof v !== 'string') return { ok: false, code: 'REF_WAVE_REQUISE' }
  const t = v.trim()
  if (t === '') return { ok: false, code: 'REF_WAVE_REQUISE' }
  if (RE_CONTROLE.test(t)) return { ok: false, code: 'REF_WAVE_INVALIDE' }
  if (longueur(t) > MAX_REF_WAVE) return { ok: false, code: 'REF_WAVE_TROP_LONGUE' }
  return { ok: true, valeur: t }
}

/** Motif d'annulation : facultatif (null), une ligne ou plusieurs, 500 caractères au plus. */
export function verifierMotif(v: unknown): { ok: true; valeur: string | null } | { ok: false; code: string } {
  if (v === undefined || v === null) return { ok: true, valeur: null }
  if (typeof v !== 'string') return { ok: false, code: 'MOTIF_INVALIDE' }
  const t = v.replace(/\r\n?/g, '\n').trim()
  if (t === '') return { ok: true, valeur: null }
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(t)) return { ok: false, code: 'MOTIF_INVALIDE' }
  if (longueur(t) > MAX_MOTIF) return { ok: false, code: 'MOTIF_TROP_LONG' }
  return { ok: true, valeur: t }
}

/** Case de confirmation explicite (formulaire HTML : « on » ; ou booléen). */
export function confirmationCochee(v: unknown): boolean {
  return v === true || v === 'on' || v === 'true'
}
