let selected = '',
  origin = 'store',
  filter = 'all',
  sortBy = 'fresh',
  authNick = ''
const person = (id) => state.profiles.find((p) => p.id === id)
function avatar(p, cls = '') {
  return (
    '<span class="avatar ' +
    cls +
    ' frame' +
    (hub.people[p?.id]?.frame || 0) +
    '">' +
    (p?.avatar
      ? '<img src="data:image/jpeg;base64,' + esc(p.avatar) + '" alt="">'
      : esc((p?.name || 'O')[0].toUpperCase())) +
    '</span>'
  )
}
const date = (ms) =>
  new Date(ms).toLocaleDateString(language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
function auth() {
  const signup = tab === 'register'
  main.innerHTML =
    '<div class="login">' +
    art() +
    '<div class="loginbox"><div class="switch">' +
    btn('login', t('Login'), '', signup ? '' : 'selected') +
    btn('register', t('Register'), '', signup ? 'selected' : '') +
    '</div><h1>' +
    (signup ? t('Create account') : t('Sign in to Orbita')) +
    '</h1><div class="stack"><label>' +
    t('Username') +
    '<input autocomplete="username" id="nick" value="' +
    esc(authNick) +
    '" maxlength="24" placeholder="' +
    t('Your username') +
    '"></label><label>' +
    t('Password') +
    '<input type="password" id="password" autocomplete="' +
    (signup ? 'new' : 'current') +
    '-password" placeholder="' +
    t('At least 8 characters') +
    '"></label>' +
    (signup
      ? '<label>' +
        t('Confirm password') +
        '<input type="password" id="repeat" autocomplete="new-password" placeholder="' +
        t('Re-enter your password') +
        '"></label>'
      : '') +
    btn('auth', signup ? t('Create account') : t('Sign in'), 'right', 'wide') +
    '<div id="loginerror" class="error"></div></div></div></div>'
}
function artFor(g) {
  if (g?.cover)
    return (
      '<img class="art" src="data:image/jpeg;base64,' +
      esc(g.cover) +
      '" alt="">'
    )
  return illustration(artNumber(g))
}
function primary(g, featured = false) {
  if (job?.active && job.id === g.id)
    return `<button data-act="downloads">${t('Downloads')} <span class="percent">${Math.floor(job.ratio * 100)}%</span></button>`
  if (g.running) return '<button disabled>' + t('Running') + '</button>'
  if (!g.local)
    return btn(
      'confirm',
      t('Install') + (featured ? ' · ' + fmt(g.size) : ''),
      'download',
      'blue',
      g.id,
    )
  if (g.update && !state.error)
    return btn(
      'confirm',
      t('Update') + (featured ? ' · ~' + fmt(g.delta) : ''),
      'download',
      'blue',
      g.id,
    )
  return g.exe
    ? btn('play', t('Play'), 'play', 'green', g.id)
    : btn('folder', t('Open'), 'folder', 'green', g.id)
}
function tool(action, label, symbol, cls = '', id = '') {
  return `<button class="tool ${cls}" data-act="${action}" data-id="${esc(id)}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`
}
function star(g) {
  const on = hub.favorites.includes(g.id)
  return g.removed
    ? ''
    : tool(
        'favorite',
        on ? t('Remove from favorites') : t('Add to favorites'),
        'star',
        'star ' + (on ? 'lit' : ''),
        g.id,
      )
}
function showcase() {
  const games = state.games.filter((g) => !g.removed)
  slide = (slide + games.length) % Math.max(1, games.length)
  const g = games[slide]
  return `<section class="hero orbit ${g ? 'featured' : 'first'}">${sky(0)}
 ${g ? artFor(g) : ''}<div class="feature"><div class="kicker">${g ? (g.rev > 1 ? t('Latest update') : t('New in store')) : t('Store')} ${g ? ' &nbsp; / &nbsp; ' + esc(g.author) + ' · ' + esc(g.version) : ''}</div>
 <h1>${esc(g?.title || t('Share your first build'))}</h1>
 <p class="clip">${esc(g ? g.notes || g.desc || '' : t('Publish a game or project here so everyone in your group can download it.'))}</p>
 <div class="row">${g ? primary(g, true) + btn('game', t("What's new"), 'right', 'ghost', g.id) : btn('add', t('Add project'), 'plus')}</div></div>
 ${games.length > 1 ? `<div class="slider">${tool('prev', t('Previous'), 'back')} ${slide + 1} / ${games.length} ${tool('next', t('Next'), 'right')}</div>` : ''}</section>`
}
function strip(kind, title, sub) {
  return `<section class="hero orbit strip">${sky(kind)}<div class="feature"><h1>${title}</h1><p>${sub}</p></div></section>`
}
function renderBar() {
  document.body.classList.toggle('signed', state.active)
  $('nav').innerHTML = state.active
    ? ['store', 'library', 'players']
        .map((k, i) =>
          btn(
            k,
            [t('Store'), t('Library'), t('Players')][i],
            '',
            'nav ' +
              ((page === 'game' ? origin : page) === k ? 'selected' : ''),
          ),
        )
        .join('')
    : ''
  $('#user').innerHTML = state.active
    ? btn('add', t('Upload'), 'plus', 'ghost') +
      tool(
        'downloads',
        t('Downloads'),
        'download',
        job?.active || page === 'downloads' ? 'lit' : '',
      ) +
      (job?.active
        ? '<span class="percent">' + Math.floor(100 * job.ratio) + '%</span>'
        : '') +
      tool('inbox', t('Notifications'), 'bell', cache.unread ? 'unread' : '') +
      tool('settings', t('Settings'), 'settings') +
      '<button class="user" data-act="profile">' +
      avatar(person(state.uid)) +
      '<span class="username">' +
      esc(state.name || t('Profile')) +
      '</span><i class="dot ' +
      (state.error || prefs.invisible ? 'off' : '') +
      '"></i></button>'
    : ''
}
function render() {
  connect()
  document.body.dataset.page = page
  document.body.classList.toggle('still', !prefs.motion)
  requestAnimationFrame(() => {
    window.paintSky()
    paintTransfer()
  })
  renderBar()
  if (!state.active) {
    auth()
    return
  }
  let html = state.error
    ? '<div class="error">' +
      t('Store unavailable.') +
      ' ' +
      esc(message(state.error)) +
      ' ' +
      btn('refresh', t('Retry'), '', 'link') +
      btn('logout', t('Sign out'), '', 'link') +
      '</div>'
    : ''
  if (page === 'downloads') {
    main.innerHTML = html + downloads()
    return
  }
  if (page === 'game') {
    main.innerHTML = html + gameView(state.games.find((g) => g.id === selected))
    return
  }
  if (page === 'players') {
    main.innerHTML =
      html +
      strip(
        3,
        t('Players'),
        t('Online') +
          ' · ' +
          Object.values(hub.people).filter((p) => p.online).length,
      ) +
      '<div class="head"><h2>' +
      t('All players') +
      ' <span>' +
      state.profiles.length +
      '</span></h2>' +
      btn('refresh', t('Refresh'), 'refresh', 'ghost') +
      '</div><div class="players">' +
      state.profiles
        .map(
          (p) =>
            '<button class="person" data-act="profile" data-id="' +
            esc(p.id) +
            '">' +
            avatar(p, 'medium') +
            '<div><h3>' +
            esc(p.name) +
            '</h3>' +
            status(p.id) +
            '<small>' +
            t('Projects ·') +
            ' ' +
            state.games.filter((g) => !g.removed && g.owner === p.id).length +
            '</small></div>' +
            icon('right') +
            '</button>',
        )
        .join('') +
      '</div>'
    return
  }
  const lib = page === 'library',
    profile = page === 'profile'
  if (profile) {
    const p = person(selected) || person(state.uid),
      own = p?.id === state.uid
    if (!p) {
      main.innerHTML = html + btn('logout', t('Sign out'))
      return
    }
    html +=
      '<section class="profile theme' +
      (hub.people[p.id]?.theme || 0) +
      '">' +
      sky(4) +
      '<div class="profilebody">' +
      avatar(p, 'large') +
      '<div class="about"><h1>' +
      esc(p.name) +
      '</h1>' +
      status(p.id) +
      '<small>' +
      t('Member since') +
      ' ' +
      date(p.since) +
      '</small><p>' +
      esc(p.bio) +
      '</p></div><div class="stack">' +
      (own
        ? btn('modify', t('Edit profile'), '', 'ghost') +
          btn('logout', t('Sign out'), '', 'link')
        : btn('players', t('All players'), 'back', 'ghost')) +
      '</div></div></section>'
    if (own)
      html +=
        '<div class="stats"><div><b>' +
        state.games.filter((g) => !g.removed && g.mine).length +
        '</b> ' +
        t('Published') +
        '</div><div><b>' +
        state.games.filter((g) => g.local).length +
        '</b> ' +
        t('Installed') +
        '</div><div><b>' +
        fmt(state.used) +
        '</b> ' +
        t('of') +
        ' ' +
        fmt(state.capacity) +
        ' ' +
        t('used in shared storage') +
        '</div></div>'
    const history = historyFor(p.id)
    if (history)
      html +=
        '<div class="past"><h2>' +
        t('Recently played') +
        '</h2>' +
        history +
        '</div>'
  }
  if (!lib && !profile) {
    html += showcase()
    if (!state.games.some((g) => !g.removed)) {
      main.innerHTML = html
      return
    }
  } else if (lib)
    html += strip(
      1,
      t('Library'),
      t('Installed') +
        ' · ' +
        state.games.filter((g) => g.local).length +
        ' &nbsp; / &nbsp; ' +
        t('Favorites') +
        ' · ' +
        hub.favorites.filter((id) => state.games.some((g) => g.id === id))
          .length,
    )
  html +=
    '<div class="head"><h2>' +
    (profile
      ? t('Published projects')
      : lib
        ? t('My projects and games')
        : t('Catalog')) +
    '</h2><div class="row"><label class="search">' +
    icon('search') +
    '<input type="search" placeholder="' +
    t('Search by title') +
    '" id="q" value="' +
    esc(query) +
    '"></label><button aria-label="' +
    t('Check for updates') +
    '" title="' +
    t('Check for updates') +
    '" data-act="refresh" class="square">' +
    icon('refresh') +
    '</button></div></div>'
  const tabs = lib
    ? [
        ['all', t('All')],
        ['favorites', t('Favorites')],
        ['recent', t('Recently played')],
        ['updates', t('Updates')],
      ]
    : [
        ['all', t('All')],
        ['games', t('Games')],
        ['projects', t('Projects')],
        ['new', t('New releases')],
        ['releases', t('Updates')],
      ]
  html +=
    '<div class="filters"><div class="row">' +
    tabs
      .map(([k, label]) =>
        btn('filter', label, '', 'tab ' + (filter === k ? 'selected' : ''), k),
      )
      .join('') +
    '</div><select id="sort" aria-label="' +
    t('Sort by') +
    '"><option value="fresh">' +
    t('Newest first') +
    '</option><option value="name">' +
    t('Title A–Z') +
    '</option><option value="size">' +
    t('Largest first') +
    '</option></select></div><section id="games"></section>'
  main.innerHTML = html
  $('#q').oninput = (e) => {
    query = e.target.value
    cards()
  }
  $('#sort').value = sortBy
  $('#sort').onchange = (e) => {
    sortBy = e.target.value
    cards()
  }
  cards()
}
function cards() {
  const recent = hub.people[state.uid]?.stats || cache.log
  const games = state.games.filter(
    (g) =>
      (page === 'library' || !g.removed) &&
      (page === 'store' ||
        (page === 'profile'
          ? g.owner === selected
          : g.local || filter === 'favorites' || filter === 'recent')) &&
      (filter === 'all' ||
        (filter === 'favorites' && hub.favorites.includes(g.id)) ||
        (filter === 'recent' && recent[g.id]) ||
        (filter === 'new' && g.rev === 1) ||
        (filter === 'releases' && g.rev > 1) ||
        (filter === 'updates'
          ? g.update
          : filter === 'games'
            ? g.exe
            : filter === 'projects' && !g.exe)) &&
      g.title.toLowerCase().includes(query.trim().toLowerCase()),
  )
  if (sortBy === 'size') games.sort((a, b) => b.size - a.size)
  if (sortBy === 'name')
    games.sort((a, b) => a.title.localeCompare(b.title, language))
  if (filter === 'recent' && sortBy === 'fresh')
    games.sort((a, b) => recent[b.id].last - recent[a.id].last)
  $('#games').innerHTML = games.length
    ? '<div class="grid">' +
      games
        .map(
          (g, i) =>
            '<article style="--i:' +
            Math.min(i, 6) +
            '"><button class="poster" data-act="game" data-id="' +
            g.id +
            '">' +
            artFor(g) +
            '<span class="type">' +
            (g.removed ? t('Local copy') : g.exe ? t('Game') : t('Project')) +
            '</span></button>' +
            star(g) +
            '<div class="body"><button class="gtitle" data-act="game" data-id="' +
            g.id +
            '">' +
            esc(g.title) +
            '</button><small>' +
            esc(g.author) +
            ' · ' +
            esc(g.version) +
            '</small><div class="foot">' +
            primary(g) +
            '<span title="' +
            t('Disk space') +
            '">' +
            fmt(g.size) +
            '</span></div>' +
            (g.mine && !g.removed
              ? btn('edit', t('Release update'), 'up', 'link', g.id)
              : '') +
            '</div></article>',
        )
        .join('') +
      '</div>'
    : '<div class="empty"><h3>' +
      (query
        ? t('No matching titles')
        : filter === 'updates'
          ? t('All games are up to date')
          : page === 'library'
            ? t('Your library is empty')
            : filter === 'all'
              ? t('Published projects will appear here')
              : t('Nothing in this category yet')) +
      '</h3>' +
      (page === 'library' && !query
        ? btn('store', t('Browse store'), 'store', 'ghost')
        : '') +
      '</div>'
}
function installationInfo(g) {
  if (!g.local) return ''
  return `<section class="installation">
    <div class="row"><h3>${t('Install location')}</h3>
      ${g.path ? btn('copyPath', t('Copy path'), 'copy', 'link', g.id) : ''}
    </div>
    <code id="installPath">${esc(g.path || t('Folder not found.'))}</code>
    <div class="row">
      ${!g.removed ? btn('confirm', t('Verify files'), 'refresh', 'link', g.id) : ''}
      ${btn('askUninstall', t('Uninstall'), 'trash', 'link danger', g.id)}
    </div>
  </section>`
}
function downloadList(g) {
  if (g.removed) return ''
  const people = (g.downloaders || []).map(person).filter(Boolean)
  return `<section class="downloads"><h3>${t('Downloaded by')} <span>${people.length}</span></h3>
    ${
      people.length
        ? people
            .map(
              (p) =>
                `<button class="link" data-act="profile" data-id="${esc(p.id)}">${avatar(p)}<span>${esc(p.name)}</span></button>`,
            )
            .join('')
        : '<small>' + t('No downloads recorded yet.') + '</small>'
    }
  </section>`
}
function confirmRemoval(g, fromStore) {
  const label = fromStore ? t('Remove from store') : t('Uninstall')
  show(
    label,
    '<h3>' +
      esc(g.title) +
      '</h3><p>' +
      (fromStore
        ? t(
            'This permanently removes the project from the store for everyone. Installed copies and your original files will stay on disk.',
          )
        : t(
            'This deletes all files in the local installation, including saves inside it and previous versions. The store listing is unaffected.',
          )) +
      '</p>' +
      (!fromStore && g.path ? '<code>' + esc(g.path) + '</code>' : '') +
      '<div class="row confirmRemoval">' +
      btn('close', t('Cancel'), '', 'ghost') +
      btn(
        fromStore ? 'unpublish' : 'uninstall',
        label,
        'trash',
        'destructive',
        g.id,
      ) +
      '</div>',
  )
}
function gameView(g) {
  if (!g) return btn('store', t('Browse store'), 'back')
  return (
    '<div class="crumb">' +
    btn('back', t('Back'), 'back', 'link') +
    '<span>/</span>' +
    esc(g.title) +
    '</div><section class="banner">' +
    artFor(g) +
    '<div class="bannertext"><div class="kicker">' +
    (g.exe ? t('Windows game') : t('Project')) +
    '</div><h1>' +
    esc(g.title) +
    '</h1></div></section><div class="playbar"><div class="row">' +
    primary(g) +
    star(g) +
    (g.local && (g.exe || g.update)
      ? btn('folder', t('Folder'), 'folder', 'ghost', g.id)
      : '') +
    '</div><div><small>' +
    t('Disk space') +
    '</small><strong>' +
    fmt(g.size) +
    '</strong></div><div><small>' +
    t('Version') +
    '</small><strong>' +
    esc(g.version) +
    '</strong></div><div><small>' +
    t('Download size') +
    '</small><strong>' +
    fmt(g.delta) +
    '</strong></div></div><div class="spec"><div class="stack"><h2>' +
    t('About') +
    '</h2><p>' +
    esc(g.desc || t('The author has not added a description yet.')) +
    '</p>' +
    (g.notes
      ? '<h3>' +
        t('New in') +
        ' ' +
        esc(g.version) +
        '</h3><p>' +
        esc(g.notes) +
        '</p>'
      : '') +
    (g.update
      ? '<div class="note">' +
        t('Installed version') +
        ' ' +
        esc(g.local) +
        t('. Only changed files will be downloaded.') +
        '</div>'
      : '') +
    (g.removed
      ? '<div class="note">' +
        t('Removed from the store. You can still use your local copy.') +
        '</div>'
      : '') +
    installationInfo(g) +
    '</div><aside class="stack"><button class="person" data-act="profile" data-id="' +
    g.owner +
    '">' +
    avatar(person(g.owner)) +
    '<div><small>' +
    t('Author') +
    '</small><h3>' +
    esc(g.author) +
    '</h3></div>' +
    icon('right') +
    '</button><small>' +
    t('Updated ·') +
    ' ' +
    date(g.updated) +
    '<br>' +
    t('Files ·') +
    ' ' +
    g.count +
    '<br>' +
    esc(g.exe || t('Opens in File Explorer')) +
    '</small>' +
    (hub.people[state.uid]?.stats?.[g.id]
      ? `<small>${t('Launches')} · ${hub.people[state.uid].stats[g.id].count} · ${duration(hub.people[state.uid].stats[g.id].seconds)}</small>`
      : '') +
    downloadList(g) +
    (g.mine && !g.removed
      ? btn('edit', t('Release update'), 'up', 'ghost', g.id) +
        btn(
          'askUnpublish',
          t('Remove from store'),
          'trash',
          'link danger',
          g.id,
        )
      : '') +
    '</aside></div>' +
    discussion(g)
  )
}
function askInstall(g) {
  show(
    g.update
      ? t('Update available')
      : g.local
        ? t('File verification')
        : t('Installation'),
    '<h3>' +
      esc(g.title) +
      '</h3><p>' +
      esc(g.author) +
      ' · ' +
      esc(g.version) +
      ' · ' +
      fmt(g.size) +
      '</p>' +
      (g.notes ? '<p>' + esc(g.notes) + '</p>' : '') +
      '<div class="note">' +
      t('Only install builds from authors you trust.') +
      ' ' +
      t('Your username will appear in the download list after installation.') +
      ' ' +
      esc(
        g.exe
          ? t('Executable —') + ' ' + g.exe
          : t('This project opens in File Explorer.'),
      ) +
      '</div>' +
      btn(
        'install',
        g.update
          ? t('Update · ~') + fmt(g.delta)
          : g.local
            ? t('Verify and repair')
            : t('Install ·') + ' ' + fmt(g.size),
        'download',
        '',
        g.id,
      ),
  )
}
function move(next, id = '') {
  if (next === 'game' && page !== 'game') origin = page
  page = next
  selected = id
  filter = 'all'
  query = ''
  render()
  window.scrollTo(0, 0)
  if (next === 'game') syncHub().catch(error)
}
async function refresh(force = false, local = false) {
  if (refreshing && !force) return
  refreshing = true
  try {
    const s = await api(local ? 'local' : force ? 'state' : 'poll')
    if (force || JSON.stringify(s) !== JSON.stringify(state)) {
      if (!force && (modal.open || busy.open || $('#q')?.matches(':focus')))
        return
      state = s
      if (account === s.uid) checkReleases()
      render()
    }
  } finally {
    refreshing = false
  }
}
