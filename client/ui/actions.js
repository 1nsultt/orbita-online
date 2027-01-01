function editor(g) {
  draft = {
    id: g?.id || '',
    rev: g?.rev || 0,
    cover: g?.cover || '',
    art: g ? artNumber(g) : 1 + Math.floor(Math.random() * 6),
    mode: 'full',
    exe: g?.exe,
  }
  show(
    g ? t('Release update') : t('Add project'),
    '<div class="split"><label>' +
      t('Project name') +
      '<input id="title" maxlength="75" placeholder="' +
      t('Project title') +
      '" value="' +
      esc(g?.title) +
      '"></label><label>' +
      t('Version') +
      '<input id="version" maxlength="22" placeholder="' +
      (g ? t('Current') + ' ' + esc(g.version) : '1.0') +
      '" value="' +
      (g ? '' : '1.0') +
      '"></label></div>' +
      '<label>' +
      t('Description') +
      '<textarea id="desc" maxlength="1100" rows="2" placeholder="' +
      t('What is the project about? How do I use it?') +
      '">' +
      esc(g?.desc) +
      '</textarea></label>' +
      '<label class="coverpick">' +
      t('Cover image · optional') +
      '<span id="coverlabel">' +
      t('Choose image') +
      '</span><input type="file" id="cover" accept="image/jpeg,image/png,image/webp"></label><img class="cover" id="preview" hidden alt="">' +
      '<div id="artchoices">' +
      artChoices() +
      '</div>' +
      (g
        ? '<label>' +
          t('Release notes') +
          '<textarea id="notes" maxlength="1100" rows="2" placeholder="' +
          t('What should playtesters try?') +
          '"></textarea></label><div class="segment">' +
          btn('full', t('Full build'), '', 'sel') +
          btn('patch', t('Replace one file')) +
          '</div>'
        : '') +
      '<div id="choose" class="stack"></div>' +
      btn('publish', g ? t('Publish update') : t('Publish to store'), 'up'),
    true,
  )
  $('#cover').onchange = async (e) => {
    const f = e.target.files[0]
    if (!f) return
    try {
      if (
        !['image/png', 'image/jpeg', 'image/webp'].includes(f.type) ||
        f.size > 15000000
      )
        throw Error(t('Choose a PNG, JPEG or WebP image up to 15 MB.'))
      const b = await createImageBitmap(f),
        c = document.createElement('canvas')
      c.width = 760
      c.height = 346
      const scale = Math.max(760 / b.width, 346 / b.height)
      c.getContext('2d').drawImage(
        b,
        (760 - b.width * scale) / 2,
        (346 - b.height * scale) / 2,
        b.width * scale,
        b.height * scale,
      )
      b.close()
      const src = c.toDataURL('image/jpeg', 0.79)
      draft.cover = src.split(',')[1]
      $('#artchoices').innerHTML = artChoices()
      $('#preview').hidden = false
      $('#preview').src = src
      $('#coverlabel').textContent = f.name
    } catch (e) {
      error(e)
    }
  }
  mode('full')
}
function mode(k) {
  draft.mode = k
  draft.picked = false
  draft.paths = []
  for (const b of modal.querySelectorAll('.segment button'))
    b.classList.toggle('sel', b.dataset.act === k)
  $('#choose').innerHTML =
    '<div class="note">' +
    (k === 'full'
      ? t(
          'Choose a dedicated build folder. Everyone in your group can download its contents. Remove private documents, credentials and personal data first.',
        )
      : t('Choose a new file, then select the file it replaces.')) +
    '</div>' +
    btn(
      'pick',
      k === 'full' ? t('Choose build folder') : t('Choose file'),
      'folder',
      'ghost',
    ) +
    '<div id="summary" class="stack"></div>'
}
const options = (arr, sel) =>
  arr
    .map(
      (v) =>
        '<option ' +
        (sel === v ? 'selected' : '') +
        ' value="' +
        esc(v) +
        '">' +
        esc(v) +
        '</option>',
    )
    .join('')
async function pick() {
  const r = await wait(t('Select a build'), () =>
    api('pick', { mode: draft.mode }),
  )
  if (!r) return
  draft.picked = false
  if (draft.mode === 'patch') {
    const paths = await api('files', { id: draft.id }),
      matches = paths.filter(
        (p) => p.split('/').pop().toLowerCase() === r.file.toLowerCase(),
      )
    $('#summary').innerHTML =
      '<p>' +
      esc(r.file) +
      ' · ' +
      fmt(r.size) +
      '</p><label>' +
      t('File to replace') +
      '<select id="target"><option value="">' +
      t('Select a project file') +
      '</option>' +
      options(paths, matches.length === 1 ? matches[0] : '') +
      '</select></label>'
  } else {
    draft.paths = r.paths
    const exe = r.exes.includes(draft.exe)
      ? draft.exe
      : r.exes.find((p) => !p.includes('/') && !/crash|unins|setup/i.test(p)) ||
        r.exes[0] ||
        ''
    $('#summary').innerHTML =
      '<p>' +
      esc(r.folder) +
      '</p><details><summary>' +
      t('Files to publish ·') +
      ' ' +
      r.count +
      ' · ' +
      fmt(r.size) +
      '</summary><pre>' +
      esc(r.paths.join('\n')) +
      '</pre></details><label>' +
      t('Executable') +
      '<select id="exe">' +
      options(r.exes, exe) +
      '<option value="" ' +
      (!exe ? 'selected' : '') +
      '>' +
      t('Folder only · open in File Explorer') +
      '</option>' +
      '</select></label>'
    if (!$('#title').value)
      $('#title').value = exe
        ? exe.split('/').pop().slice(0, -4)
        : r.folder.split('\\').pop()
  }
  draft.picked = true
  $('#summary').scrollIntoView({ block: 'nearest' })
}
async function publish() {
  if (!$('#title').value.trim() || !$('#version').value.trim())
    throw Error(t('Enter a project title and version.'))
  if (!draft.picked) throw Error(t('Select a build or file to publish.'))
  if (draft.mode === 'patch' && !$('#target').value)
    throw Error(t('Choose a file to replace.'))
  const fields = Object.fromEntries(
    ['title', 'version', 'desc', 'notes', 'target', 'exe'].map((k) => [
      k,
      $('#' + k)?.value ?? '',
    ]),
  )
  const r = await wait(t('Preparing release'), () =>
    api('publish', { ...draft, ...fields }),
  )
  modal.close()
  await refresh(true, true)
  slide = 0
  move('store')
  toast(t('Published. Uploaded') + ' ' + fmt(r.bytes))
}
