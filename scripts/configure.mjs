import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = name => fileURLToPath(new URL('../' + name, import.meta.url))
const origin = process.argv[2]
if (!origin) {
  console.error('Usage: node scripts/configure.mjs https://your-deployment.example')
  process.exit(1)
}
const url = new URL(origin)
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
  throw new Error('Provide the HTTPS origin only, without credentials, a path, or query parameters.')
}
const client = path('client/edition.txt')
const server = path('server/distribution.json')
const endpoint = path('client/endpoint.txt')
if (existsSync(server) && !existsSync(client)) {
  throw new Error('Restore the matching edition.txt from a private backup before configuring this checkout.')
}
const edition = existsSync(client) ? readFileSync(client, 'utf8').trim() : randomBytes(32).toString('hex')
if (!/^[0-9a-f]{64}$/.test(edition)) throw new Error('Invalid client/edition.txt')
const hash = createHash('sha256').update(edition).digest('hex')
if (existsSync(server) && JSON.parse(readFileSync(server, 'utf8')).hash !== hash) {
  throw new Error('Edition mismatch. No configuration was changed.')
}
if (!existsSync(client)) writeFileSync(client, edition, { flag: 'wx', mode: 0o600 })
if (!existsSync(server)) writeFileSync(server, JSON.stringify({ hash }) + '\n', { flag: 'wx' })
writeFileSync(endpoint, new URL('/api/orbit', url).href)
console.log('Configured the client endpoint and matching server edition. Keep the generated files private.')
