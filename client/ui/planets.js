function sky(kind) {
  return `<canvas aria-hidden="true" class="sky" data-kind="${kind}" width="1040" height="340"></canvas>`
}
;(() => {
  let C, kind, online
  const tau = 2 * Math.PI,
    cos = Math.cos,
    sin = Math.sin,
    floor = Math.floor
  function layer(w, h) {
    let c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c.getContext('2d')
  }
  let seed = 1132
  function rand() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const samples = Float32Array.from({ length: 65536 }, rand)
  function noise(x, y) {
    let i = floor(x),
      j = floor(y),
      a = x - i,
      b = y - j
    a *= a * (3 - 2 * a)
    b *= b * (3 - 2 * b)
    let k = (i & 255) + ((j & 255) << 8),
      l = ((i + 1) & 255) + ((j & 255) << 8)
    return (
      (samples[k] * (1 - a) + samples[l] * a) * (1 - b) +
      (samples[(k + 256) & 65535] * (1 - a) + samples[(l + 256) & 65535] * a) *
        b
    )
  }
  function cloud(x, y) {
    return (
      noise(x, y) * 0.48 +
      noise(x * 2, y * 2) * 0.26 +
      noise(x * 4, y * 4) * 0.14 +
      noise(x * 8, y * 8) * 0.08 +
      noise(x * 16, y * 16) * 0.04
    )
  }
  function dot(c, x, y, r, color) {
    c.beginPath()
    c.arc(x, y, r, 0, tau)
    c.fillStyle = color
    c.fill()
  }
  function glow(c, x, y, r, color) {
    let g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    dot(c, x, y, r, g)
  }
  const R = 100,
    X = 1064,
    Y = 312,
    texture = layer(768, 240),
    pixels = texture.createImageData(768, 240)
  for (let x = 0; x < 768; x++)
    for (let y = 0; y < 240; y++) {
      let u = (x * tau) / 768,
        v = y / 240,
        k = (y * 768 + x) * 4
      let a = cloud(9 + 4 * cos(u), 16 + sin(u) * 3 + v * 8),
        b = cloud(a * 6 + 8 * cos(u), a * 5 + v * 15 + 6 * sin(u))
      let lat = v + (a - 0.5) * 0.14 + (b - 0.5) * 0.038
      let s =
        noise(4, lat * 32) * 0.38 +
        noise(5, lat * 96) * 0.21 +
        noise(6, lat * 210) * 0.16 +
        noise(7, lat * 500) * 0.12 +
        b * 0.13
      let bands = sin(lat * 32 + cos(u) * 0.25) * 0.16 + sin(lat * 58) * 0.09
      let n = (s - 0.47) * 1.94 + bands + 0.48 + rand() * 0.045
      pixels.data.set([158 + 145 * n, 54 + 157 * n, 41 + 119 * n * n, 255], k)
    }
  texture.putImageData(pixels, 0, 0)
  const globe = layer(2 * R, 2 * R),
    img = globe.createImageData(2 * R, 2 * R),
    idx = [],
    uv = [],
    light = [],
    rim = []
  for (let j = 0; j < 2 * R; j++)
    for (let i = 0; i < 2 * R; i++) {
      let x = (i - R) / R,
        y = (j - R) / R,
        z2 = 1 - x * x - y * y
      if (z2 < 0) continue
      let z = Math.sqrt(z2),
        a = Math.atan2(x, z),
        v = Math.asin(y)
      idx.push((j * R * 2 + i) * 4)
      uv.push(
        floor((a / tau + 0.5) * 768),
        Math.min(239, floor(240 * (v / Math.PI + 0.5))) * 768,
      )
      light.push(Math.pow(Math.max(0, -x * 0.55 - y * 0.81 + z * 0.15), 0.62))
      rim.push(Math.pow(1 - z, 3))
    }
  function paintPlanet(t, kind) {
    const off = floor(t * 10) % 768,
      data = img.data,
      tex = maps[kind]
    for (let i = 0; i < idx.length; i++) {
      let k = idx[i],
        p = (((uv[i * 2] + off) % 768) + uv[2 * i + 1]) * 4,
        l = light[i],
        w = rim[i]
      data[k] = 9 + tex[p] * (l + 0.02) + w * (40 + 136 * l)
      data[k + 1] = 14 + tex[p + 1] * (l + 0.02) + w * (84 + 91 * l)
      data[k + 2] = 30 + tex[p + 2] * (l + 0.03) + w * 146
      data[k + 3] = 255
    }
    globe.putImageData(img, 0, 0)
  }
  const rings = Array.from({ length: 220 }, () => [
    265 + rand() * 122,
    rand() * 0.55,
    rand() * 1.6 + 0.3,
  ])
  function ring(front) {
    for (const [r, a, width] of rings) {
      C.beginPath()
      C.ellipse(
        0,
        0,
        r,
        r * 0.236,
        0,
        front ? 0 : Math.PI,
        front ? Math.PI : tau,
      )
      C.strokeStyle =
        'rgba(' +
        (r < 318 ? '170,187,225,' : '255,197,149,') +
        (r > 313 && r < 332 ? 0.035 : a * (r > 378 ? 0.13 : 0.53)) +
        ')'
      C.lineWidth = width
      C.stroke()
    }
  }

  const maps = [pixels.data],
    colors = ['#ff9a60', '#74ceff', '#ff6460', '#59eaca', '#ce91ff']
  function createMap(h) {
    let a = new Uint8ClampedArray(768 * 240 * 4)
    for (let j = 0; j < 240; j++)
      for (let i = 0; i < 768; i++) {
        let u = (i / 768) * tau,
          v = j / 240,
          x = 6 * cos(u) + h * 21,
          y = 4 * sin(u) + 8 * v,
          k = (768 * j + i) * 4,
          n = cloud(x, y),
          m = cloud(x + n * 3, y + sin(u * 2) + n * 2 + 14 * v),
          f = cloud(x * 2, y * 3)
        let p = (m - 0.5) * 1.8 + 0.5 + rand() * 0.08,
          s = Math.max(0, 1 - 65 * Math.abs(n - 0.52))
        let c =
          h === 1
            ? [
                24 + 182 * p + 90 * s,
                97 + 133 * p + 90 * s,
                170 + 97 * p + 90 * s,
              ]
            : h === 2
              ? [
                  119 + 140 * p + 120 * s,
                  26 + 68 * p + 152 * s,
                  40 + 22 * f + 35 * s,
                ]
              : h === 3
                ? n + f * 0.23 > 0.63
                  ? [48 + 82 * p, 134 + p * 115, 89 + 98 * p]
                  : [20 + 22 * p, 64 + p * 84, 156 + 101 * p]
                : [84 + 124 * p, 50 + 76 * p, 125 + 120 * p]
        if (h === 3 && m > 0.6) c = c.map((q) => q + (m - 0.6) * 950)
        a.set(c, k)
      }
    maps[h] = a
  }
  let bg = layer(1800, 340)
  bg.fillStyle = '#080f1c'
  bg.fillRect(0, 0, 1800, 340)
  for (let i = 0; i < 950; i++)
    dot(
      bg,
      rand() * 1800,
      rand() * 340,
      rand() * 1.5,
      'rgba(181,213,253,' + rand() * 0.64 + ')',
    )
  const stars = Array.from({ length: 55 }, () => [
    rand() * 1800,
    rand() * 340,
    rand() * tau,
  ])
  function arc(r, a, b, color, width = 1.5) {
    C.beginPath()
    C.arc(0, 0, r, a, b)
    C.lineWidth = width
    C.strokeStyle = color
    C.stroke()
  }
  function draw(t) {
    C.drawImage(bg.canvas, 0, 0)
    for (const [x, y, a] of stars) {
      C.globalAlpha = 0.6 + 0.36 * sin(t + a)
      glow(C, x, y, 8, '#729adeaa')
      dot(C, x, y, 1.9, '#daeaff')
    }
    C.globalAlpha = 1
    {
      let h = kind
      if (!maps[h]) createMap(h)
      C.save()
      C.translate(760, 172)
      C.scale(1.06, 1.06)
      C.rotate([-0.41, 0.36, -0.21, 0.18, -0.51][h])
      let col = colors[h]
      glow(C, -28, -27, 162, col + '70')
      if (h === 0) {
        C.save()
        C.scale(0.63, 0.63)
        ring(false)
        C.restore()
      }
      paintPlanet(t * (1 + 0.16 * h), h)
      C.drawImage(globe.canvas, -100, -100)
      if (h === 0) {
        C.save()
        C.scale(0.63, 0.63)
        ring(true)
        C.restore()
        let a = t * 0.35 + 2.8
        arc(137, 0, tau, '#ffb4825a')
        dot(C, 137 * cos(a), 137 * sin(a), 6, '#ffe0c1')
      }
      if (h === 1) {
        for (let i = 0; i < 3; i++) {
          let a = t * 0.31 + i * 1.37 + 1.4
          let x = 79 * cos(a),
            y = 79 * sin(a)
          glow(C, x, y, 33, '#77ddffbd')
          dot(C, x, y, 2.8, '#edffff')
          arc(108 + i * 9, a - 0.54, a + 0.55, '#74ceff99', 2.5)
        }
      }
      if (h === 2) {
        let a = -1.36 + (job?.ratio || 0) * tau
        arc(131, -1.36, -1.36 + tau, '#ffffff42', 3)
        arc(131, -1.36, a, col, 5)
        C.rotate(a)
        C.translate(131, 0)
        glow(C, 0, -11, 29, '#ff695dad')
        C.fillStyle = '#fff8df'
        C.fill(new Path2D('M0 21L-12 -11L0 -6L12 -11Z'))
      }
      if (h === 3) {
        arc(133, 0, tau, '#79e6ee64')
        for (let i = 0; i < online; i++) {
          let a = t * 0.17 + (tau * i) / online + 0.35
          let x = 133 * cos(a),
            y = 133 * sin(a)
          glow(C, x, y, 24, col + '92')
          dot(C, x, y, 7, col)
          arcAt(x, y, 11 + 5 * sin(t * 1.7 + i), col + '9c')
        }
      }
      if (h === 4) {
        C.save()
        C.beginPath()
        C.arc(0, 0, 99, 0, tau)
        C.clip()
        C.globalCompositeOperation = 'lighter'
        for (let i = -100; i < 100; i++) {
          let y =
            -32 +
            19 * sin(i * 0.038 + t) +
            8 * cos(i * 0.084 - t * 0.8) -
            i * i * 0.002
          let g = C.createLinearGradient(i, y - 45, i, y + 7)
          g.addColorStop(0, '#8759ff00')
          g.addColorStop(0.77, '#c76eff68')
          g.addColorStop(0.88, '#72ffd8af')
          g.addColorStop(1, '#55ffdd00')
          C.fillStyle = g
          C.fillRect(i, y - 45, 1, 52)
        }
        C.restore()
        arc(115, -0.9, 2.4, '#d799ffc9')
        arc(121, 0.1, 1.9, '#c5a0ff70')
      }
      C.restore()
    }
  }
  function arcAt(x, y, r, color) {
    C.save()
    C.translate(x, y)
    arc(r, 0, tau, color)
    C.restore()
  }

  let frame,
    last = 0,
    time = 0,
    visible = false
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  function loop(ms) {
    cancelAnimationFrame(frame)
    if (!C?.canvas.isConnected || !visible || window.inTray || document.hidden)
      return
    const animate = prefs.motion && !reduced.matches
    if (ms - last >= 50 || !ms) {
      if (animate && ms) time += Math.min(ms - last, 80) / 1000
      last = ms || 0
      draw(time)
    }
    if (animate) frame = requestAnimationFrame(loop)
  }
  const visibility = new IntersectionObserver(([entry]) => {
    if (entry.target === C?.canvas) {
      visible = entry.isIntersecting
      loop(0)
    }
  })
  window.paintSky = () => {
    const canvas = document.querySelector('.sky')
    visibility.disconnect()
    C = canvas?.getContext('2d')
    if (!C) return
    kind = Number(canvas.dataset.kind)
    online = Object.entries(hub.people).filter(
      ([id, p]) => id !== state.uid && p.online,
    ).length
    visible = true
    visibility.observe(canvas)
    loop(0)
  }
  window.setTrayVisibility = (hidden) => {
    window.inTray = hidden
    loop(0)
  }
  document.addEventListener('visibilitychange', () => loop(0))
  reduced.addEventListener('change', () => loop(0))
  window.staticProgress = () => {
    if (!prefs.motion || reduced.matches) loop(0)
  }
})()
const landscapes = [
  '<svg viewBox="0 0 286 132" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="sky0" x2="0" y2="1"><stop stop-color="#af3c5d"/><stop offset=".72" stop-color="#ffae54"/></linearGradient></defs><path fill="url(#sky0)" d="M0 0h286v132H0z"/><circle cx="173" cy="61" r="42" fill="#ffe3a2"/><path fill="#d36849" d="M0 60h53l15 17 32 2 6-15 22 1 9 18 49 1 9-26 21-2 9 14 61-2v64H0z"/><path fill="#a03a39" d="M0 6l49 8 7 14 24 2 7 42 34 19 44 10 64-27 5-27 39-8 13-3v96H0z"/><path fill="#532637" d="M0 19l32 10 3 23 21 9 6 30 72 22 20 19H0zm286 8-26 18-7 35-24 6-8 12-46 13-25 21h136z"/><path fill="#fa9263" d="M145 132l25-12-28-8 19-13-10 12 32 10-17 11z"/><path fill="#341d33" d="M0 132V79l29 17 73 19 24 17zm286 0V81l-33 25-62 26zM113 109l3-9 4-1 2 5 2 7-5-3-1 7h-2l-1-8z"/></svg>',
  '<svg viewBox="0 0 286 132" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="sky1" x2="0" y2="1"><stop stop-color="#13324f"/><stop offset=".72" stop-color="#56d8ca"/></linearGradient></defs><path fill="url(#sky1)" d="M0 0h286v132H0z"/><circle cx="160" cy="53" r="34" fill="#bffff4"/><circle fill="#edfffd" cx="0" cy="15" r="0.4"/><circle fill="#edfffd" cx="31" cy="32" r="0.64"/><circle fill="#edfffd" cx="62" cy="49" r="0.88"/><circle fill="#edfffd" cx="93" cy="4" r="0.4"/><circle fill="#edfffd" cx="124" cy="21" r="0.64"/><circle fill="#edfffd" cx="155" cy="38" r="0.88"/><circle fill="#edfffd" cx="186" cy="55" r="0.4"/><circle fill="#edfffd" cx="217" cy="10" r="0.64"/><circle fill="#edfffd" cx="248" cy="27" r="0.88"/><circle fill="#edfffd" cx="279" cy="44" r="0.4"/><circle fill="#edfffd" cx="24" cy="61" r="0.64"/><circle fill="#edfffd" cx="55" cy="16" r="0.88"/><circle fill="#edfffd" cx="86" cy="33" r="0.4"/><circle fill="#edfffd" cx="117" cy="50" r="0.64"/><circle fill="#edfffd" cx="148" cy="5" r="0.88"/><circle fill="#edfffd" cx="179" cy="22" r="0.4"/><circle fill="#edfffd" cx="210" cy="39" r="0.64"/><circle fill="#edfffd" cx="241" cy="56" r="0.88"/><circle fill="#edfffd" cx="272" cy="11" r="0.4"/><circle fill="#edfffd" cx="17" cy="28" r="0.64"/><circle fill="#edfffd" cx="48" cy="45" r="0.88"/><circle fill="#edfffd" cx="79" cy="0" r="0.4"/><circle fill="#edfffd" cx="110" cy="17" r="0.64"/><circle fill="#edfffd" cx="141" cy="34" r="0.88"/><circle fill="#edfffd" cx="172" cy="51" r="0.4"/><circle fill="#edfffd" cx="203" cy="6" r="0.64"/><circle fill="#edfffd" cx="234" cy="23" r="0.88"/><circle fill="#edfffd" cx="265" cy="40" r="0.4"/><circle fill="#edfffd" cx="10" cy="57" r="0.64"/><circle fill="#edfffd" cx="41" cy="12" r="0.88"/><circle fill="#edfffd" cx="72" cy="29" r="0.4"/><circle fill="#edfffd" cx="103" cy="46" r="0.64"/><circle fill="#edfffd" cx="134" cy="1" r="0.88"/><circle fill="#edfffd" cx="165" cy="18" r="0.4"/><circle fill="#edfffd" cx="196" cy="35" r="0.64"/><circle fill="#edfffd" cx="227" cy="52" r="0.88"/><circle fill="#edfffd" cx="258" cy="7" r="0.4"/><circle fill="#edfffd" cx="3" cy="24" r="0.64"/><circle fill="#edfffd" cx="34" cy="41" r="0.88"/><circle fill="#edfffd" cx="65" cy="58" r="0.4"/><circle fill="#edfffd" cx="96" cy="13" r="0.64"/><circle fill="#edfffd" cx="127" cy="30" r="0.88"/><circle fill="#edfffd" cx="158" cy="47" r="0.4"/><circle fill="#edfffd" cx="189" cy="2" r="0.64"/><circle fill="#edfffd" cx="220" cy="19" r="0.88"/><path fill="#287289" d="M0 90l20-39 22 5 11 14 22-5 16 17 34 3 104-18 17-8 40 18v55H0z"/><path fill="#075173" d="M0 87h286v45H0z"/><path fill="#82f5df" d="M128 87h64l-30 2 19 2-40 2 32 2-23 1 15 3-43 2 38-4-30-2 22-3-12-2z"/><path fill="#0b233b" d="M0 132V35l14-12 15 17 11 36 21 7 9 14 46 10-6 6-45 8 27 11zm286 0V17l-26 13-16 22-18 11-13 26-31 11 25 5-42 24z"/><path fill="#071527" d="M0 132l92-18 36 5 10 13zm134 0 28-15 67-3 57-20v38z"/></svg>',
  '<svg viewBox="0 0 286 132" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#10192d"/><stop offset=".7" stop-color="#f5b28d"/><stop offset="1" stop-color="#312546"/></linearGradient></defs><rect width="286" height="132" fill="url(#a)"/><circle cx="190" cy="59" r="47" fill="#fff3c8"/><path fill="#ad655c" d="M0 73l58 -22 60 27 54-14 75 16 39-23v75H0z"/><path fill="#623653" d="M0 0h76l-3 14-8 17-2 43 26 16 58 9 102-11 37-20v64H0z"/><path fill="#fbc68e" d="M176 91l-44 10 23 8-54 23h42l28-24-28-7z"/><path fill="#23182e" d="M0 41l24 11 12 38 75 22-66 20H0zm286-34l-20 14-4 60-17 10-15-46-17-8 4 46-12 16-34 33h115z"/></svg>',
  '<svg viewBox="0 0 286 132" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#140f35"/><stop offset=".7" stop-color="#78439c"/><stop offset="1" stop-color="#2a2754"/></linearGradient></defs><rect width="286" height="132" fill="url(#a)"/><path fill="#89eddb" d="M29 7q103 69 231 4Q187 85 29 7" opacity=".3"/><path fill="#a0ffff" opacity=".45" d="M26 16q104 66 237 2Q150 94 26 16"/><circle cx="194" cy="50" r="16" fill="#ebffff"/><path fill="#29244d" d="M0 41l50 30 21-6 56 18 29-28 39 27 45-21 46 19v52H0z"/><path fill="#e7c4ff" d="M156 55l-28 28 23-12 7-9 19 14zm84 6-24 12 20-5 20 1z"/><path fill="#120f26" d="M0 38l46 14 9 29 125 34 106-31v48H0z"/><g fill="#100f22"><path transform="translate(286 83) scale(1.2533333333333332)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(282 84.3) scale(1.1188665072909907)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(278 85.6) scale(0.8751143626262953)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(274 86.9) scale(0.7155349840812354)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(270 88.2) scale(0.7561984034100053)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(266 89.5) scale(0.9290723474685765)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(262 90.8) scale(1.0445707963964137)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(258 92.1) scale(0.9658584959555271)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(254 93.4) scale(0.7346566592287717)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(250 94.7) scale(0.5328846757187045)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(246 96) scale(0.5154042636031804)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(242 97.3) scale(0.6676403202240379)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(238 98.6) scale(0.8189812042544815)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(234 99.9) scale(0.7996382919190431)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(230 101.2) scale(0.59674885467239)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(226 102.5) scale(0.36620199250439267)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(222 103.8) scale(0.28931491432885537)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(218 105.1) scale(0.4061307322953154)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(214 106.4) scale(0.578603009147031)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(210 107.7) scale(0.6175150160010673)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(206 109) scale(0.4564447202656129)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/><path transform="translate(202 110.3) scale(0.21283289608399428)" d="M0 17L-9 0H-5L-7 -12H-3L0 -32L5 -10L4 -11L8 0H5L9 7H0Z"/></g></svg>',
  '<svg viewBox="0 0 286 132" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#161930"/><stop offset=".7" stop-color="#ea497d"/><stop offset="1" stop-color="#25254a"/></linearGradient></defs><rect width="286" height="132" fill="url(#a)"/><circle cx="177" cy="70" r="48" fill="#ffb374"/><g fill="#413260"><rect x="0" y="55" width="9" height="90"/><rect x="10" y="67" width="9" height="90"/><rect x="20" y="72" width="9" height="90"/><rect x="30" y="69" width="9" height="90"/><rect x="40" y="58" width="9" height="90"/><rect x="50" y="45" width="9" height="90"/><rect x="60" y="37" width="9" height="90"/><rect x="70" y="38" width="9" height="90"/><rect x="80" y="47" width="9" height="90"/><rect x="90" y="60" width="9" height="90"/><rect x="100" y="70" width="9" height="90"/><rect x="110" y="72" width="9" height="90"/><rect x="120" y="65" width="9" height="90"/><rect x="130" y="52" width="9" height="90"/><rect x="140" y="41" width="9" height="90"/><rect x="150" y="37" width="9" height="90"/><rect x="160" y="41" width="9" height="90"/><rect x="170" y="53" width="9" height="90"/><rect x="180" y="65" width="9" height="90"/><rect x="190" y="72" width="9" height="90"/><rect x="200" y="70" width="9" height="90"/><rect x="210" y="60" width="9" height="90"/><rect x="220" y="47" width="9" height="90"/><rect x="230" y="38" width="9" height="90"/><rect x="240" y="37" width="9" height="90"/><rect x="250" y="46" width="9" height="90"/><rect x="260" y="59" width="9" height="90"/><rect x="270" y="69" width="9" height="90"/><rect x="280" y="72" width="9" height="90"/><rect x="290" y="66" width="9" height="90"/></g><path fill="#151733" d="M0 0h40v78h20V39h14v41h44V52h17v33h65V57h15v28h17V40h8V21h9v19h7v20h30v72H0z"/><path fill="none" stroke="#68ffec" stroke-width="2" d="M63 46v28m5-22v22m169-25v24m12-8v21m-125-28v12"/><path stroke="#e162a6" stroke-width="4" d="M0 93h286M260 63h26M103 84h42M40 86h31"/><path fill="#060e1b" d="M0 92l153 7 133-9v42H0z"/></svg>',
  '<svg viewBox="0 0 286 132" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#0a1a32"/><stop offset=".7" stop-color="#097887"/><stop offset="1" stop-color="#91dddd"/></linearGradient></defs><rect width="286" height="132" fill="url(#a)"/><circle cx="184" cy="55" r="40" fill="#b6fff1"/><circle cx="184" cy="55" r="36" fill="#08233a"/><path fill="#19889a" d="M0 90l53-23 55 30 71-20 50 13 57-40v82H0z"/><path fill="#084156" d="M0 31l90 61 36-4 29 28 63-26 68 3v39H0z"/><g transform="translate(170 48) rotate(-12)"><path fill="#91dddd" d="M23 0L-17 10L-9 2L-15-8Z"/><path fill="#092e43" d="M23 0L-19 11L-6 0Z"/><path stroke="white" stroke-width="1.4" d="M-17 1h-32m36-3h-65"/></g><path fill="#0b1a32" d="M0 80l124 52H0zm286-4-104 56h104z"/></svg>',
].map(
  (s) =>
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      s.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '),
    ),
)
function illustration(n) {
  return `<img class="art landscape art${n}" src="${landscapes[(n - 1) % landscapes.length]}" alt="">`
}
function artNumber(g) {
  return g?.art || 1 + ((parseInt(g?.id?.slice(0, 6), 16) || 0) % 6)
}
function artChoices() {
  return Array.from(
    { length: 6 },
    (_, i) =>
      `<button type="button" data-act="art" data-id="${i + 1}" aria-label="${t('Cover')} ${i + 1}" aria-pressed="${!draft.cover && draft.art === i + 1}">${illustration(i + 1)}</button>`,
  ).join('')
}
