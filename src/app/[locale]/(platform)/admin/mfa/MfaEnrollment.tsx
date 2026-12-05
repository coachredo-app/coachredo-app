'use client'

// ============================================================
// /admin/mfa — parcours d'inscription/vérification TOTP (client)
// (mission QG APP-ADMIN-AAL2-01)
// ============================================================
// Mince wrapper client, même discipline que `DeclencherAnalyseBouton.tsx`
// (MFR, Lot 4) : aucune logique de sécurité ici — chaque action réelle
// (inscription, vérification) est revérifiée intégralement côté
// serveur (`actions.ts`), ce composant ne fait que refléter son
// résultat. Le QR code et le secret affichés ici proviennent
// directement de la réponse serveur d'un seul appel d'inscription —
// jamais journalisés, jamais stockés ailleurs qu'en mémoire React
// pour la durée de cet écran.

import { useState, useTransition } from 'react'
import { demarrerInscriptionTotpAction, verifierCodeTotpAction } from './actions'

interface MfaEnrollmentProps {
  readonly destination: string
  readonly etatInitial: 'INSCRIRE' | 'VERIFIER'
  readonly factorIdExistant: string | null
}

type Phase =
  | { readonly type: 'INSCRIRE' }
  | { readonly type: 'SAISIR_CODE'; readonly factorId: string; readonly qrCode: string | null; readonly secret: string | null }

export function MfaEnrollment({ destination, etatInitial, factorIdExistant }: MfaEnrollmentProps) {
  const [phase, setPhase] = useState<Phase>(
    etatInitial === 'VERIFIER' && factorIdExistant
      ? { type: 'SAISIR_CODE', factorId: factorIdExistant, qrCode: null, secret: null }
      : { type: 'INSCRIRE' }
  )
  const [code, setCode] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function demarrerInscription() {
    setErreur(null)
    startTransition(async () => {
      const resultat = await demarrerInscriptionTotpAction()
      if (!resultat.ok) {
        setErreur(resultat.erreur)
        return
      }
      setPhase({ type: 'SAISIR_CODE', factorId: resultat.factorId, qrCode: resultat.qrCode, secret: resultat.secret })
    })
  }

  function confirmerCode(e: React.FormEvent) {
    e.preventDefault()
    if (phase.type !== 'SAISIR_CODE') return
    const factorId = phase.factorId
    setErreur(null)
    startTransition(async () => {
      const resultat = await verifierCodeTotpAction(factorId, code)
      if (!resultat.ok) {
        setErreur(resultat.erreur)
        setCode('')
        return
      }
      // Navigation complète (jamais `router.push`) : la session vient de
      // passer en AAL2 via des cookies posés par la Server Action — une
      // vraie requête serveur garantit que la page de destination (et
      // toute garde `requireAdminAal2()` qu'elle exécute) lit cet état
      // à jour immédiatement, sans dépendre du cache du routeur client.
      window.location.href = destination
    })
  }

  if (phase.type === 'INSCRIRE') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-cr-text-secondary">
          L&apos;accès administrateur nécessite une application d&apos;authentification (Google Authenticator, 1Password, Authy...) en plus de ta connexion habituelle.
        </p>
        <button
          type="button"
          onClick={demarrerInscription}
          disabled={isPending}
          className="px-5 py-2.5 rounded-lg bg-cr-accent text-white text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {isPending ? 'Préparation…' : 'Configurer l’authentification à deux facteurs'}
        </button>
        {erreur && <p className="text-sm text-error">{erreur}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {phase.qrCode && (
        <div className="space-y-3">
          <p className="text-sm text-cr-text-secondary">
            Scanne ce QR code avec ton application d&apos;authentification, ou saisis la clé manuellement.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={phase.qrCode} alt="QR code d'inscription TOTP" className="w-48 h-48" />
          {phase.secret && (
            <code className="block text-xs break-all bg-background rounded-lg border border-cr-border px-3 py-2 select-all">
              {phase.secret}
            </code>
          )}
        </div>
      )}

      <form onSubmit={confirmerCode} className="space-y-3">
        <div>
          <label htmlFor="code-totp" className="block text-sm font-medium text-cr-text mb-1.5">
            Code à 6 chiffres
          </label>
          <input
            id="code-totp"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))}
            className="w-full px-3.5 py-2.5 rounded-lg border border-cr-border bg-surface text-cr-text text-sm tracking-widest text-center focus:outline-none focus:border-cr-accent"
            placeholder="000000"
          />
        </div>
        <button
          type="submit"
          disabled={isPending || code.length !== 6}
          className="w-full py-2.5 px-4 rounded-lg font-semibold text-sm bg-cr-accent text-cr-text-inverse hover:bg-cr-accent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isPending ? 'Vérification…' : 'Confirmer'}
        </button>
        {erreur && <p className="text-sm text-error">{erreur}</p>}
      </form>
    </div>
  )
}
