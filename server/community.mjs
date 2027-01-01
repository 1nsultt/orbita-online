// Private group metadata is stored separately from build manifests.
import { get, put } from '@vercel/blob'
import { gzipSync, gunzipSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'

const path = 'v2/community.gz'
const options = { access: 'private', useCache: false }
const flags = [
  'invisible',
  'hideGame',
  'hideStats',
  'tray',
  'motion',
  'sound',
  'newGames',
  'updates',
  'messages',
  'completed',
]
const id = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const device = (value) =>
  typeof value === 'string' && /^[a-f0-9-]{32,36}$/.test(value)
const check = (ok, msg = 'Invalid parameters.', status = 400) => {
  if (!ok) throw Object.assign(Error(msg), { status })
}
const fresh = () => ({ prefs: {}, favorites: [], plays: {}, connections: {} })
function summary(user) {
  const stats = {}
  for (const machine of Object.values(user.plays)) {
    for (const [key, row] of Object.entries(machine)) {
      const s = (stats[key] ??= { count: 0, seconds: 0, last: 0 })
      s.count += row.count
      s.seconds += row.seconds
      s.last = Math.max(s.last, row.last)
    }
  }
  return stats
}
function apply(data, catalog, uid, input) {
  const now = Date.now(),
    games = new Map(catalog.games.map((g) => [g.id, g]))
  const user = (data.users[uid] ??= fresh())
  const { prefs, favorite, comment, client, activity, playing, leave } = input
  check(device(client))
  let dirty = false
  if (prefs) {
    for (const [k, v] of Object.entries(prefs)) {
      check(
        flags.includes(k)
          ? typeof v === 'boolean'
          : k === 'language'
            ? ['ru', 'en'].includes(v)
            : k === 'theme' || k === 'frame'
              ? Number.isInteger(v) && v >= 0 && v < 5
              : false,
      )
      user.prefs[k] = v
      dirty = true
    }
  }
  if (favorite) {
    check(id(favorite.id) && typeof favorite.on === 'boolean')
    check(!favorite.on || games.has(favorite.id), 'Game not found.', 404)
    user.favorites = user.favorites.filter((x) => x !== favorite.id)
    if (favorite.on) user.favorites.unshift(favorite.id)
    dirty = true
  }
  if (activity) {
    check(Array.isArray(activity) && activity.length <= 200)
    if (activity.length) {
      check(user.plays[client] || Object.keys(user.plays).length < 100)
      const log = (user.plays[client] ??= {})
      for (const row of activity) {
        check(id(row.id))
        if (!games.has(row.id)) continue
        for (const k of ['count', 'seconds', 'last'])
          check(Number.isSafeInteger(row[k]) && row[k] >= 0)
        check(
          row.last <= now + 86400000 && row.seconds <= 1e10 && row.count <= 1e8,
        )
        const s = (log[row.id] ??= { count: 0, seconds: 0, last: 0 })
        for (const k of ['count', 'seconds', 'last'])
          if (row[k] > s[k]) {
            s[k] = row[k]
            dirty = true
          }
      }
    }
  }
  if (comment) {
    const { op, game, key } = comment,
      g = games.get(game)
    check(g, 'Game not found.', 404)
    const list = (data.comments[game] ??= [])
    const current = list.find((x) => x.key === key)
    check(['add', 'edit', 'remove'].includes(op))
    if (op !== 'add') {
      check(current, 'Comment not found.', 404)
      check(
        current.author === uid || (op === 'remove' && g.owner === uid),
        'You cannot change this comment.',
        403,
      )
    }
    if (op === 'remove') list.splice(list.indexOf(current), 1)
    else {
      const body = typeof comment.text === 'string' ? comment.text.trim() : ''
      check(body.length > 0 && body.length <= 800, 'Use 1–800 characters.')
      if (op === 'edit') {
        current.text = body
        current.edited = now
      } else {
        check(list.length < 500, 'This discussion is full.')
        list.push({
          key: randomBytes(16).toString('hex'),
          author: uid,
          text: body,
          at: now,
          version: g.version,
        })
      }
    }
    dirty = true
  }
  const conn = user.connections
  for (const key of Object.keys(conn))
    if (conn[key].at < now - 240000) delete conn[key]
  const game = games.has(playing) ? playing : ''
  if (leave || user.prefs.invisible) {
    dirty ||= user.prefs.invisible
      ? Object.keys(conn).length > 0
      : !!conn[client]
    if (user.prefs.invisible) user.connections = {}
    else delete conn[client]
  } else if (
    !conn[client] ||
    conn[client].at < now - 155000 ||
    conn[client].game !== game
  ) {
    check(conn[client] || Object.keys(conn).length < 30)
    conn[client] = { at: now, game }
    dirty = true
  }
  const people = {}
  for (const { id: key } of catalog.users) {
    const other = data.users[key] || fresh()
    const active = Object.values(other.connections).filter(
      (c) => now - c.at < 240000,
    )
    const online = !!active.length && !other.prefs.invisible
    const visible =
      key === uid || (!other.prefs.hideStats && !other.prefs.invisible)
    const stats = visible ? summary(other) : null
    if (key !== uid && stats && other.prefs.hideGame) {
      for (const connection of active) delete stats[connection.game]
    }
    people[key] = {
      online,
      playing:
        online && !other.prefs.hideGame
          ? active.find((c) => games.has(c.game))?.game || ''
          : '',
      theme: other.prefs.theme ?? 0,
      frame: other.prefs.frame ?? 0,
      stats,
    }
  }
  const counts = {},
    latest = {}
  for (const [key, rows] of Object.entries(data.comments)) {
    if (!games.has(key)) continue
    counts[key] = rows.length
    if (rows.length)
      latest[key] = { at: rows.at(-1).at, author: rows.at(-1).author }
  }
  const thread = games.has(input.thread) ? input.thread : null
  return {
    dirty,
    response: {
      stamp: catalog.stamp,
      people,
      prefs: user.prefs,
      favorites: user.favorites,
      counts,
      latest,
      thread,
      comments: thread ? data.comments[thread] || [] : [],
    },
  }
}
export async function community(catalog, uid, input) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const blob = await get(path, options)
    const data = blob
      ? JSON.parse(
          gunzipSync(
            Buffer.from(await new Response(blob.stream).arrayBuffer()),
          ),
        )
      : { users: {}, comments: {} }
    const { dirty, response } = apply(data, catalog, uid, input)
    if (!dirty) return response
    const bytes = gzipSync(JSON.stringify(data))
    check(bytes.length < 3200000, 'Community storage is full.')
    try {
      await put(path, bytes, {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: !!blob,
        ...(blob ? { ifMatch: blob.blob.etag } : {}),
      })
      return response
    } catch (e) {
      if (
        !/precondition|already exists|conflict/i.test(e.name + ' ' + e.message)
      )
        throw e
    }
  }
  check(false, 'Someone updated the store. Try again.', 409)
}
