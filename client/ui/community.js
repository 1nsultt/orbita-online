// An independent IPC worker handles these requests while the installer runs.
const defaults = {
  tray: true,
  sound: true,
  motion: true,
  newGames: true,
  updates: true,
  messages: true,
  completed: true,
  invisible: false,
  hideGame: false,
  hideStats: false,
  theme: 0,
  frame: 0,
}
let prefs = { ...defaults },
  hub = { people: {}, favorites: [] },
  account = '',
  cache,
  job,
  slide = 0
const starts = new Map()
const randomDevice = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
const system = (data = {}) =>
  window.ipc.postMessage(
    JSON.stringify({
      op: 'system',
      tray: prefs.tray,
      ru: language === 'ru',
      ...data,
    }),
  )
function saveCache() {
  try {
    localStorage.setItem('orbita.v2.' + account, JSON.stringify(cache))
  } catch {}
}
function connect() {
  const uid = state.active ? state.uid : ''
  if (uid === account) {
    if (!uid) system()
    return
  }
  account = uid
  job = null
  starts.clear()
  earlyEnds.clear()
  slide = 0
  hub = { people: {}, favorites: [] }
  cache = {
    client: randomDevice(),
    log: {},
    notices: [],
    unread: 0,
    seen: null,
  }
  try {
    Object.assign(cache, JSON.parse(localStorage.getItem('orbita.v2.' + uid)))
  } catch {}
  prefs = { ...defaults, ...cache.prefs }
  hub.favorites = cache.favorites || []
  system()
  if (uid) {
    saveCache()
    syncHub().catch(() => toast(t('Cloud sync unavailable. Retrying soon.')))
  }
}
function notification(type, g) {
  if (!prefs[type]) return
  const title = t(
    {
      newGames: 'New in store',
      updates: 'Update available',
      messages: 'New comment',
      completed: 'Download complete',
    }[type],
  )
  cache.notices.unshift({ type, id: g.id, name: g.title, at: Date.now() })
  cache.notices.length = Math.min(cache.notices.length, 40)
  cache.unread++
  saveCache()
  const notice = title + ' · ' + g.title
  if (window.inTray || document.hidden || !document.hasFocus())
    system({ notice, sound: prefs.sound })
  else {
    toast(notice)
    if (prefs.sound) {
      const ctx = new AudioContext()
      const tone = ctx.createOscillator(),
        gain = ctx.createGain()
      tone.frequency.value = 740
      gain.gain.value = 0.06
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.23)
      tone.connect(gain).connect(ctx.destination)
      tone.onended = () => ctx.close()
      tone.start()
      tone.stop(ctx.currentTime + 0.24)
    }
  }
  renderBar()
}
function checkReleases() {
  if (!account || !cache.seen || state.error) return
  for (const g of state.games.filter((g) => !g.removed)) {
    const old = cache.seen[g.id]
    if (!g.mine && (!old || old < g.rev))
      notification(old ? 'updates' : 'newGames', g)
    cache.seen[g.id] = g.rev
  }
  saveCache()
}
function activity() {
  return Object.values(cache.log)
    .sort((a, b) => b.last - a.last)
    .slice(0, 200)
    .map((r) => ({
      ...r,
      seconds:
        r.seconds +
        (starts.has(r.id)
          ? Math.max(0, Math.floor((Date.now() - starts.get(r.id)) / 1000))
          : 0),
    }))
}
async function syncHub(extra = {}) {
  if (!account) return
  const uid = account
  const payload = {
    client: cache.client,
    playing: [...starts.keys()].at(-1) || '',
    activity: activity(),
    thread: page === 'game' ? selected : null,
    ...extra,
  }
  const next = await api('hub', { uid, payload })
  if (uid !== account || extra.leave) return
  hub = next
  prefs = { ...defaults, ...next.prefs }
  cache.prefs = prefs
  cache.favorites = hub.favorites
  if (prefs.language && prefs.language !== language && !modal.open) {
    language = prefs.language
    try {
      localStorage.setItem('orbita.language', language)
    } catch {}
    syncLanguage()
  }
  system()
  if (!cache.seen && !state.error)
    cache.seen = Object.fromEntries(
      state.games.filter((g) => !g.removed).map((g) => [g.id, g.rev]),
    )
  for (const [id, c] of Object.entries(next.latest)) {
    const g = state.games.find((x) => x.id === id)
    if (
      cache.comments &&
      c.at > (cache.comments[id] || 0) &&
      c.author !== uid &&
      g &&
      (g.mine || g.local || hub.favorites.includes(id))
    )
      notification('messages', g)
  }
  checkReleases()
  cache.comments = Object.fromEntries(
    Object.entries(next.latest).map(([id, c]) => [id, c.at]),
  )
  saveCache()
  if (!$('#q')?.matches(':focus') || extra.favorite || extra.prefs) render()
  if (!job?.active && !busy.open && (state.error || next.stamp !== state.stamp))
    refresh().catch(error)
}
window.orbitaPulse = () =>
  syncHub().catch(() => {
    if (account && !job?.active && !busy.open) refresh().catch(() => {})
  })
window.orbitaExit = async () => {
  try {
    if (account) {
      for (const r of activity()) cache.log[r.id] = r
      starts.clear()
      saveCache()
      await syncHub({ leave: true })
    }
  } finally {
    system({ exit: true })
  }
}
function recordLaunch(g, playing) {
  const row = (cache.log[g.id] ??= { id: g.id, count: 0, seconds: 0, last: 0 })
  row.count++
  row.last = Date.now()
  if (playing) starts.set(g.id, row.last)
  saveCache()
  syncHub().catch(() => {})
}
window.gameEnded = ([uid, id, seconds]) => {
  if (account !== uid) return
  if (!starts.has(id)) {
    earlyEnds.set(id, seconds)
    return
  }
  cache.log[id].seconds += seconds
  starts.delete(id)
  saveCache()
  const g = state.games.find((g) => g.id === id)
  if (g) g.running = false
  render()
  syncHub().catch(() => {})
}
const earlyEnds = new Map()
function duration(seconds) {
  const m = Math.floor(seconds / 60)
  return (
    (m >= 60 ? Math.floor(m / 60) + t(' hr') + ' ' : '') +
    (m ? (m % 60) + t(' min') : seconds + t(' sec'))
  )
}
function status(id) {
  const p = hub.people[id],
    game = state.games.find((g) => g.id === p?.playing)
  return `<small class="presence ${p?.online ? 'live' : ''}">${p?.online ? (game ? t('Playing') + ' · ' + esc(game.title) : t('Online')) : t('Offline')}</small>`
}
function historyFor(id) {
  const rows = hub.people[id]?.stats
  if (!rows) return ''
  return Object.entries(rows)
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, 6)
    .map(([gid, row]) => {
      const g = state.games.find((g) => g.id === gid)
      return g
        ? `<button class="history" data-act="game" data-id="${gid}"><b>${esc(g.title)}</b><span>${row.count} × &nbsp; · &nbsp; ${duration(row.seconds)}</span></button>`
        : ''
    })
    .join('')
}
function looks() {
  return ['theme', 'frame']
    .map(
      (k) =>
        `<label>${k === 'theme' ? t('Profile background') : t('Avatar frame')}<select id="${k}">${['Orbit', 'Solar', 'Ice', 'Jade', 'Eclipse'].map((name, i) => `<option value="${i}" ${prefs[k] === i ? 'selected' : ''}>${t(name)}</option>`).join('')}</select></label>`,
    )
    .join('')
}
const switches = {
  tray: 'Close to system tray',
  motion: 'Animations',
  sound: 'Notification sounds',
  newGames: 'New projects',
  updates: 'Updates',
  messages: 'Comments',
  completed: 'Download complete',
  invisible: 'Appear offline',
  hideGame: 'Hide current game',
  hideStats: 'Hide playtime and history',
}
function settings() {
  show(
    t('Settings'),
    Object.entries(switches)
      .map(
        ([key, label]) =>
          (key === 'sound'
            ? `<h3>${t('Notifications')}</h3>`
            : key === 'invisible'
              ? `<h3>${t('Privacy')}</h3>`
              : '') +
          `<label class="switchrow">${t(label)}<input type="checkbox" id="pref-${key}" ${prefs[key] ? 'checked' : ''}></label>`,
      )
      .join('') + btn('preferences', t('Save')),
  )
}
function inbox() {
  cache.unread = 0
  saveCache()
  renderBar()
  show(
    t('Notifications'),
    cache.notices
      .map(
        (n) =>
          `<button class="history" data-act="notice" data-id="${esc(n.id)}"><b>${esc(n.name)}</b><span>${t({ newGames: 'New in store', updates: 'Update available', messages: 'New comment', completed: 'Download complete' }[n.type])} · ${date(n.at)}</span></button>`,
      )
      .join('') || t('No notifications yet'),
  )
}
function discussion(g) {
  if (g.removed) return ''
  return `<section class="discussion stack"><div class="head"><h2>${t('Comments')} · ${hub.counts?.[g.id] || 0}</h2>${btn('write', t('Add comment'), 'plus', 'ghost')}</div>${
    hub.thread === g.id
      ? hub.comments
          .slice()
          .reverse()
          .map(
            (c) =>
              `<div class="comment">${avatar(person(c.author))}<div><b>${esc(person(c.author)?.name)}</b> <small> · ${date(c.at)} · ${esc(c.version)} ${c.edited ? t('edited') : ''}</small><p>${esc(c.text)}</p></div><div>${c.author === account ? btn('write', t('Edit'), '', 'link', c.key) : ''}${g.mine || c.author === account ? btn('erase', t('Delete'), 'trash', 'link danger', c.key) : ''}</div></div>`,
          )
          .join('')
      : ''
  }</section>`
}
async function communityAction(op, id) {
  switch (op) {
    case 'settings':
      return settings()
    case 'inbox':
      return inbox()
    case 'notice':
      modal.close()
      if (!state.games.some((g) => g.id === id))
        return toast(t('Game not found.'))
      return move('game', id)
    case 'preferences':
      await wait(t('Saving profile'), () =>
        syncHub({
          prefs: Object.fromEntries(
            Object.keys(switches).map((k) => [k, $('#pref-' + k).checked]),
          ),
        }),
      )
      return modal.close()
    case 'favorite':
      return syncHub({ favorite: { id, on: !hub.favorites.includes(id) } })
    case 'write':
      return show(
        id ? t('Edit') : t('Add comment'),
        `<textarea id="comment" maxlength="800" rows="5">${esc(hub.comments?.find((c) => c.key === id)?.text)}</textarea>` +
          btn('post', t('Save'), '', '', id),
      )
    case 'erase':
      return show(
        t('Delete comment?'),
        btn('removeComment', t('Delete'), 'trash', '', id),
      )
    case 'post':
    case 'removeComment':
      await wait(t('Comments'), () =>
        syncHub({
          comment: {
            op: op === 'removeComment' ? 'remove' : id ? 'edit' : 'add',
            key: id,
            game: selected,
            text: $('#comment')?.value,
          },
        }),
      )
      return modal.close()
  }
}

function updateJob(label, done, total) {
  if (!job?.active) return
  const now = performance.now()
  if (label === 'Downloading') {
    job.speed = (done * 1000) / Math.max(1, now - job.start)
    job.remaining = total - done
  }
  job.ratio = total ? done / total : 0
  job.label = message(label)
  job.amount = ['Checking files', 'Verifying files'].includes(label)
    ? done + ' / ' + total
    : fmt(done) + ' / ' + fmt(total)
  paintTransfer()
}
function paintTransfer() {
  if (!job) return
  const percent = Math.floor(100 * job.ratio) + '%'
  for (const el of document.querySelectorAll('.percent'))
    el.textContent = percent
  if (!$('#transfer')) return
  $('#transfer').textContent = job.label + ' · ' + job.amount
  $('#meter').style.width = percent
  $('#rate').textContent =
    job.active && job.speed && job.remaining
      ? fmt(job.speed) +
        t('/s') +
        ' · ~' +
        duration(Math.ceil(job.remaining / job.speed)) +
        ' ' +
        t('left')
      : ''
  window.staticProgress()
}
function downloads() {
  const g = state.games.find((g) => g.id === job?.id)
  return `<section class="hero orbit">${sky(2)}<div class="feature"><div class="kicker">${t('Downloads')}</div><h1>${g ? esc(g.title) : t('No active downloads')}</h1>
 ${g ? `<div class="line"><i id="meter"></i></div><strong class="percent"></strong> <span id="transfer"></span><p id="rate"></p><div class="row">${job.active ? '' : primary(g)}${btn('game', t('View details'), 'right', 'ghost', g.id)}</div>` : btn('store', t('Browse store'), 'store')}</div></section>
 <div class="head"><h2>${t('Updates')}</h2>${btn('refresh', t('Refresh'), 'refresh', 'ghost')}</div>
 ${
   state.games
     .filter((x) => x.update)
     .map(
       (x) =>
         `<div class="history"><b>${esc(x.title)} · ~${fmt(x.delta)}</b>${primary(x)}</div>`,
     )
     .join('') || `<small>${t('All games are up to date')}</small>`
 }`
}
async function install(g) {
  modal.close()
  job = {
    id: g.id,
    start: performance.now(),
    active: true,
    ratio: 0,
    label: t('Preparing files'),
    amount: fmt(g.delta),
  }
  move('downloads')
  try {
    const r = await api('install', { id: g.id, rev: g.rev })
    job.active = false
    job.ratio = 1
    job.label = t('Download complete')
    job.amount = fmt(r.bytes)
    await refresh(true, true)
    notification('completed', g)
    if (r.reported === false)
      toast(t('Installed. Verify files later to sync your download.'))
  } catch (e) {
    job.active = false
    job.label = t('Download failed')
    render()
    throw e
  }
}
