import { community } from '../community.mjs'
import { get, put, del } from '@vercel/blob'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { gzipSync, gunzipSync } from 'node:zlib'
import edition from '../distribution.json' with { type: 'json' }
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3'
const sha = (data) => createHash('sha256').update(data).digest('hex')
const random = () => randomBytes(32).toString('hex')
const kdf = promisify(scrypt)
const valid = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)
const str = (x, n) => typeof x === 'string' && Buffer.byteLength(x) <= n
const test = (x, message = 'Invalid parameters.', status = 400) => {
  if (!x) throw Object.assign(Error(message), { status })
}
const size = 3 * 1024 * 1024
const bucket = process.env.R2_BUCKET
const s3 = bucket
  ? new S3Client({
      region: 'auto',
      endpoint: process.env.R2_ENDPOINT,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY,
        secretAccessKey: process.env.R2_SECRET_KEY,
      },
    })
  : null
const cap = s3 ? 9_000_000_000 : 900_000_000
const access = 'private'
const prefix = 'v2/'
const statePath = prefix + 'state.gz'
const opts = { access, useCache: false }
const buffer = async (s) => Buffer.from(await new Response(s).arrayBuffer())
let recent
async function read(cache) {
  if (cache && recent && Date.now() - recent.time < 35000) return recent
  const blob = await get(statePath, opts)
  if (!blob) return { data: { users: [], games: [], stamp: random() } }
  const data = JSON.parse(gunzipSync(await buffer(blob.stream)))
  recent = { data, etag: blob.blob.etag, time: Date.now() }
  return recent
}
async function save(state) {
  const bytes = gzipSync(JSON.stringify(state.data))
  test(
    bytes.length < 3400000,
    'The catalog is full. Use smaller covers or fewer files.',
  )
  recent = null
  try {
    const result = await put(statePath, bytes, {
      access,
      addRandomSuffix: false,
      allowOverwrite: !!state.etag,
      ...(state.etag ? { ifMatch: state.etag } : {}),
    })
    recent = { data: state.data, etag: result.etag, time: Date.now() }
  } catch (e) {
    if (e.name.includes('Precondition') || e.message.includes('exists'))
      test(false, 'Someone updated the store. Try again.', 409)
    throw e
  }
}
async function storeBlock(key, bytes) {
  if (s3)
    return s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes }),
    )
  return put(key, bytes, {
    access,
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/octet-stream',
  })
}
async function loadBlock(key) {
  if (s3)
    return Buffer.from(
      await (
        await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      ).Body.transformToByteArray(),
    )
  const obj = await get(key, { access })
  test(obj, 'Block not found. Retry the installation.', 404)
  return buffer(obj.stream)
}
async function cleanup(keys) {
  if (!keys.length) return
  if (s3) {
    for (let i = 0; i < keys.length; i += 500)
      await s3.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: keys.slice(i, i + 500).map((Key) => ({ Key })) },
        }),
      )
  } else await del(keys)
}
function blocks(games) {
  const out = new Map()
  for (const g of games)
    for (const f of g.files)
      for (const [hash, start, len] of f.parts)
        out.set(hash, Math.max(out.get(hash) || 0, start + len))
  return out
}
function validate(g) {
  test(
    g &&
      valid(g.id) &&
      str(g.title, 256) &&
      g.title.trim() &&
      str(g.description, 4096) &&
      str(g.notes, 4096) &&
      str(g.version, 80) &&
      g.version.trim() &&
      str(g.cover, 399999) &&
      /^[a-zA-Z0-9+/=]*$/.test(g.cover),
  )
  test(
    str(g.exe, 1024) &&
      Array.isArray(g.files) &&
      g.files.length > 0 &&
      g.files.length <= 100000 &&
      (!g.exe ||
        (/\.exe$/i.test(g.exe) && g.files.some((f) => f.path === g.exe))),
  )
  const names = new Set()
  for (const f of g.files) {
    test(
      str(f.path, 1024) &&
        [...f.path].length <= 240 &&
        f.path
          .split('/')
          .every(
            (p) =>
              p &&
              !/[. ]$|[\\:*?"<>|\x00-\x1f]|^(con|prn|aux|nul|com.|lpt.|conin\$|conout\$) *(\.|$)/i.test(
                p,
              ),
          ) &&
        !names.has(f.path.toUpperCase()),
      'Invalid filename',
    )
    names.add(f.path.toUpperCase())
    test(
      valid(f.sha) &&
        Number.isSafeInteger(f.size) &&
        f.size >= 0 &&
        Array.isArray(f.parts),
    )
    let total = 0
    for (const [hash, start, len] of f.parts) {
      test(
        valid(hash) &&
          Number.isSafeInteger(start) &&
          Number.isSafeInteger(len) &&
          start >= 0 &&
          len > 0 &&
          start + len <= size,
      )
      total += len
    }
    test(f.size === total, 'Invalid file size.')
  }
}
function catalog(d) {
  return {
    stamp: d.stamp,
    profiles: d.users.map(({ id, name, bio, avatar, since }) => ({
      id,
      name,
      bio,
      avatar,
      since,
    })),
    games: d.games,
    capacity: cap,
    used: [...blocks(d.games).values()].reduce((a, b) => a + b, 0),
  }
}
const burst = new Map()
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  try {
    if (req.method === 'GET') {
      if (req.query.op === 'stamp') {
        const { data } = await read(false)
        res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=50')
        return res.json({ stamp: data.stamp })
      }
      return res.json({ service: 'Orbita', version: 2 })
    }
    test(req.method === 'POST')
    const op = req.query.op
    const input = req.body || {}
    const auth = ['register', 'login'].includes(op)
    if (auth) {
      test(
        sha(req.headers['x-edition'] || '') === edition.hash,
        'Use the current Orbita build for this group.',
        403,
      )
      const ip = req.headers['x-real-ip'] || 'local'
      const now = Date.now()
      let hits = (burst.get(ip) || []).filter((t) => now - t < 60000)
      test(hits.length < 12, 'Too many attempts. Wait one minute.', 429)
      hits.push(now)
      burst.set(ip, hits)
    } else test(valid(req.headers['x-session']), 'Sign in to continue.', 401)
    const cached = ['block', 'download', 'poll'].includes(op)
    let state = await read(cached)
    if (!cached) state = structuredClone(state)
    let d = state.data
    if (auth) {
      const { name, password } = input
      test(
        str(name, 80) && /^[\p{L}\p{N}_-]{2,24}$/u.test(name),
        'Use 2–24 letters, digits, hyphens or underscores for your username.',
      )
      test(
        str(password, 160) && password.length >= 8,
        'Use at least 8 characters and at most 160 bytes for your password.',
      )
      let u = d.users.find((x) => x.name.toLowerCase() === name.toLowerCase())
      if (op === 'register') {
        test(!u, 'That username is taken.')
        test(d.users.length < 10, 'All 10 accounts are in use.')
        const salt = random()
        u = {
          id: random(),
          name,
          salt,
          pw: (await kdf(password, salt, 64)).toString('hex'),
          bio: '',
          avatar: '',
          since: Date.now(),
          tokens: [],
        }
        d.users.push(u)
        d.stamp = random()
      } else {
        const actual = await kdf(password, u?.salt || random(), 64)
        test(
          u && timingSafeEqual(actual, Buffer.from(u.pw, 'hex')),
          'Check your username and password.',
          401,
        )
      }
      const token = random()
      u.tokens = [
        { hash: sha(token), until: Date.now() + 30 * 86400000 },
        ...u.tokens.slice(0, 3),
      ]
      await save(state)
      return res.json({ id: u.id, token })
    }
    const hash = sha(req.headers['x-session'])
    const who = (d) =>
      d.users.find((x) =>
        x.tokens.some((t) => t.hash === hash && t.until > Date.now()),
      )
    let user = who(d)
    if (!user && cached) {
      d = (await read(false)).data
      user = who(d)
    }
    test(user, 'Your session has expired. Sign in again.', 401)
    if (op === 'hub') return res.json(await community(d, user.id, input))
    if (op === 'logout') {
      user.tokens = user.tokens.filter((t) => t.hash !== hash)
      await save(state)
      return res.json({})
    }
    if (op === 'profile') {
      test(
        str(input.bio, 800) &&
          str(input.avatar, 90000) &&
          /^[A-Za-z0-9+/=]*$/.test(input.avatar),
      )
      user.bio = input.bio
      user.avatar = input.avatar
      d.stamp = random()
      await save(state)
      return res.json({})
    }
    if (op === 'poll' || op === 'list') {
      if (input.stamp === d.stamp) return res.json({ same: true })
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Content-Encoding', 'gzip')
      return res.end(gzipSync(JSON.stringify(catalog(d))))
    }
    if (op === 'block') {
      const body = Buffer.from(input)
      test(
        body.length > 0 && body.length <= size && sha(body) === req.query.key,
        'Block verification failed.',
      )
      await storeBlock(prefix + 'data/' + req.query.key, body)
      return res.json({})
    }
    if (op === 'download') {
      test(valid(input.key) && Array.isArray(input.ranges))
      if (!blocks(d.games).has(input.key))
        test(
          blocks((await read(false)).data.games).has(input.key),
          'This file is no longer available. Refresh the store.',
          404,
        )
      const raw = await loadBlock(prefix + 'data/' + input.key)
      let total = 0
      const parts = input.ranges.map(([a, n]) => {
        total += n
        test(
          Number.isSafeInteger(a) &&
            Number.isSafeInteger(n) &&
            a >= 0 &&
            n > 0 &&
            a + n <= raw.length &&
            total <= size,
        )
        return raw.subarray(a, a + n)
      })
      res.setHeader('Content-Type', 'application/octet-stream')
      return res.end(Buffer.concat(parts))
    }
    if (op === 'installed' || op === 'unpublish') {
      test(valid(input.id))
      const game = d.games.find((g) => g.id === input.id)
      test(game, 'Game not found.', 404)
      if (op === 'installed') {
        // Only the authenticated user can report their own completed installation.
        game.downloaders ??= []
        if (!game.downloaders.includes(user.id)) {
          game.downloaders.push(user.id)
          d.stamp = random()
          await save(state)
        }
        return res.json({ downloaders: game.downloaders })
      }
      test(
        game.owner === user.id,
        'Only the author can remove this project.',
        403,
      )
      test(
        game.rev === input.rev,
        'This release has changed or belongs to another author.',
        409,
      )
      d.games = d.games.filter((g) => g.id !== game.id)
      // An old local installation must never be associated with a different author.
      d.retired ??= []
      d.retired.push(game.id)
      d.stamp = random()
      await save(state)
      const retained = blocks(d.games)
      const obsolete = [...blocks([game]).keys()]
        .filter((hash) => !retained.has(hash))
        .map((hash) => prefix + 'data/' + hash)
      await cleanup(obsolete).catch(() => {})
      return res.json({})
    }
    if (op === 'publish') {
      const g = input.game
      validate(g)
      const old = d.games.find((x) => x.id === g.id)
      test(
        !old || old.owner === user.id,
        'Only the author can update this build.',
        403,
      )
      test(
        (old?.rev || 0) + 1 === g.rev && old?.version !== g.version,
        'Check the version number and refresh the store.',
      )
      test(
        !d.retired?.includes(g.id),
        'This project was removed from the store.',
        409,
      )
      g.downloaders = old?.downloaders || []
      if (g.art !== undefined)
        test(Number.isInteger(g.art) && g.art >= 0 && g.art <= 6)
      g.owner = user.id
      g.author = user.name
      g.updated = Date.now()
      const before = blocks(d.games)
      d.games = [g, ...d.games.filter((x) => x.id !== g.id)]
      const next = blocks(d.games)
      test(
        [...next.values()].reduce((a, b) => a + b, 0) <= cap,
        'Insufficient storage space.',
      )
      d.stamp = random()
      await save(state)
      const obsolete = [...before.keys()]
        .filter((h) => !next.has(h))
        .map((h) => prefix + 'data/' + h)
      await cleanup(obsolete).catch(() => {})
      return res.json({})
    }
    test(false, 'Unknown operation.')
  } catch (e) {
    if (!e.status)
      console.error(
        'Orbit API',
        e.name,
        e.code || '',
        String(e.message).split('\n')[0].slice(0, 130),
      )
    return res.status(e.status || 500).json({
      error: e.status ? e.message : 'The server is temporarily unavailable.',
    })
  }
}
