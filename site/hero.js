/* Hero film. One clock, and every frame is drawn from its time alone, so it can
   be paused, looped or shown as a still at any point. No dependencies. */
(function () {
  'use strict';
  var stage = document.querySelector('[data-hero]');
  var button = document.querySelector('[data-hero-toggle]');
  var title = document.querySelector('[data-hero-title]');
  if (!stage || !button) return;

  /* ---- script and timing, in seconds ------------------------------------ */
  var END = 34;  
  var STILL = 12.6;                          /* shown when motion is reduced */
  var ASKS = [
    { from: 0.55, to: 4.0, lift: 4.3, key: 'bakery website', text: 'Hey, remember my bakery website from two months ago? The menu’s broken on phones, can you fix it?' },
    { from: 4.75, to: 7.6, lift: 7.9, key: 'car game', text: 'Oh, and that car game from three weeks ago, can you add a flying Tesla?' },
    { from: 8.3, to: 9.8, lift: 10.05, key: 'personal site', text: 'And put my new projects on my personal site?' }
  ];
  var REPLY = 10.95, SETTLE = .35;           /* each chat line takes SETTLE to land, then holds still */
  var IN = 14.0, INSIDE = 15.0;              /* into the car game's workspace */
  var PLAY = 17.2, OUT = 19.05, BACK = 19.95; /* the game, then back to the chat */
  var FIXED = 20.1, ASKED = 22.1, YES = 25.3, SENT = 25.7, LIVE = 26.6;
  var WIDE = 27.9, RING = 29.7;              /* pull back; the three are in orbit by RING */
  var LINE = 29.4, FADE = 32.95;             /* the closing line, and the way out */
  var TURN = 30;                             /* degrees of orbit a second */
  var MSGS = [
    { at: 10.3, you: true, text: ASKS.map(function (a) { return a.text; }).join(' ') },
    { at: REPLY, text: 'On it. Three projects, three workers.' },
    { at: FIXED, text: 'The bakery menu works on phones again.' },
    { at: ASKED, text: 'Your personal site’s ready. Want me to publish it? It goes live straight away.' },
    { at: YES, you: true, text: 'Yes, publish it.' },
    { at: LIVE, text: 'Done, it’s live.' }
  ];
  var WORKERS = [
    { id: 'bakery-website', job: 'fix the phone menu', done: FIXED },
    { id: 'car-game', job: 'add a flying Tesla', done: OUT },
    { id: 'personal-site', job: 'add new projects', done: LIVE, ready: ASKED - .2, again: SENT }
  ];
  /* when each line of the diff lands */
  var DIFF = [
    { file: 'flight.js', kind: 'u', at: 14.95, lines: [
      ['+', 1, 'export function lift(car, dt) {'], ['+', 2, '  if (!car.flying) return'], ['+', 3, '  car.speedUp += THRUST * dt'], ['+', 4, '  car.y -= car.speedUp * dt'], ['+', 5, '}']] },
    { file: 'car.js', kind: 'm', at: 15.85, lines: [
      [' ', 41, 'update(dt) {'], ['-', 42, '  this.y = ROAD'], ['+', 42, '  lift(this, dt)'], ['+', 43, '  this.foldWheels()'], [' ', 44, '}']] },
    { file: 'controls.js', kind: 'm', at: 16.6, lines: [['+', 18, 'onKey("Space", () => car.takeOff())']] }
  ];

  /* ---- maths ------------------------------------------------------------- */
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function mix(a, b, p) { return a + (b - a) * p; }
  function inOut(p) { return p * p * p * (p * (p * 6 - 15) + 10); }
  function out(p) { return 1 - Math.pow(1 - p, 4); }
  function ramp(t, a, b, ease) { return (ease || inOut)(clamp((t - a) / (b - a))); }
  /* keys: [time, [values]]. Eases from each key to the next. */
  function track(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (var i = 1; i < keys.length; i++) if (t < keys[i][0]) {
      var p = ramp(t, keys[i - 1][0], keys[i][0]);
      return keys[i - 1][1].map(function (v, j) { return mix(v, keys[i][1][j], p); });
    }
    return keys[keys.length - 1][1];
  }

  /* ---- drawing ------------------------------------------------------------ */
  function el(cls, html, parent) { var n = document.createElement('div'); n.className = cls; n.innerHTML = html || ''; (parent || stage).appendChild(n); return n; }
  function all(root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
  function icon(name) { return '<span class="g-icon">' + name + '</span>'; }
  var DOTS = '<span class="h-dots"><i></i><i></i><i></i></span>';
  /* An invented hatchback. No badge, and not based on a real model. */
  var CAR = '<g data-car><path data-jet d="M-44 17h-34M-50 25h-22" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0"/><path d="M-52 10v-11q0-6 6-7l14-2 13-16q3-4 9-4h25q6 0 10 4l15 15 14 4q8 2 8 9v8q0 5-6 5h-102q-6 0-6-5z" fill="#d9412f"/><path d="M-26-11l11-13q2-2 5-2h9v15zM5-26h11q3 0 5 2l12 13H5z" fill="#21323b"/><path d="M-52 3h114v5h-114z" fill="#a92d20"/><path d="M55-3h7v5h-7z" fill="#fff3cf"/><g data-wheel><ellipse rx="12" ry="12" fill="#1c2226"/><ellipse rx="5" ry="5" fill="#c9d2d6"/></g><g data-wheel><ellipse rx="12" ry="12" fill="#1c2226"/><ellipse rx="5" ry="5" fill="#c9d2d6"/></g></g>';
  function scene(extra) {
    return '<svg viewBox="0 0 480 400" preserveAspectRatio="xMidYMax slice"><rect width="480" height="400" fill="#f6c88f"/>'
      + '<path data-far fill="#e6a26d" d="M0 270l90-70 70 40 90-90 110 100 70-50 100 60 90-60 70 40 90-90 110 100 70-50 100 60v140H0z"/>'
      + '<path data-near fill="#b9694a" d="M0 330q80-60 170-20t190-14 180 10 170 0 190-10 260 14v90H0z"/>'
      + '<g data-road><path d="M-200 338H470v14l-26 48H-200zM820 338h900v62H846l-26-48z" fill="#2d3a40"/><path d="M-200 338H470v7H-200zM820 338h900v7H820z" fill="#e9edee"/><path d="M-180 366H430M860 366H1700" stroke="#7f8d92" stroke-width="4" stroke-dasharray="34 26"/></g>' + CAR + (extra || '') + '</svg>';
  }

  var orbit = el('h-ob h-orbit');
  /* Saturn, whole: the site's own picture stops at the left edge, so this is drawn to match it.
     Two layers, so a window can pass between them: the ring, then the planet with the ring's near side. */
  var rings = el('h-ob h-saturn'), globe = el('h-ob h-saturn');
  var VIEWS = [
    '<div class="h-view v-bake"><div class="v-phone"><b>Crumb</b><i>Bread</i><i>Cakes</i><i>Pies</i><i>Visit us</i></div></div>',
    '<div class="h-view v-car">' + scene() + '</div>',
    '<div class="h-view v-me"><u style="top:.95em;width:5.4em"></u><u style="top:1.85em;width:8.6em;opacity:.3"></u><i style="left:1.2em;background:#c9d1da"></i><i style="left:6.6em;background:#d9c3a5"><svg viewBox="0 0 48 49"><path d="M10 34q0-18 14-18t14 18z" fill="#b4532a"/><path d="M19 22l3 7M27 21l3 7" stroke="#fff8ec" stroke-width="2"/></svg></i><i style="left:12em;background:#f6c88f"><svg viewBox="-70 -62 140 143">' + CAR + '</svg></i></div>'
  ];
  var cards = WORKERS.map(function (w, i) {
    var node = el('h-ob h-card', '<div class="h-shot">' + DOTS + VIEWS[i] + '</div><div class="h-tag"><i class="h-dot"></i><b>' + w.id + '</b><em class="h-state" style="font-style:normal"></em><span>' + w.job + '</span></div>');
    return { node: node, label: node.querySelector('.h-tag b'), tag: node.querySelector('.h-tag'), state: node.querySelector('.h-state') };
  });
  cards[1].node.querySelector('svg').setAttribute('style', 'width:100%;height:100%;display:block');

  var wave = el('h-ob h-wave', '<canvas></canvas>'), canvas = wave.firstChild, ink = canvas.getContext('2d');

  var caps = ASKS.map(function (a) {
    var node = el('h-ob h-cap'), at = 0, words = a.text.split(' ');
    /* time each word by its length, with a breath after punctuation */
    var cost = words.map(function (w) { return 2.2 + w.length * .55 + (/[,?]$/.test(w) ? 2.6 : 0); });
    var total = cost.reduce(function (x, y) { return x + y; }, 0) - cost[cost.length - 1];
    var key = a.key.split(' '), first = words.indexOf(key[0]), hold;
    var spans = words.map(function (w, i) {
      var s = document.createElement('span'); s.textContent = w;
      var isKey = i >= first && i < first + key.length;
      if (i === first) { hold = document.createElement('b'); node.appendChild(hold); }
      (isKey ? hold : node).appendChild(s); (isKey && i < first + key.length - 1 ? hold : node).appendChild(document.createTextNode(' '));
      var word = { node: s, at: a.from + (a.to - a.from) * at / total, key: isKey, size: w.length };
      at += cost[i]; return word;
    });
    /* the words that lift out and become the worker's name */
    var fly = spans.filter(function (s) { return s.key; }).map(function (s) { var f = el('h-ob h-fly'); f.textContent = s.node.textContent.replace(/[?,]/g, ''); return { node: f, from: s.node }; });
    return { node: node, words: spans, fly: fly };
  });

  var chat = el('h-ob h-chat', '<div class="h-tabs"><span class="is-on">' + icon('language').replace('g-icon"', 'g-icon" style="font-size:.95em"') + '<em>Orchestrator</em></span></div><div class="h-strip"><p>Workers</p>'
    + WORKERS.map(function (w) { return '<div class="h-row"><i class="h-dot"></i><span>' + w.id + '<em> · ' + w.job + '</em></span><span></span><span style="color:#6b6b72">›</span></div>'; }).join('')
    + '</div><div class="h-log"><div class="h-msgs">' + MSGS.map(function (m) { return '<div class="h-msg' + (m.you ? ' is-you' : '') + '"><p>' + m.text + '</p></div>'; }).join('')
    + '</div></div><div class="h-voice">' + icon('mic') + '<span></span><kbd>Mute ⌥M</kbd><kbd>End</kbd></div>');
  var rows = all(chat, '.h-row'), msgs = all(chat, '.h-msg'), log = chat.querySelector('.h-msgs'), voice = chat.querySelector('.h-voice');

  function file(name, cls, kind) { return '<div class="h-file ' + cls + '"' + (kind ? ' data-file="' + name + '"' : '') + '><i></i><em>' + name + '</em><s></s><small>' + (kind || '') + '</small></div>'; }
  var win = el('h-ob h-win', '<div class="h-bar">' + DOTS + icon('folder') + '<b>car-game</b></div><div class="h-panes"><div class="h-exp"><div class="h-branch">' + icon('account_tree') + '<em>main</em>' + icon('visibility') + '</div>'
    + file('▸ assets', 'is-skip') + file('▾ src', '') + file('car.js', 'is-in is-m', 'M') + file('controls.js', 'is-in is-m', 'M') + file('flight.js', 'is-in is-u', 'U') + file('road.js', 'is-in is-skip') + file('index.html', 'is-skip') + file('package.json', 'is-skip') + '</div>'
    + '<div class="h-term"><div class="h-tabs"><span class="is-on"><em>claude</em></span></div><pre>'
    + [[13.65, 'c-you', '&gt; Add a flying car. Space takes off,\n  and the wheels fold flat in the air.'], [14.85, '', '\n⏺ Write(src/flight.js)'], [15.55, 'c-dim', '  ⎿  Wrote 5 lines'], [15.75, '', '⏺ Update(src/car.js)'], [16.4, 'c-dim', '  ⎿  Added 2 lines, removed 1 line'], [16.55, '', '⏺ Update(src/controls.js)'], [16.8, 'c-dim', '  ⎿  Added 1 line'], [17.05, '', '\n⏺ The car takes off now. Try it:'], [17.1, '', '  <u>http://localhost:5173</u>']].map(function (l) { return '<span data-at="' + l[0] + '" class="' + l[1] + '">' + l[2] + '</span>'; }).join('')
    + '</pre></div><div class="h-side"><div class="h-tabs"><span class="is-on"><em>Changes</em></span><span><em>Car game</em></span></div><div class="h-changes"><div class="h-sum">' + icon('visibility') + '<em>Changes by Claude</em><em class="c-add"></em><em class="c-del"></em></div>'
    + DIFF.map(function (d) {
      return '<div data-diff><div class="h-diffhead">' + icon('expand_more') + '<em>' + d.file + '</em><em>src</em><em class="c-add">+' + d.lines.filter(function (l) { return l[0] === '+'; }).length + '</em><em class="c-del">−' + d.lines.filter(function (l) { return l[0] === '-'; }).length + '</em></div>'
        + d.lines.map(function (l) { return '<span class="h-line' + (l[0] === '+' ? ' is-add' : l[0] === '-' ? ' is-del' : '') + '"><b>' + l[1] + '</b>' + (l[0] === '-' ? '−' : l[0]) + ' ' + l[2].replace(/>/g, '&gt;') + '<i></i></span>'; }).join('') + '</div>';
    }).join('') + '</div><div class="h-game"><div class="h-url">' + icon('refresh') + '<em>http://localhost:5173</em></div>'
    + scene() + '<div class="h-hud"><span data-alt></span><span>SPACE to fly</span></div></div></div></div>');
  var files = {}; all(win, '[data-file]').forEach(function (f) { files[f.getAttribute('data-file')] = f; });
  var term = all(win, '[data-at]').map(function (n) { return { node: n, at: +n.getAttribute('data-at') }; });
  var sideTabs = all(win, '.h-side .h-tabs span'), changes = win.querySelector('.h-changes'), game = win.querySelector('.h-game');
  var sums = all(win, '.h-sum em'), alt = win.querySelector('[data-alt]');
  var diffs = all(win, '[data-diff]').map(function (n, i) { return { node: n, lines: all(n, '.h-line') }; });
  function rig(svg) { return { car: svg.querySelector('[data-car]'), wheels: all(svg, '[data-wheel]'), jet: svg.querySelector('[data-jet]'), far: svg.querySelector('[data-far]'), near: svg.querySelector('[data-near]'), road: svg.querySelector('[data-road]') }; }
  var rigs = [rig(cards[1].node.querySelector('svg')), rig(game.querySelector('svg'))];
  all(cards[2].node, '[data-wheel]').forEach(function (w, i) { w.setAttribute('transform', 'translate(' + (i ? 38 : -27) + ' 16)'); });
  var end = el('h-ob h-end'); end.textContent = 'Keep your agents in orbit.';
  var phones = all(cards[0].node, '.v-phone i'), tiles = all(cards[2].node, '.v-me i');

  /* ---- layout: where things sit, in em from the centre ------------------- */
  var L, em, small = window.matchMedia('(max-width: 899px)');
  var WIDE_LAYOUT = {
    chat: [0, 0], cap: -3.6, wave: 7.6, orbit: [0, 1], n: 1.3,
    /* x, y, depth */
    cards: [[-26, -8.2, 1.06], [26.5, .5, .92], [-23.5, 8.2, .98]],
    cardW: 18, winW: 68, shotY: -1.5, talk: 1.28, sway: 1, end: -15.2,
    /* planet's centre and radius; the ring's half width, half height and tilt; window size on it; and
       where each window joins, in degrees: 0 is the right tip, 90 the front, 180 the left tip */
    saturn: { y: 4.4, r: 9.6, a: 25, b: 6.6, tilt: -19, size: .68, join: [238, -2, 118] }
  };
  var SMALL_LAYOUT = {
    chat: [0, 5], cap: 1.5, wave: 12.5, orbit: [0, -12.2], n: 1,
    cards: [[-8.1, -13, 1], [0, -12.2, .97], [8.1, -13, 1]],
    cardW: 7.2, winW: 22.6, shotY: -.8, talk: 1, sway: .25, end: -13,
    saturn: { y: 4, r: 4.9, a: 10.2, b: 4.4, tilt: -33, size: .84, join: [205, 325, 85] }
  };
  function drawSaturn() {
    var S = L.saturn, turn = ' transform="rotate(' + S.tilt + ')"', box = '<svg viewBox="-30 -20 60 40">';
    function oval(a, b, y) { return 'M' + -a + ' ' + y + 'a' + a + ' ' + b + ' 0 1 0 ' + 2 * a + ' 0a' + a + ' ' + b + ' 0 1 0 ' + -2 * a + ' 0z'; }
    var band = '<path fill-rule="evenodd" d="' + oval(S.a * 1.05, S.b * 1.08, 0) + oval(S.a * .94, S.b * .9, -S.b * .05) + '" ';
    rings.innerHTML = box + '<defs><linearGradient id="h-r1" gradientUnits="userSpaceOnUse" x1="0" y1="' + -S.b + '" x2="0" y2="' + S.b + '"><stop stop-color="#4d5c70"/><stop offset=".4" stop-color="#aab4c4"/><stop offset=".7" stop-color="#dbe2ec"/><stop offset="1" stop-color="#f4f6fb"/></linearGradient></defs><g' + turn + '>' + band + 'fill="url(#h-r1)"/></g></svg>';
    globe.innerHTML = box + '<defs><radialGradient id="h-g1" gradientUnits="userSpaceOnUse" cx="' + -S.r * .62 + '" cy="' + -S.r * .74 + '" r="' + S.r * 1.95 + '"><stop stop-color="#fff"/><stop offset=".1" stop-color="#f4f8fd"/><stop offset=".26" stop-color="#a9bddb"/><stop offset=".42" stop-color="#6f8bac"/><stop offset=".56" stop-color="#465d7e"/><stop offset=".72" stop-color="#22344b"/><stop offset=".88" stop-color="#0c1624"/><stop offset="1" stop-color="#03050d"/></radialGradient>'
      + '<linearGradient id="h-r2" gradientUnits="userSpaceOnUse" x1="0" y1="' + -S.b + '" x2="0" y2="' + S.b + '"><stop offset=".7" stop-color="#dbe2ec"/><stop offset="1" stop-color="#f4f6fb"/></linearGradient>'
      + '<clipPath id="h-c1"><circle r="' + S.r + '"/></clipPath><clipPath id="h-c2"><rect x="' + -S.r * 1.1 + '" width="' + S.r * 2.2 + '" height="20"/></clipPath></defs>'
      + '<circle r="' + S.r + '" fill="url(#h-g1)"/><g clip-path="url(#h-c1)"><g' + turn + '><path clip-path="url(#h-c2)" d="' + oval(S.a * .94, S.b * .9, -S.b * .05 - .07) + '" fill="none" stroke="#000" stroke-width=".22"/></g></g>'
      + '<g' + turn + '><g clip-path="url(#h-c2)">' + band + 'fill="url(#h-r2)"/></g></g></svg>';
  }
  /* where window i is on the ring: x, y, size, and how near it is, from -1 (behind) to 1 (in front) */
  function onRing(i, t) {
    var S = L.saturn, angle = (S.join[i] - (t - WIDE) * TURN) * Math.PI / 180, tilt = S.tilt * Math.PI / 180;
    var x = Math.cos(angle) * S.a, near = Math.sin(angle), y = near * S.b, size = S.size / (1 - near * .2);
    return [x * Math.cos(tilt) - y * Math.sin(tilt), S.y + x * Math.sin(tilt) + y * Math.cos(tilt) - L.shotY * size, size, near];
  }

  var heights = [], drawn;
  function measure() {
    L = small.matches ? SMALL_LAYOUT : WIDE_LAYOUT;
    em = parseFloat(getComputedStyle(stage).fontSize);
    if (drawn !== L) { drawn = L; drawSaturn(); }
    var box = stage.getBoundingClientRect();
    caps.forEach(function (c) {
      c.node.style.transform = 'none';
      c.h = c.node.offsetHeight / em;
      c.fly.forEach(function (f) { f.x = (c.node.offsetLeft + f.from.offsetLeft - box.width / 2) / em; f.y = f.from.offsetTop / em; f.size = parseFloat(getComputedStyle(f.node).fontSize); });
    });
    heights = msgs.map(function (m) { return m.offsetHeight; });
    cards.forEach(function (c) {
      var s = parseFloat(getComputedStyle(c.label).fontSize);
      c.labelX = (c.label.offsetLeft - c.node.offsetWidth / 2) / em;
      c.labelY = (c.label.offsetTop + parseFloat(getComputedStyle(c.node).marginTop)) / em;
      c.labelSize = s; c.labelY += (c.label.offsetHeight - s * 1.24) / 2 / em;
    });
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr); canvas.height = Math.round(canvas.clientHeight * dpr);
    seen = new WeakMap();
  }

  /* ---- writing to the page, skipping what hasn't changed ------------------ */
  var seen = new WeakMap();
  function set(node, prop, value) {
    var was = seen.get(node); if (!was) seen.set(node, was = {});
    if (was[prop] === value) return; was[prop] = value;
    if (prop === 'text') node.textContent = value;
    else if (prop === 'svg') node.setAttribute('transform', value);
    else if (prop === 'cls') node.classList.toggle(value.slice(1), value[0] === '+');
    else node.style[prop] = value;
  }
  function flag(node, name, on) { set(node, 'cls', (on ? '+' : '-') + name); }
  function show(node, o) { set(node, 'opacity', String(Math.round(o * 1000) / 1000)); }
  /* in the finish, things darken instead of turning see-through, so layers never show through each other */
  function light(node, v) { set(node, 'filter', v >= .995 ? '' : 'brightness(' + v.toFixed(3) + ')'); }
  function place(node, x, y, s, o, turn) {
    show(node, o); if (o <= 0) return;
    set(node, 'transform', 'translate3d(' + (x * em).toFixed(2) + 'px,' + (y * em).toFixed(2) + 'px,0) ' + (turn ? 'perspective(' + (90 * em).toFixed(0) + 'px) rotateY(' + turn.toFixed(2) + 'deg) ' : '') + 'scale(' + s.toFixed(4) + ')');
  }

  /* how loud the voice is, from the words being spoken */
  function loud(t) {
    var v = 0;
    caps.forEach(function (c) { c.words.forEach(function (w) { var d = (t - w.at - .1) / (.12 + w.size * .014); v = Math.max(v, Math.exp(-d * d) * (.75 + .25 * Math.sin(w.at * 37))); }); });
    return v;
  }
  function drawWave(t, o) {
    var w = canvas.width, h = canvas.height, n = 57, gap = w / n;
    ink.clearRect(0, 0, w, h); if (o <= 0) return;
    for (var i = 0; i < n; i++) {
      var d = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
      var a = loud(t - d * .42) * (1 - d * d * .75) * (.62 + .38 * Math.sin(i * 2.3 + t * 9) * Math.sin(i * .9 - t * 5));
      var bar = Math.max(gap * .32, a * h * .92);
      ink.globalAlpha = 1 - d * d * .88; ink.fillStyle = d < .5 ? '#e6eef8' : '#8fadd2';
      ink.beginPath(); if (ink.roundRect) ink.roundRect(i * gap + gap * .34, (h - bar) / 2, gap * .32, bar, gap); else ink.rect(i * gap + gap * .34, (h - bar) / 2, gap * .32, bar); ink.fill();
    }
  }
  function drive(r, t, fly) {
    var go = t * 150;
    set(r.car, 'svg', 'translate(' + (170 + fly * 50).toFixed(1) + ' ' + (310 - fly * 150 + Math.sin(t * 2.4) * 5 * fly + Math.sin(t * 31) * .8 * (1 - fly)).toFixed(1) + ') rotate(' + (-13 * Math.sin(Math.PI * clamp(fly)) - 3 * fly).toFixed(2) + ') scale(1.12)');
    r.wheels.forEach(function (w, i) { set(w, 'svg', 'translate(' + (i ? 38 : -27) + ' ' + (14 + fly * 2).toFixed(1) + ') scale(1 ' + mix(1, .3, clamp(fly * 1.6)).toFixed(3) + ')'); });
    set(r.jet, 'opacity', (clamp(fly * 2) * .85).toFixed(2));
    set(r.far, 'svg', 'translate(' + (-(go * .12) % 480).toFixed(1) + ' 0)');
    set(r.near, 'svg', 'translate(' + (-(go * .3) % 360).toFixed(1) + ' 0)');
  }

  /* the workers' own clock: it glides to a stop while a line is being read */
  function drift(t) {
    var ease = .6, lost = 0;
    [[REPLY - .3, IN], [FIXED + .1, SENT]].forEach(function (span) {
      if (t <= span[0]) return;
      var x = Math.min(t - span[0], ease), y = Math.max(t - span[1], 0);
      lost += Math.min(t, span[1]) - span[0] - (x - x * x / (2 * ease));
      if (y) lost += y < ease ? y - y * y / (2 * ease) : ease / 2;
    });
    return t - lost;
  }
  function bob(t, i) { return Math.sin(t * .6 + i * 2) * .22; }

  /* ---- one frame ----------------------------------------------------------- */
  function render(t) {
    var last = ramp(t, WIDE, WIDE + 1.1), leave = ramp(t, FADE + .2, END - .15), gone = 1 - leave, away = 1 - leave * .14;
    var d = drift(t), focus = still ? 0 : ramp(t, REPLY - .35, REPLY + .1) * (1 - ramp(t, IN - .15, IN + .25));
    var sway = Math.sin(d * .5) * .35 * L.sway;

    /* camera: what it looks at, and how close */
    var car = L.cards[1], near = L.winW / L.cardW * car[2];
    /* close on the chat before the reply lands, and straight back to it from the game */
    var close = [0, 0, Math.log(L.talk)], inside = [car[0], car[1] + L.shotY, Math.log(near)];
    var cam = track(t, [[ASKS[2].lift, [0, 0, 0]], [REPLY, close], [IN, close], [INSIDE, inside], [OUT, [inside[0], inside[1], Math.log(near * 1.015)]], [BACK, close], [WIDE, close], [WIDE + 1.1, [0, 0, 0]]]);
    var zoom = Math.exp(cam[2]);
    if (t > IN && t < INSIDE) travel(car, ramp(t, IN, INSIDE), [car[0] * L.talk, car[1] * L.talk], [0, -L.shotY]);
    if (t > OUT && t < BACK) travel(car, ramp(t, OUT, BACK), [0, -L.shotY], [car[0] * L.talk, car[1] * L.talk]);
    function travel(at, p, from, to) { cam[0] = at[0] - mix(from[0], to[0], p) / zoom; cam[1] = at[1] - mix(from[1], to[1], p) / zoom; }
    var into = ramp(t, IN, INSIDE) * (1 - ramp(t, OUT, BACK));
    function see(x, y, depth) { return [(x - cam[0]) * zoom, (y - cam[1]) * zoom, zoom / depth]; }

    /* the spoken asks */
    caps.forEach(function (c, i) {
      var a = ASKS[i], live = t > a.from - .2 && t < a.lift + 1.1;
      set(c.node, 'visibility', live ? 'visible' : 'hidden');
      var top = L.cap - c.h / 2;
      if (live) set(c.node, 'transform', 'translate3d(0,' + (top * em).toFixed(1) + 'px,0)');
      c.words.forEach(function (w) {
        if (!live) return;
        var on = ramp(t, w.at, w.at + .22, out), off = w.key ? (t >= a.lift ? 1 : 0) : ramp(t, a.lift, a.lift + .35);
        show(w.node, on * (1 - off));
        set(w.node, 'transform', 'translateY(' + ((1 - on) * .22 - off * .12).toFixed(3) + 'em)');
      });
      var p = ramp(t, a.lift, a.lift + .8), card = cards[i], r = L.cards[i], x0 = 0;
      c.fly.forEach(function (f, j) {
        var ratio = card.labelSize / f.size, s = mix(1, ratio * zoom, p), k = 1 / r[2];
        var goalX = (r[0] + (i - 1 ? sway : -sway) + card.labelX * k + x0) * zoom, goalY = (r[1] + bob(d, i) + card.labelY * k) * zoom;
        x0 += (f.node.offsetWidth / em) * ratio + .3;
        var arc = Math.sin(Math.PI * p) * -2.2;
        show(f.node, t >= a.lift ? 1 - ramp(t, a.lift + .62, a.lift + .85) : 0);
        set(f.node, 'left', '50%'); set(f.node, 'top', '50%');
        if (t >= a.lift && p < 1.01) set(f.node, 'transform', 'translate3d(' + (mix(f.x, goalX, p) * em).toFixed(2) + 'px,' + ((mix(f.y + top, goalY, p) + arc) * em).toFixed(2) + 'px,0) scale(' + s.toFixed(4) + ')');
      });
    });

    /* waveform: speaks during the asks, then settles into the chat */
    var hush = ramp(t, ASKS[2].lift, ASKS[2].lift + .45), waveOn = ramp(t, .05, .6) * (1 - hush);
    place(wave, 0, mix(L.wave, L.chat[1] + 8, hush), mix(1, .5, hush), waveOn);
    drawWave(t, waveOn);

    /* workers */
    WORKERS.forEach(function (w, i) {
      var c = cards[i], born = ASKS[i].lift + .22, grow = ramp(t, born, born + .8, out);
      var pose = L.cards[i], at = see(pose[0] + (i - 1 ? sway : -sway), pose[1] + bob(d, i), pose[2]);
      /* the finish: each window slides onto Saturn's ring and circles, behind the planet and in front */
      var join = ramp(t, WIDE, RING), ring = join ? onRing(i, t) : null;
      if (ring) {
        at = [mix(at[0], ring[0] * away, join), mix(at[1], L.saturn.y + (ring[1] - L.saturn.y) * away, join), mix(at[2], ring[2] * away, join)];
      }
      set(c.node, 'zIndex', ring ? (ring[3] > 0 || t < WIDE + .6 ? '5' : '2') : '');
      light(c.node, ring ? (1 - join * .5 * (.5 - ring[3] / 2)) * gone : 1);
      show(c.tag, 1 - ramp(t, WIDE + .1, WIDE + .8));
      var o = grow * (leave < 1 ? 1 : 0) * (1 - focus * .7) * (1 - (i === 1 ? ramp(into, .3, .5) : ramp(into, .02, .3)));
      place(c.node, at[0], at[1] + (1 - grow) * 1.6, at[2] * mix(.86, 1, grow), o, (i === 1 ? -7 : 7) * (1 - last) * (1 - into) * (small.matches ? 0 : 1));
      show(c.label, ramp(t, ASKS[i].lift + .62, ASKS[i].lift + .85));
      var done = t >= w.done || (w.ready && t >= w.ready && t < w.again);
      flag(c.node, 'is-done', done);
      set(c.state, 'text', t >= w.done ? 'Finished' : done ? 'Ready' : 'Working');
      var row = rows[i];
      flag(row, 'is-done', done);
      set(row.children[2], 'text', done ? 'Idle' : 'Working');
      show(row, ramp(t, 10.35 + i * .1, 10.65 + i * .1));
      set(row, 'background', i === 1 && t > IN - .15 && t < IN + .5 ? '#2c2c31' : 'transparent');
    });
    /* the menu runs off the side of the phone, then stacks */
    phones.forEach(function (n, i) {
      var fix = ramp(t, FIXED - .5 + i * .07, FIXED + .1 + i * .07);
      set(n, 'transform', 'translate(' + mix(.7 + i * 3.15, .7, fix).toFixed(2) + 'em,' + mix(2.2, 2 + i * 1.2, fix).toFixed(2) + 'em)');
    });
    tiles.forEach(function (n, i) { if (!i) return; var p = ramp(t, FIXED - .75 + i * .3, FIXED - .35 + i * .3, out); show(n, p); set(n, 'transform', 'translateY(' + (1.4 * (1 - p)).toFixed(2) + 'em)'); });

    /* chat */
    var up = ramp(t, ASKS[2].lift + .1, ASKS[2].lift + .75, out), here = see(L.chat[0], L.chat[1], 1);
    place(chat, here[0], here[1] + (1 - up) * 2.4 + last * 3, here[2] / L.n * mix(.94, 1, up), up * (1 - ramp(into, .02, .25)) * (1 - ramp(t, WIDE - .05, WIDE + .45)));
    set(chat, 'zIndex', t > WIDE ? '6' : '');
    var below = 0;
    msgs.forEach(function (m, i) { 
      var p = ramp(t, MSGS[i].at, MSGS[i].at + SETTLE), next = MSGS[i + 1];
      below += heights[i] * (1 - p);
      /* the newest line is the bright one */
      show(m, p * (next && !still ? 1 - .45 * ramp(t, next.at, next.at + SETTLE) : 1));
    });
    set(log, 'transform', 'translate3d(0,' + below.toFixed(2) + 'px,0)');
    var hearing = t > YES - .5 && t < YES + .3, speaking = (t > REPLY && t < IN) || (t > FIXED && t < YES - .5) || t > LIVE;
    flag(voice, 'is-hearing', hearing); set(voice.children[1], 'color', '');
    set(voice, 'color', hearing ? '#ff5f57' : speaking ? '#7aa2f7' : '#6fbf82');
    set(voice.children[1], 'text', hearing ? 'Hearing you' : speaking ? 'Speaking' : 'Listening');

    /* the car game's workspace */
    var inner = ramp(into, .08, .3), spot = see(car[0], car[1] + L.shotY, 1);
    place(win, spot[0], spot[1], L.cardW / L.winW * zoom / car[2], inner, small.matches ? 0 : -9 * (1 - into));
    if (inner > 0) {
      var added = 0, removed = 0;
      DIFF.forEach(function (d, i) {
        show(diffs[i].node, ramp(t, d.at, d.at + .2));
        flag(files[d.file], 'is-hit', t >= d.at);
        show(files[d.file].firstChild, t >= d.at ? .42 * (1 - ramp(t, d.at + .15, d.at + 1)) : 0);
        d.lines.forEach(function (l, j) {
          var at = d.at + .1 + j * .11, on = ramp(t, at, at + .16), n = diffs[i].lines[j];
          show(n, on); show(n.lastChild, l[0] === '+' && t >= at ? .26 * (1 - ramp(t, at + .1, at + .8)) : 0);
          if (t >= at) { if (l[0] === '+') added++; if (l[0] === '-') removed++; }
        });
      });
      set(sums[1], 'text', '+' + added); set(sums[2], 'text', '−' + removed);
      term.forEach(function (l) { show(l.node, ramp(t, l.at, l.at + .12)); });
      var playing = t >= PLAY;
      flag(sideTabs[0], 'is-on', !playing); flag(sideTabs[1], 'is-on', playing); show(sideTabs[1], playing ? 1 : 0);
      set(game, 'visibility', playing ? 'inherit' : 'hidden');
    }
    var fly = ramp(t, PLAY + .55, PLAY + 1.5), road = 60 - Math.max(0, t - PLAY) * 235;
    drive(rigs[1], t, fly); set(rigs[1].road, 'svg', 'translate(' + road.toFixed(1) + ' 0)');
    set(alt, 'text', 'HEIGHT ' + Math.round(fly * 24) + ' m');
    var flying = t > IN ? .42 : 0;
    drive(rigs[0], d, flying); set(rigs[0].road, 'svg', 'translate(' + (flying ? -400 : 0) + ' 0)');

    /* Saturn comes into view as the camera pulls back */
    var dawn = ramp(t, WIDE + .15, RING) * gone, size = mix(1.5, 1, ramp(t, WIDE, RING)) * away;
    [rings, globe].forEach(function (n) { place(n, 0, L.saturn.y, size, dawn > 0 ? 1 : 0); light(n, dawn); });

    /* The closing line is the page's headline, so only one of them is ever on show:
       the headline leaves before the line lands, and returns once it has gone. */
    var land = ramp(t, LINE, LINE + .7, out);
    place(end, 0, L.end + (1 - land) * .9, 1, land * (1 - ramp(t, FADE, FADE + .45)));
    title.style.opacity = still ? '' : String(1 - ramp(t, WIDE + .2, LINE) * (1 - ramp(t, FADE + .4, END - .1)));
    place(orbit, L.orbit[0], L.orbit[1], 1, ramp(t, 4.6, 6) * (1 - into) * (1 - ramp(t, WIDE, WIDE + .6)));
  }

  /* ---- playing ------------------------------------------------------------- */
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var now = 0, wanted = !reduce.matches, still = !wanted, onScreen = true, frame = 0, before = 0;
  function tick(ms) {
    var step = before ? Math.min((ms - before) / 1000, .1) : 0; before = ms;
    now = follow((now + step) % END, step); render(now);
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    var here = onScreen && !document.hidden, run = wanted && here;
    if (!here) soundOff(.6);
    else if (!run) hush(.2);
    else if (mode === 'on' && !song) playFrom(now);
    if (run && !frame) { before = 0; frame = requestAnimationFrame(tick); }
    if (!run && frame) { cancelAnimationFrame(frame); frame = 0; }
    button.setAttribute('aria-label', wanted ? 'Pause animation' : 'Play animation');
    button.firstElementChild.textContent = wanted ? 'pause' : 'play_arrow';
  }

  /* ---- sound ----------------------------------------------------------------
     Off until someone asks, and fetched only then. The music is cut to the film's
     length, so it loops with it, and the film follows the music's clock. */
  var sound = document.querySelector('[data-hero-sound]'), film = document.querySelector('#command-mode video');
  var Context = window.AudioContext || window.webkitAudioContext;
  var mode = 'off', audio = null, tune = null, song = null, asked = 0;
  function setMode(m) {
    mode = m; if (!sound) return;
    sound.firstElementChild.textContent = m === 'on' ? 'volume_off' : 'volume_up';
    sound.lastElementChild.textContent = m === 'on' ? 'Turn sound off' : m === 'loading' ? 'Loading sound' : 'Play with sound';
    sound.setAttribute('aria-busy', String(m === 'loading'));
  }
  function load() {
    if (tune) return tune;
    var stop = new AbortController(), late = setTimeout(function () { stop.abort(); }, 15000);
    tune = fetch('theme.m4a', { signal: stop.signal }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(function (data) { clearTimeout(late); return audio.decodeAudioData(data); });
    tune.catch(function () { clearTimeout(late); tune = null; });
    return tune;
  }
  function playFrom(at) {
    var node = audio.createBufferSource(), gain = audio.createGain(), when = audio.currentTime + .06;
    audio.resume().catch(function () {});
    node.buffer = music; node.loop = true; node.loopEnd = END;
    gain.gain.setValueAtTime(0, when); gain.gain.setTargetAtTime(1, when, .05);
    node.connect(gain); gain.connect(audio.destination); node.start(when, at);
    node.onended = function () { gain.disconnect(); if (!song && mode !== 'loading') audio.suspend().catch(function () {}); };
    song = { node: node, gain: gain.gain, at: at, zero: when - at, last: -1, stuck: 0 };
  }
  /* fades out over `secs`; the sound stays switched on, so a paused film resumes with it */
  function hush(secs) {
    if (!song) return;
    var t = audio.currentTime;
    song.gain.cancelScheduledValues(t); song.gain.setTargetAtTime(0, t, secs / 6); song.node.stop(t + secs);
    song = null;
  }
  function soundOff(secs) {
    asked++; hush(secs);
    if (mode === 'loading' && audio) audio.suspend().catch(function () {});
    if (mode !== 'off') setMode('off');
  }
  /* the film's next moment: its own clock, eased onto what is being heard */
  function follow(next, step) {
    if (!song) return next;
    var clock = audio.currentTime, heard = clock - song.zero - (audio.outputLatency || audio.baseLatency || 0);
    song.stuck = clock === song.last ? song.stuck + step : 0; song.last = clock;
    if (song.stuck > 1.5) { soundOff(.1); return next; }      /* the sound was taken away, by a call for example */
    if (heard < song.at) return song.at;
    var gap = ((heard - next) % END + END * 1.5) % END - END / 2;
    return (next + (Math.abs(gap) > .2 ? gap : gap * .1) + END) % END;
  }
  var music = null;
  if (sound && !(Context && window.fetch && window.AbortController)) sound.hidden = true;
  else if (sound) sound.addEventListener('click', function () {
    if (mode !== 'off') { soundOff(.35); return; }
    var mine = ++asked;
    setMode('loading');
    try { audio = audio || new Context(); audio.resume().catch(function () {}); } catch (e) { setMode('off'); return; }
    load().then(function (buffer) {
      if (mine !== asked) return;
      if (film) film.pause();
      music = buffer; still = false; wanted = true; now = 0; setMode('on'); render(0); sync();
    }).catch(function () { if (mine === asked) soundOff(0); });
  });
  if (film) film.addEventListener('play', function () { soundOff(.03); });

  function rest() { soundOff(.2); now = STILL; still = true; wanted = false; render(now); sync(); }
  button.addEventListener('click', function () { if (still) { still = false; now = 0; } wanted = !wanted; sync(); });
  reduce.addEventListener('change', function () { if (reduce.matches) rest(); });
  document.addEventListener('visibilitychange', sync);
  if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { onScreen = e[e.length - 1].isIntersecting; sync(); }, { threshold: .12 }).observe(stage);

  function redraw() { measure(); render(now); }
  if ('ResizeObserver' in window) new ResizeObserver(redraw).observe(stage); else window.addEventListener('resize', redraw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
  measure(); stage.classList.add('is-ready');
  if (reduce.matches) rest(); else { render(0); sync(); }
})();
