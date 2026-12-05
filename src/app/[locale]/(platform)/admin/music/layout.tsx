// ============================================================
// Music Admin Web V0 — cadre des pages /[locale]/admin/music/**
// ============================================================
// Garde côté serveur (ADMIN-02) : arrêt d'urgence MUSIC_ADMIN_WEB_ENABLED
// (absent → 404) puis garde AAL2 P3 de consultation. Chaque page refait la
// même vérification avant de lire des données.
import Link from 'next/link'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { exigerConsultation } from '@/lib/music/admin-v0/garde-pages'
import { RechercheCommande } from '@/components/music-admin-v0/Outils'
import { rechercherCommande } from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Admin Music', robots: { index: false, follow: false } }

export default async function AdminMusicLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params
  await exigerConsultation(locale, `/${locale}/admin/music`, null)
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-cr-border pb-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-cr-text-muted">
            <Link href={`/${locale}/admin`} className="hover:underline">Administration</Link> / CoachRedo Music
          </p>
          <h1 className="text-2xl font-bold text-cr-text">
            <Link href={`/${locale}/admin/music`} className="hover:underline">Admin Music</Link>
          </h1>
        </div>
        <RechercheCommande action={rechercherCommande} locale={locale} />
      </header>
      {children}
    </div>
  )
}
