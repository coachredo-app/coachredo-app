#!/usr/bin/env node
// ============================================================
// Music Admin Web V0 — tests HORS LIGNE (D1)
// ============================================================
// Usage (racine du dépôt) : node scripts/music-admin-v0/executer-tests.mjs
// Aucun réseau, aucune base, aucune variable d'environnement réelle,
// aucune dépendance npm : Node ≥ 22.18 (suppression native des types).
import { register } from 'node:module'
import { run } from 'node:test'
import { spec } from 'node:test/reporters'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

register('./resolveur.mjs', import.meta.url)
const ICI = dirname(fileURLToPath(import.meta.url))
const fichiers = readdirSync(ICI).filter((f) => f.endsWith('.test.ts')).sort().map((f) => join(ICI, f))

let echecs = 0
const flux = run({ files: fichiers, isolation: 'none', concurrency: 1 })
flux.on('test:fail', () => { echecs++ })
flux.compose(spec).pipe(process.stdout)
flux.on('end', () => { process.exitCode = echecs ? 1 : 0 })
