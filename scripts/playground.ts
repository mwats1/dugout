import { build } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const path = (file: string) => fileURLToPath(new URL('../' + file, import.meta.url))
const output = await build({
  configFile: path('vite.config.ts'),
  publicDir: false,
  resolve: { alias: [{ find: /^\.\/connection\.ts$/, replacement: path('web/offline.ts') }] },
  build: {
    write: false,
    license: { fileName: 'licenses.md' },
    cssCodeSplit: false,
    lib: { entry: path('web/entry.tsx'), name: 'Dugout', formats: ['iife'] },
  },
  define: { 'process.env.NODE_ENV': '"production"' },
})
const bundle = Array.isArray(output) ? output[0] : output
if (!('output' in bundle)) throw new Error('Unexpected watch build.')
const files = bundle.output
const script = files.find((file) => file.type === 'chunk')
const asset = (suffix: string) => {
  const file = files.find((f) => f.fileName.endsWith(suffix))
  if (file?.type !== 'asset') throw new Error('Missing bundle asset ' + suffix)
  return String(file.source)
}
if (!script || script.type !== 'chunk' || script.code.includes('/api/watch'))
  throw new Error('Expected an offline client.')
const css = asset('.css')
if (/url\((?!['"]?data:)/.test(css)) throw new Error('Playground styles contain an external URL.')
const licenses = [asset('licenses.md')]
for (const font of [
  '@fontsource-variable/dm-sans',
  '@fontsource-variable/jetbrains-mono',
  '@fontsource/lobster',
]) {
  licenses.push(font + '\n' + (await readFile(path('node_modules/' + font + '/LICENSE'), 'utf8')))
}
const svg = await readFile(path('web/public/dugout.svg'))
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${svg.toString('base64')}">
<title>Dugout · Offline practice</title>
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<template id="third-party-licenses">${licenses.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</template>
<script>${script.code.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>`
await mkdir(path('artifacts'), { recursive: true })
const file = path('artifacts/Dugout.html')
await writeFile(file, html)
console.log(file + ' · ' + Math.round(Buffer.byteLength(html) / 1024) + ' KiB')
