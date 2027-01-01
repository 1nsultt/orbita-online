'use strict'
// Only UI copy is localized. Profile names, paths and release content are user data.
const ru = JSON.parse(document.getElementById('ru-messages').textContent)
const english = new Map(Object.entries(ru).map(([key, value]) => [value, key]))
let language = 'en'
try {
  if (localStorage.getItem('orbita.language') === 'ru') language = 'ru'
} catch {
  /* Storage can be disabled by the WebView host. */
}
const t = (key) => (language === 'ru' && Object.hasOwn(ru, key) ? ru[key] : key)

function message(raw) {
  // Older deployments return Russian text. Keep both API versions compatible.
  if (english.has(raw)) return language === 'ru' ? raw : english.get(raw)
  if (language === 'en') return raw
  if (Object.hasOwn(ru, raw)) return ru[raw]
  const status = /^Server response (\d+)\. Try again later\.$/.exec(raw)
  if (status)
    return t('Server response {code}. Try again later.').replace(
      '{code}',
      status[1],
    )
  // Preserve paths and OS-provided details appended to a localized error.
  const key = Object.keys(ru).find(
    (k) => raw.startsWith(k + ': ') || raw.startsWith(k + ' '),
  )
  return key ? ru[key] + raw.slice(key.length) : raw
}

function syncLanguage() {
  document.documentElement.lang = language
  document.querySelector('#languages').setAttribute('aria-label', t('Language'))
  for (const button of document.querySelectorAll('[data-language]')) {
    button.setAttribute(
      'aria-pressed',
      String(button.dataset.language === language),
    )
  }
  document.querySelector('#art').content.querySelector('img').alt = t(
    'Astronaut overlooking a ringed planet',
  )
}
function changeLanguage(next) {
  if (!state || next === language || busy.open || modal.open) return
  const values = ['nick', 'password', 'repeat'].map((id) => [
    id,
    document.getElementById(id)?.value,
  ])
  language = next
  if (state.active) syncHub({ prefs: { language } }).catch(error)
  try {
    localStorage.setItem('orbita.language', next)
  } catch {}
  syncLanguage()
  document.getElementById('toast').hidden = true
  render()
  for (const [id, value] of values) {
    const input = document.getElementById(id)
    if (input && value !== undefined) input.value = value
  }
}
syncLanguage()
document.getElementById('languages').addEventListener('click', (event) => {
  const button = event.target.closest('[data-language]')
  if (button) changeLanguage(button.dataset.language)
})

const $ = (s) => document.querySelector(s),
  main = $('main'),
  modal = $('#dialog'),
  busy = $('#wait')
let state,
  page = 'store',
  query = '',
  seq = 0,
  pending = new Map(),
  timer,
  refreshing = false,
  draft = {},
  tab = 'login'
const icons = {
  bell: 'M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3zm4 10h6a3 3 0 0 1-6 0',
  star: 'M12 1l3.3 7 7.7 1-5.6 5.3 1.4 7.7-6.8-3.7L5.2 22l1.4-7.7L1 9l7.7-1z',
  settings:
    'M10 1h4l1 3 2 1 3-1 2 4-2 2v4l2 2-2 4-3-1-2 1-1 3h-4l-1-3-2-1-3 1-2-4 2-2v-4L2 8l2-4 3 1 2-1zM8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  search:
    'M10 2a8 8 0 1 0 4.9 14.3l6 6 1.5-1.6-6-6A8 8 0 0 0 10 2M4 10a6 6 0 1 1 12 0 6 6 0 0 1-12 0',
  people:
    'M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M1 21v-2a8 6 0 0 1 16 0v2zM15 4a4 4 0 0 1 0 7 6 6 0 0 0 0-7M17 13q6 0 6 8h-4q1-6-2-8',
  back: 'M21 11H7l5-5-2-2-8 8 8 8 2-2-5-5h14z',
  library: 'M3 3h4v18H3zM9 3h4v18H9zM14 4l4-1 4 17-4 1z',
  store:
    'M4 3h16l3 7a3 3 0 0 1-5.5 1 3.2 3.2 0 0 1-5.5 0 3.2 3.2 0 0 1-5.5 0A3 3 0 0 1 1 10zm0 10h3v5h10v-5h3v8H4z',
  plus: 'M11 3h2v8h8v2h-8v8h-2v-8H3v-2h8z',
  play: 'M6 3v18l15-9z',
  download: 'M10.7 2h2.6v10L17 8l2 2-7 7-7-7 2-2 3.7 4zM3 17h2v3h14v-3h2v5H3z',
  up: 'M10.7 17h2.6V7l4 4 1.7-2-7-7-7 7 1.7 2 4-4zM3 17h2v3h14v-3h2v5H3z',
  close: 'M6 4l6 6 6-6 2 2-6 6 6 6-2 2-6-6-6 6-2-2 6-6-6-6z',
  right: 'M3 11h14l-5-5 2-2 8 8-8 8-2-2 5-5H3z',
  refresh: 'M20 4v7h-7l3-3a6.2 6.2 0 1 0 2 6h3a9 9 0 1 1-3-8z',
  folder: 'M2 5h8l2 2h10v13H2z',
  trash: 'M9 3h6l1 2h5v2H3V5h5zm-4 6h14l-1 12H6zm4 2v8h2v-8zm4 0v8h2v-8z',
  copy: 'M4 2h13v2H6v13H4zM8 6h13v16H8zM10 8v12h9V8z',
}
const icon = (k) =>
  k
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="' +
      icons[k] +
      '"/></svg>'
    : ''
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
function btn(op, label, ic = '', cls = '', id = '') {
  return (
    '<button type="button" data-act="' +
    op +
    '" data-id="' +
    esc(id) +
    '" class="' +
    cls +
    '" title="' +
    esc(label) +
    '">' +
    icon(ic) +
    esc(label) +
    '</button>'
  )
}
const art = () => $('#art').innerHTML
function fmt(x) {
  let i = 0
  while (x >= 1024 && i < 4) {
    i++
    x /= 1024
  }
  return (
    x.toLocaleString(language, { maximumFractionDigits: 1 }) +
    ' ' +
    [t('B'), t('KB'), t('MB'), t('GB'), t('TB')][i]
  )
}
function api(op, args = {}) {
  return new Promise((ok, bad) => {
    const n = ++seq
    pending.set(n, { ok, bad })
    window.ipc.postMessage(JSON.stringify({ ...args, op, n, language }))
  })
}
window.receive = ([n, val, err]) => {
  const p = pending.get(n)
  pending.delete(n)
  if (p) err ? p.bad(Error(message(err))) : p.ok(val)
}
window.progress = ([label, i, total]) => {
  if (job?.active) return updateJob(label, i, total)
  $('#task').textContent = message(label)
  $('progress').max = total || 1
  $('progress').value = i
  const f = ['Checking files', 'Verifying files'].includes(label) ? String : fmt
  $('#amount').textContent = f(i) + ' ' + t('of') + ' ' + f(total)
}
function toast(msg) {
  const toastElement = $('#toast')
  toastElement.hidden = false
  toastElement.textContent = msg
  clearTimeout(timer)
  timer = setTimeout(() => (toastElement.hidden = true), 4900)
}
function error(e) {
  if (modal.open) {
    $('#issues').textContent = e.message
    $('#issues').scrollIntoView({ block: 'nearest' })
  } else toast(e.message)
}
busy.oncancel = (e) => e.preventDefault()
async function wait(label, fn) {
  $('#task').textContent = label
  $('#amount').textContent = ''
  $('progress').removeAttribute('value')
  busy.showModal()
  try {
    return await fn()
  } finally {
    busy.close()
  }
}
function show(title, html, big = false) {
  modal.className = big ? 'big' : ''
  modal.innerHTML =
    '<div class="head"><h2>' +
    esc(title) +
    '</h2><button class="link" aria-label="' +
    t('Close') +
    '" data-act="close">' +
    icon('close') +
    '</button></div><div class="stack">' +
    html +
    '</div><div id="issues" class="error"></div>'
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
