// POST /api/music/commandes — seul point d'entrée public Music V0 (D-058).
// Création d'une commande depuis la landing https://www.coachredo.com.
// Limitation de débit (MUSIC-LAUNCH-08) : 5 requêtes / 600 s / adresse IP, compteur partagé et atomique en base
// (RPC music_limite_debit_verifier) ; 429 au-delà, 503 si le stockage est indisponible. Indépendante du domaine.

import { NextResponse } from 'next/server'
import { originesAutorisees } from '@/lib/music/cors'
import { traiterCreationCommande, type RequeteCreation } from '@/lib/music/creationCommande'
import { creerCommandeMusic } from '@/lib/music/server/creerCommande'
import { adresseClient } from '@/lib/music/limiteDebit'
import { verifierLimiteCommande } from '@/lib/music/server/limiteDebit'

export const dynamic = 'force-dynamic'

async function repondre(request: Request, corps: string) {
  const req: RequeteCreation = {
    methode: request.method,
    origine: request.headers.get('origin'),
    typeContenu: request.headers.get('content-type'),
    corps,
    adresse: adresseClient(request.headers),
  }
  const r = await traiterCreationCommande(req, {
    originesAutorisees: originesAutorisees(process.env.MUSIC_CORS_ORIGINS),
    creer: creerCommandeMusic,
    limiter: (adresse) => verifierLimiteCommande(adresse),
    // Codes techniques uniquement — jamais de donnée personnelle.
    journaliser: (code) => console.warn(code),
  })
  const enTetes = { ...r.enTetes, 'Cache-Control': 'no-store' }
  return r.corps === null
    ? new NextResponse(null, { status: r.statut, headers: enTetes })
    : NextResponse.json(r.corps, { status: r.statut, headers: enTetes })
}

export async function OPTIONS(request: Request) {
  return repondre(request, '')
}

export async function POST(request: Request) {
  let corps = ''
  try {
    corps = await request.text()
  } catch {
    corps = ''
  }
  return repondre(request, corps)
}
