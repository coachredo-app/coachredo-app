// ============================================================
// Music Admin Web V0 — résolution des modules pour les tests HORS LIGNE
// ============================================================
// Permet à Node (suppression native des types TypeScript) de charger les
// modules de src/ écrits pour Next : alias « @/ », imports sans extension,
// imports JSON sans attribut. Aucune dépendance, aucun réseau.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve as resoudreChemin, dirname } from 'node:path'

const RACINE = resoudreChemin(dirname(fileURLToPath(import.meta.url)), '../..')

function essayer(base) {
  for (const c of [base, base + '.ts', base + '.tsx', base + '/index.ts']) {
    if (existsSync(c) && statSync(c).isFile()) return c
  }
  return null
}

export async function resolve(specifier, context, next) {
  let base = null
  if (specifier.startsWith('@/')) base = resoudreChemin(RACINE, 'src', specifier.slice(2))
  else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    base = resoudreChemin(dirname(fileURLToPath(context.parentURL)), specifier)
  }
  if (base) {
    const f = essayer(base)
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true }
  }
  try {
    return await next(specifier, context)
  } catch (e) {
    // Paquets publiés sans champ « exports » (ex. next/headers) : essai avec « .js ».
    if (e?.code === 'ERR_MODULE_NOT_FOUND' && /^[a-z@][^:]*\/[^.]+$/.test(specifier)) return next(specifier + '.js', context)
    throw e
  }
}

// ADMIN-02B : composants .tsx (JSX) transpilés par le compilateur TypeScript du dépôt
// (jsx « react-jsx », comme tsconfig.json). Aucune dépendance nouvelle.
let ts = null
export async function load(url, context, next) {
  if (url.startsWith('file:') && url.endsWith('.tsx')) {
    ts ??= (await import('typescript')).default
    const source = readFileSync(fileURLToPath(url), 'utf8')
    const sortie = ts.transpileModule(source, { fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false } })
    return { format: 'module', source: sortie.outputText, shortCircuit: true }
  }
  if (url.startsWith('file:') && url.endsWith('.json')) {
    const source = 'export default ' + readFileSync(fileURLToPath(url), 'utf8') + ';'
    return { format: 'module', source, shortCircuit: true }
  }
  return next(url, context)
}
