// ============================================================
// Music Admin Web V0 — verrou contre les doubles soumissions (D2)
// ============================================================
// Module pur (horloge injectable). Une même opération sur une même commande
// ne peut pas être relancée tant que la précédente n'est pas terminée (ou que
// le délai de sécurité n'est pas écoulé). Complète, sans la remplacer, la
// protection côté navigateur (bouton désactivé) et les refus des fonctions SQL
// V0 (ex. paiement déjà confirmé → STATUT_INCOMPATIBLE).
// LIMITE : mémoire d'UN processus serveur. Sur plusieurs instances (production
// serverless), ce verrou ne s'applique qu'à l'instance qui reçoit la requête.

export const DUREE_VERROU_MS = 30_000

export class Verrous {
  private readonly pris = new Map<string, number>()
  private readonly maintenant: () => number
  private readonly duree: number
  constructor(maintenant: () => number = Date.now, duree: number = DUREE_VERROU_MS) {
    this.maintenant = maintenant
    this.duree = duree
  }

  /** true si le verrou est pris ; false si une opération identique est en cours. */
  prendre(cle: string): boolean {
    const t = this.maintenant()
    for (const [k, fin] of this.pris) if (fin <= t) this.pris.delete(k)
    if (this.pris.has(cle)) return false
    this.pris.set(cle, t + this.duree)
    return true
  }

  liberer(cle: string): void {
    this.pris.delete(cle)
  }

  /** Exécute `f` sous verrou ; renvoie `occupe()` si une opération identique est en cours. */
  async sous<T>(cle: string, f: () => Promise<T>, occupe: () => T): Promise<T> {
    if (!this.prendre(cle)) return occupe()
    try {
      return await f()
    } finally {
      this.liberer(cle)
    }
  }
}
