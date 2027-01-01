let portrait = ''
function modify() {
  const p = person(state.uid)
  portrait = p.avatar
  show(
    t('Edit profile'),
    '<div id="portrait">' +
      avatar(p, 'medium') +
      '</div><label class="coverpick">' +
      t('Avatar') +
      '<span>' +
      t('Choose image') +
      '</span><input type="file" id="avatarfile" accept="image/jpeg,image/png,image/webp"></label><label>' +
      t('Bio') +
      '<textarea maxlength="220" id="bio" rows="4">' +
      esc(p.bio) +
      '</textarea></label>' +
      looks() +
      btn('save', t('Save')),
  )
  $('#avatarfile').onchange = async (e) => {
    const f = e.target.files[0]
    if (!f) return
    try {
      if (
        !['image/png', 'image/jpeg', 'image/webp'].includes(f.type) ||
        f.size > 12000000
      )
        throw Error(t('Choose a PNG, JPEG or WebP image up to 12 MB.'))
      const b = await createImageBitmap(f),
        c = document.createElement('canvas'),
        z = Math.max(192 / b.width, 192 / b.height)
      c.width = c.height = 192
      c.getContext('2d').drawImage(
        b,
        (192 - b.width * z) / 2,
        (192 - b.height * z) / 2,
        b.width * z,
        b.height * z,
      )
      b.close()
      portrait = c.toDataURL('image/jpeg', 0.82).split(',')[1]
      $('#portrait').innerHTML = avatar({ avatar: portrait }, 'medium')
    } catch (e) {
      error(e)
    }
  }
}
async function action(op, id) {
  const g = state?.games.find((x) => x.id === id)
  if ($('#issues')) $('#issues').textContent = ''
  if (
    job?.active &&
    [
      'install',
      'confirm',
      'edit',
      'add',
      'save',
      'uninstall',
      'unpublish',
      'play',
      'folder',
      'refresh',
      'logout',
    ].includes(op)
  )
    throw Error(t('Wait for the current download to finish.'))
  switch (op) {
    case 'art':
      draft.art = Number(id)
      draft.cover = ''
      $('#cover').value = ''
      $('#preview').hidden = true
      $('#coverlabel').textContent = t('Choose image')
      $('#artchoices').innerHTML = artChoices()
      return
    case 'prev':
    case 'next':
      slide += op === 'prev' ? -1 : 1
      return render()
    case 'downloads':
      return move('downloads')
    default:
      return communityAction(op, id)
    case 'login':
    case 'register':
      authNick = $('#nick').value
      tab = op
      auth()
      break
    case 'auth': {
      const name = $('#nick').value.trim(),
        password = $('#password').value
      if (!name || password.length < 8)
        throw Error(
          t('Enter your username and a password of at least 8 characters.'),
        )
      if (tab === 'register' && password !== $('#repeat').value)
        throw Error(t('Passwords do not match.'))
      state = await wait(
        tab === 'login' ? t('Signing in') : t('Creating account'),
        () => api(tab, { name, password }),
      )
      authNick = ''
      move('store')
      break
    }
    case 'logout':
      if (starts.size) throw Error(t('Close the game first.'))
      state = await wait(t('Signing out'), async () => {
        await syncHub({ leave: true }).catch(() => {})
        return api('logout')
      })
      tab = 'login'
      authNick = ''
      move('store')
      break
    case 'close':
      return modal.close()
    case 'library':
    case 'players':
    case 'store':
      return move(op)
    case 'profile':
      return move(op, id || state.uid)
    case 'modify':
      return modify()
    case 'save':
      state = await wait(t('Saving profile'), () =>
        api('profile', { bio: $('#bio').value, avatar: portrait }),
      )
      await wait(t('Saving profile'), () =>
        syncHub({
          prefs: {
            frame: Number($('#frame').value),
            theme: Number($('#theme').value),
          },
        }),
      )
      modal.close()
      render()
      break
    case 'game':
      return move('game', id)
    case 'back':
      return move(
        origin,
        origin === 'profile'
          ? state.games.find((x) => x.id === selected)?.owner
          : '',
      )
    case 'filter':
      filter = id
      render()
      break
    case 'refresh':
      await wait(t('Checking for updates'), () => refresh(true))
      if (!state.error) await syncHub()
      break
    case 'add':
      return editor()
    case 'edit':
      return editor(g)
    case 'patch':
    case 'full':
      return mode(op)
    case 'pick':
      return pick()
    case 'publish':
      return publish()
    case 'confirm':
      return askInstall(g)
    case 'install':
      return install(g)
    case 'play':
      await wait(t('Verifying executable'), () => api('play', { id }))
      recordLaunch(g, true)
      if (earlyEnds.has(id)) {
        window.gameEnded([account, id, earlyEnds.get(id)])
        earlyEnds.delete(id)
      }
      toast(t('Game launched'))
      await refresh(true, true)
      break
    case 'copyPath': {
      try {
        await navigator.clipboard.writeText(g.path)
      } catch {
        const range = document.createRange()
        range.selectNodeContents($('#installPath'))
        const selection = window.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        if (!document.execCommand('copy'))
          return toast(t('Press Ctrl+C to copy the selected path.'))
      }
      return toast(t('Path copied'))
    }
    case 'askUninstall':
    case 'askUnpublish':
      if (op === 'askUninstall' && g.running)
        throw Error(t('Close the game first.'))
      return confirmRemoval(g, op === 'askUnpublish')
    case 'uninstall':
    case 'unpublish': {
      const store = op === 'unpublish'
      state = await wait(
        store ? t('Removing from store') : t('Uninstalling'),
        () => api(op, { id, rev: g.rev }),
      )
      modal.close()
      move(store ? 'store' : 'library')
      toast(store ? t('Removed from store') : t('Uninstalled'))
      break
    }
    case 'folder':
      await api('folder', { id })
      if (!g.exe) recordLaunch(g, false)
      break
  }
}
function problem(e) {
  if ($('#loginerror')) $('#loginerror').textContent = e.message
  else error(e)
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]')
  if (b && !busy.open) action(b.dataset.act, b.dataset.id).catch(problem)
})
document.addEventListener('keydown', (e) => {
  if (
    e.key === 'Enter' &&
    !busy.open &&
    ['nick', 'password', 'repeat'].includes(e.target.id)
  )
    action('auth').catch(problem)
})
main.innerHTML = '<div class="empty">' + t('Loading…') + '</div>'
refresh(true).catch(error)
