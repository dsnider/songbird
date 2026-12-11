// Songbird: listen-and-sing-back game. Needs pitch.js loaded first.
{
'use strict';
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const med = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
const letter = m => NOTE_NAMES[((Math.round(m) % 12) + 12) % 12];
const wrap6 = d => ((d % 12) + 18) % 12 - 6;              // semitone distance folded into [-6, 6)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- saved settings ----------
const KEY = 'songbird.v1';
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
const S = Object.assign({ center: null, view: 'sky', diff: 'easy', octave: 1, best: {} }, load());
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
const DIFF = { easy: { tol: 50, hold: .5, limit: 8 }, medium: { tol: 35, hold: .7, limit: 7 }, hard: { tol: 20, hold: .9, limit: 6 } };
const center = () => (S.center == null ? 64 : S.center);
const D = () => DIFF[S.diff] || DIFF.easy;
const need = () => D().hold * (G.seq.length > 4 ? .55 : G.seq.length > 1 ? .8 : 1);

// ---------- levels ----------
const LEVELS = [
  { id: 'one', name: 'One note', sub: 'Copy the bird', col: '--gold', rounds: 5, make: () => [pick([0, 2, 4, 5, 7, 9])] },
  { id: 'two', name: 'Two notes', sub: 'Up or down?', col: '--coral', rounds: 5, make: () => pick([[0, 4], [4, 0], [4, 7], [7, 4], [0, 7], [7, 0], [2, 4], [4, 2], [5, 4], [0, 2], [7, 9], [9, 7]]) },
  { id: 'three', name: 'Three notes', sub: 'Little patterns', col: '--leaf', rounds: 5, make: () => pick([[0, 2, 4], [4, 2, 0], [7, 4, 0], [0, 4, 7], [4, 7, 4], [7, 5, 4], [0, 4, 2], [4, 5, 7], [7, 9, 7]]) },
  { id: 'tunes', name: 'Tiny tunes', sub: 'Songs you know', col: '--violet', rounds: 3, tunes: true }
];
const TUNES = [
  { name: 'Hot Cross Buns', d: [4, 2, 0] },
  { name: 'Frère Jacques', d: [0, 2, 4, 0] },
  { name: 'Row, Row, Row Your Boat', d: [0, 0, 0, 2, 4] },
  { name: 'Mary Had a Little Lamb', d: [4, 2, 0, 2, 4, 4, 4] },
  { name: 'Twinkle, Twinkle', d: [0, 0, 7, 7, 9, 9, 7] }
];

const STAR = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z';
const starSvg = on => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}" fill="${on ? '#ffc233' : '#e6ecf5'}" stroke="${on ? '#e39a00' : '#cfd8e6'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

// ---------- screens ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id);
  if (id === 'play') { sizeCanvas(); wake(true); } else wake(false);
  if (id === 'home') renderHome();
}
let lock = null;
async function wake(on) {
  try {
    if (on && 'wakeLock' in navigator && !lock) lock = await navigator.wakeLock.request('screen');
    if (!on && lock) { lock.release(); lock = null; }
  } catch (e) { lock = null; }
}

function renderHome() {
  const rows = LEVELS.map((L, i) => {
    const b = S.best[L.id] || 0;
    return `<button class="lv" data-i="${i}" style="--d:var(${L.col}-d)">
      <span class="num" style="background:var(${L.col})">${i + 1}</span>
      <b>${L.name}</b><small>${L.sub}</small>
      <span class="stars">${[0, 1, 2].map(k => starSvg(k < b)).join('')}</span></button>`;
  });
  rows.push(`<button class="lv" id="free" style="--d:#1f63a8"><span class="num" style="background:var(--sky)">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M9 4v11.2A3.5 3 0 1 0 11 18V8l8-2v7.2A3.5 3 0 1 0 21 16V2z"/></svg></span>
    <span><b>Free sing</b><small>Make the bird fly with your voice</small></span></button>`);
  $('#levels').innerHTML = rows.join('');
  $('#voiceChip').innerHTML = S.center == null
    ? 'Find my voice'
    : `My note: <b>${letter(S.center)}</b> · change`;
}

$('#levels').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'free') go(() => startFree());
  else go(() => startLevel(+b.dataset.i));
});
$('#voiceChip').addEventListener('click', () => go(() => show('home'), true));

// Every game entry goes through here: unlock audio + mic inside the tap, then calibrate once.
async function go(fn, forceCal) {
  audio();
  const ok = await startMic();
  if (!ok) return;
  if (S.center == null || forceCal) calibrate(fn);
  else fn();
}

// ---------- audio ----------
let ac = null, master = null, analyser = null, buf = null, micOn = false, micErr = '', stream = null, rebuilt = 0;
function session(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) {} }
function makeCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  ac = new AC();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = .003; comp.release.value = .2;
  master = ac.createGain(); master.gain.value = 1.8;
  master.connect(comp); comp.connect(ac.destination);
  ac.onstatechange = () => { if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume().catch(() => {}); };
}
// Call from every tap: wakes iOS audio, which only starts inside a user gesture.
function audio() {
  if (!ac) { session('play-and-record'); makeCtx(); }
  if (ac.state !== 'running') ac.resume().catch(() => {});
  try { const b = ac.createBuffer(1, 1, ac.sampleRate), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(); } catch (e) {}
  return ac;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && ac && ac.state !== 'running') ac.resume().catch(() => {}); });
async function startMic() {
  if (micOn) return true;
  const msg = $('#micMsg');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    msg.textContent = 'This browser can’t use the microphone here. Try Safari or Chrome.'; msg.hidden = false; return false;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    // Opening the mic on iPhone can change the audio hardware setup and leave an
    // earlier audio context silent, so build a fresh one now that the mic is live.
    const old = ac; makeCtx(); rebuilt++;
    try { old && old.close(); } catch (e) {}
    ac.resume().catch(() => {});
    const src = ac.createMediaStreamSource(stream);
    analyser = ac.createAnalyser(); analyser.fftSize = 2048;
    src.connect(analyser);
    buf = new Float32Array(analyser.fftSize);
    micOn = true; msg.hidden = true;
    if (ac.state !== 'running') ac.resume().catch(() => {});
    return true;
  } catch (e) {
    micErr = (e && e.name) || 'error';
    msg.textContent = micErr === 'NotAllowedError'
      ? 'Songbird needs the microphone to hear you. Allow it in the browser’s settings for this site, then tap a level again.'
      : 'The microphone didn’t start (' + micErr + '). Tap a level to try again.';
    msg.hidden = false; return false;
  }
}

function tone(m, t, dur, vol = .45) {
  const f = midiToFreq(m), g = ac.createGain();
  g.connect(master);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + .03);
  g.gain.setValueAtTime(vol, t + Math.max(.05, dur - .1));
  g.gain.linearRampToValueAtTime(0, t + dur + .06);
  const lfo = ac.createOscillator(), lg = ac.createGain();
  lfo.frequency.value = 5.2;
  lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(8, t + Math.min(.4, dur));
  lfo.connect(lg);
  for (const [h, a] of [[1, 1], [2, .2], [3, .06]]) {
    const o = ac.createOscillator(), og = ac.createGain();
    o.frequency.value = f * h; og.gain.value = a;
    lg.connect(o.detune); o.connect(og); og.connect(g);
    o.start(t); o.stop(t + dur + .12);
  }
  lfo.start(t); lfo.stop(t + dur + .12);
}
function pluck(m, t, vol = .16) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'triangle'; o.frequency.value = midiToFreq(m);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .4);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + .45);
}
const chime = () => { const t = ac.currentTime; [84, 88, 91].forEach((m, i) => pluck(m, t + i * .06)); };
const fanfare = n => { const t = ac.currentTime; [72, 76, 79, 84].slice(0, n + 1).forEach((m, i) => pluck(m, t + i * .13, .2)); };
const oops = () => { const t = ac.currentTime; pluck(60, t, .1); pluck(57, t + .12, .1); };

// ---------- pitch tracking ----------
const V = { midi: null, raw: [], gap: 9, mutedUntil: 0, rms: 0 };
function hear() {
  V.midi = null;
  if (!micOn) return;
  analyser.getFloatTimeDomainData(buf);
  if (performance.now() < V.mutedUntil) { V.raw.length = 0; return; }
  const r = detectPitch(buf, ac.sampleRate, { minFreq: 70, maxFreq: 1100 });
  V.rms = r ? r.rms : 0;
  if (r && r.clarity > .8) {
    const m = freqToMidi(r.freq);
    // a sudden octave jump against recent frames is usually a detector slip: fold it back
    if (V.raw.length) { const last = V.raw[V.raw.length - 1]; if (Math.abs(m - last - 12) < .7 || Math.abs(m - last + 12) < .7) V.raw.push(last); else V.raw.push(m); }
    else V.raw.push(m);
    if (V.raw.length > 3) V.raw.shift();
    V.gap = 0;
  } else if (++V.gap > 4) V.raw.length = 0;
  if (V.raw.length >= 2) V.midi = med(V.raw);
}

// ---------- game state ----------
const G = { mode: null, phase: 'idle', t: 0, lv: 0, round: 0, rounds: 0, seq: [], notes: [], idx: 0, scores: [], tunes: [], listen: [], cal: [], after: null, bubbleT: 0 };

function setTitle(s) { $('#ptitle').textContent = s; }
function bubble(html, secs) {
  const b = $('#bubble');
  if (!html) { b.classList.remove('show'); return; }
  b.innerHTML = html; b.classList.add('show');
  G.bubbleT = secs || 0;
}
function dots() {
  const d = $('#dots');
  if (G.mode !== 'level') { d.innerHTML = ''; return; }
  d.innerHTML = Array.from({ length: G.rounds }, (_, i) => `<i class="${i < G.round ? 'done' : i === G.round ? 'now' : ''}"></i>`).join('');
}
function controls(again, skip, skipLabel) {
  $('#again').style.display = again ? '' : 'none';
  $('#skip').style.display = skip ? '' : 'none';
  if (skipLabel) $('#skip').textContent = skipLabel;
}
function setPhase(p) { G.phase = p; G.t = 0; }

function startLevel(i) {
  const L = LEVELS[i];
  Object.assign(G, { mode: 'level', lv: i, round: 0, rounds: L.rounds, scores: [] });
  if (L.tunes) G.tunes = shuffle(TUNES.slice()).slice(0, L.rounds);
  show('play'); controls(true, true, 'Skip');
  B.x = W * .16; B.y = yOf(center()); trail.length = 0;
  nextRound();
}
function nextRound() {
  const L = LEVELS[G.lv], tonic = center() - 4;
  let d, name = L.name;
  if (L.tunes) { d = G.tunes[G.round].d; name = G.tunes[G.round].name; } else d = L.make();
  G.seq = d.map(x => tonic + x);
  G.notes = G.seq.map(() => ({ hold: 0, first: null, err: 0, errT: 0, ok: false, done: false, score: 0 }));
  G.idx = 0; setTitle(name); dots();
  beginListen(.5);
}
function beginListen(lead) {
  const a = audio(), n = G.seq.length;
  const dur = n > 4 ? .5 : .72, gap = n > 4 ? .1 : .16, t0 = a.currentTime + lead;
  G.listen = G.seq.map((m, i) => ({ m, s: t0 + i * (dur + gap), e: t0 + i * (dur + gap) + dur }));
  for (const L of G.listen) tone(L.m, L.s, dur);
  V.mutedUntil = performance.now() + (G.listen[n - 1].e - a.currentTime + .25) * 1000;
  setPhase('listen');
  bubble(a.state === 'running' ? 'Listen…' : 'Tap “Hear it again”');
}
function finishNote(ok) {
  const n = G.notes[G.idx], d = D();
  n.done = true; n.ok = ok;
  if (ok) {
    const avg = n.errT ? n.err / n.errT : 0;
    n.score = 100 - clamp(avg * .5, 0, 25) - clamp(((n.first || 0) - .5) * 6, 0, 25);
    chime(); burst(starPos(G.idx), 26);
  } else {
    n.score = 45 * clamp(n.hold / need(), 0, 1);
    oops();
  }
  G.idx++;
  if (G.idx >= G.seq.length) endRound(); else setPhase('between');
}
function endRound() {
  const sc = G.notes.reduce((s, n) => s + n.score, 0) / G.notes.length;
  const stars = sc >= 80 ? 3 : sc >= 60 ? 2 : sc >= 30 ? 1 : 0;
  G.scores.push(stars);
  const words = ['Try again!', 'Good!', 'Great!', 'Wow!'][stars];
  bubble([0, 1, 2].map(k => starSvg(k < stars)).join('') + '&nbsp;' + words);
  if (stars) fanfare(stars);
  setPhase('roundEnd');
}
function finishLevel() {
  const L = LEVELS[G.lv], total = G.scores.reduce((a, b) => a + b, 0), max = G.rounds * 3;
  const rating = total >= max * .85 ? 3 : total >= max * .55 ? 2 : total > 0 ? 1 : 0;
  S.best[L.id] = Math.max(S.best[L.id] || 0, rating); save();
  $('#rstars').innerHTML = [0, 1, 2].map(k => starSvg(k < rating)).join('');
  $('#rtitle').textContent = ['Let’s try again!', 'Nice singing!', 'Great job!', 'Amazing singing!'][rating];
  $('#rtext').textContent = `You earned ${total} of ${max} stars.`;
  $('#rnext').style.display = G.lv < LEVELS.length - 1 ? '' : 'none';
  G.mode = null; bubble('');
  show('result'); fanfare(rating);
}

function startFree() {
  Object.assign(G, { mode: 'free' });
  show('play'); setTitle('Free sing'); dots(); controls(false, false);
  B.x = W * .3; trail.length = 0;
  setPhase('free'); bubble('Sing anything!', 2.2);
}
function calibrate(after) {
  Object.assign(G, { mode: 'calib', cal: [], after });
  show('play'); setTitle('Find your voice'); dots(); controls(false, true, 'Skip');
  B.x = W * .5; trail.length = 0;
  setPhase('calib'); bubble('Hum a comfy note: “mmmm”');
}

// ---------- update ----------
function update(dt) {
  hear();
  G.t += dt;
  if (G.bubbleT > 0 && (G.bubbleT -= dt) <= 0) bubble('');
  const d = D();
  if (G.phase === 'listen') {
    const last = G.listen[G.listen.length - 1];
    for (const [i, L] of G.listen.entries()) if (!L.fx && ac.currentTime >= L.s) { L.fx = 1; notesFx(starPos(i)); }
    if (ac.currentTime > last.e + .3) { setPhase('sing'); bubble(G.idx ? 'Keep going!' : 'Your turn!', 1.4); }
  } else if (G.phase === 'sing') {
    const n = G.notes[G.idx], target = G.seq[G.idx];
    if (V.midi != null) {
      const dist = S.octave ? wrap6(V.midi - target) : V.midi - target;
      const c = Math.abs(dist) * 100;
      if (c <= d.tol) {
        n.hold += dt; n.err += c * dt; n.errT += dt;
        if (n.first == null) n.first = G.t;
        if (Math.random() < .35) sparkle(starPos(G.idx));
      } else if (c <= d.tol * 1.6) {
        n.hold += dt * .5; n.err += c * dt * .5; n.errT += dt * .5;   // close: counts at half speed
        if (n.first == null) n.first = G.t;
      }
    }
    if (n.hold >= need()) finishNote(true);
    else if (G.t >= d.limit) finishNote(false);
  } else if (G.phase === 'between') {
    if (G.t > .35) setPhase('sing');
  } else if (G.phase === 'roundEnd') {
    if (G.t > 1.7) {
      G.round++; bubble('');
      if (G.round < G.rounds) nextRound(); else finishLevel();
    }
  } else if (G.phase === 'calib') {
    if (V.midi != null) G.cal.push(V.midi);
    if (G.cal.length >= 70) {
      S.center = clamp(Math.round(med(G.cal)), 48, 79); save();
      chime(); burst({ x: B.x, y: B.y }, 30);
      bubble(`Your note is ${letter(S.center)}!`);
      setPhase('calibDone');
    }
  } else if (G.phase === 'calibDone') {
    if (G.t > 1.4) { bubble(''); const f = G.after; G.after = null; if (f) f(); }
  }
}

// ---------- drawing ----------
const cv = $('#cv'), ctx = cv.getContext('2d');
let W = 390, H = 700, DPR = 1, U = 1, SAT = 0, SAB = 0;
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;height:env(safe-area-inset-top);width:env(safe-area-inset-bottom)';
document.body.appendChild(probe);
function sizeCanvas() {
  SAT = probe.offsetHeight || 0; SAB = probe.offsetWidth || 0;
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = cv.clientWidth || innerWidth; H = cv.clientHeight || innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  U = clamp(Math.min(W, H) / 390, .8, 1.6);
}
const ro = new ResizeObserver(sizeCanvas); ro.observe(cv);

const TOP = () => SAT + 130 * Math.min(U, 1.2), BOT = () => SAB + 110 * Math.min(U, 1.2);
function range() {
  const c = center();
  return G.mode === 'level' ? [c - 6, c + 7] : [c - 9, c + 9];
}
function yOf(m) { const [lo, hi] = range(); return TOP() + (hi - m) / (hi - lo) * (H - TOP() - BOT()); }
function starPos(i) {
  const n = G.seq.length || 1;
  if (S.view === 'tuner') return { x: W * (n === 1 ? .5 : .16 + .68 * i / (n - 1)), y: TOP() + 36 * U };
  return { x: W * (n === 1 ? .7 : .5 + .4 * i / (n - 1)), y: yOf(G.seq[i]) };
}
// what height to show the voice at: fold octaves toward the note we're aiming for
function shownMidi() {
  if (V.midi == null) return null;
  let ref = center();
  if (G.mode === 'level' && G.seq[G.idx] != null) ref = G.seq[G.idx];
  else if (G.mode === 'level') ref = G.seq[G.seq.length - 1];
  return S.octave ? V.midi + 12 * Math.round((ref - V.midi) / 12) : V.midi;
}

const B = { x: 100, y: 300, vy: 0, flap: 0, blink: 0, on: false, happy: 0 };
const trail = [], parts = [];
const clouds = Array.from({ length: 5 }, (_, i) => ({ x: Math.random(), y: .08 + i * .15, s: .6 + Math.random() * .6, v: .004 + Math.random() * .008 }));

function sparkle(p) { parts.push({ x: p.x + (Math.random() - .5) * 40 * U, y: p.y + (Math.random() - .5) * 40 * U, vx: 0, vy: -20, life: .7, max: .7, k: 'dot' }); }
function burst(p, n) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = (60 + Math.random() * 160) * U; parts.push({ x: p.x, y: p.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 1, max: 1, k: Math.random() < .5 ? 'star' : 'dot', c: pick(['#ffc233', '#fff', '#ff7a50', '#7ee0a1']) }); } }
function notesFx(p) { parts.push({ x: p.x + 10 * U, y: p.y - 20 * U, vx: 18, vy: -55, life: 1.1, max: 1.1, k: 'note' }); }

function sky(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2f80d1'); g.addColorStop(.55, '#78c0f0'); g.addColorStop(1, '#c8ecfc');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun (only when no stars need that corner)
  if (G.mode !== 'level') {
  const sx = W * .86, sy = H * .13, sr = 46 * U;
  const sg = ctx.createRadialGradient(sx, sy, sr * .4, sx, sy, sr * 2.4);
  sg.addColorStop(0, 'rgba(255,230,140,.55)'); sg.addColorStop(1, 'rgba(255,230,140,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, sr * 2.4, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(sx, sy, sr * .62, 0, 7); ctx.fill();
  }
  // clouds
  for (const c of clouds) {
    if (!reduced) c.x += c.v / 60;
    if (c.x > 1.25) c.x = -.25;
    cloud(c.x * W, c.y * H, 34 * U * c.s, 'rgba(255,255,255,.75)');
  }
  // hills
  hill(H - BOT() * .52, '#7fd39b', 0.9, 20, t * .0);
  hill(H - BOT() * .3, '#4fbf7a', 1.4, 14, 1.7);
}
function cloud(x, y, r, col) {
  ctx.fillStyle = col; ctx.beginPath();
  for (const [dx, dy, k] of [[0, 0, 1], [.9, .2, .75], [-.9, .25, .65], [.2, .45, .8]]) { const cx = x + dx * r, cy = y + dy * r; ctx.moveTo(cx + k * r, cy); ctx.arc(cx, cy, k * r, 0, Math.PI * 2); }
  ctx.fill();
}
function hill(base, col, f, amp, ph) {
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W + 10; x += 10) ctx.lineTo(x, base - Math.sin(x / W * Math.PI * f + ph) * amp * U - amp * U);
  ctx.lineTo(W, H); ctx.fill();
}
function lanes() {
  const [lo, hi] = range(), tonic = center() - 4;
  ctx.font = `600 ${13 * U}px Fredoka, system-ui, sans-serif`; ctx.textBaseline = 'middle';
  for (let m = Math.ceil(lo); m <= hi; m++) {
    const deg = ((m - tonic) % 12 + 12) % 12;
    if (![0, 2, 4, 5, 7, 9, 11].includes(deg)) continue;
    const y = yOf(m);
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = deg === 0 ? 2 : 1;
    ctx.setLineDash([4 * U, 8 * U]); ctx.beginPath(); ctx.moveTo(34 * U, y); ctx.lineTo(W, y); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(letter(m), 10 * U, y);
  }
}
function starShape(x, y, r, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5, rr = i % 2 ? r * .46 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath();
}
function drawStars(now) {
  const n = G.seq.length, d = D();
  for (let i = 0; i < n; i++) {
    const p = starPos(i), N = G.notes[i];
    const cur = (G.phase === 'sing' || G.phase === 'between') && i === G.idx;
    const L = G.listen[i];
    const playing = G.phase === 'listen' && L && ac.currentTime >= L.s && ac.currentTime <= L.e;
    let r = (n > 4 ? 15 : 19) * U;
    if (cur) r *= 1.35 + Math.sin(now / 180) * .05;
    if (playing) r *= 1.5;
    if (cur || playing) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.4);
      g.addColorStop(0, 'rgba(255,240,170,.85)'); g.addColorStop(1, 'rgba(255,240,170,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.4, 0, 7); ctx.fill();
    }
    starShape(p.x, p.y + 2 * U, r); ctx.fillStyle = 'rgba(23,48,90,.18)'; ctx.fill();
    starShape(p.x, p.y, r);
    if (N.done && N.ok) { ctx.fillStyle = '#ffc233'; ctx.fill(); ctx.strokeStyle = '#e39a00'; }
    else if (N.done) { ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.fill(); ctx.strokeStyle = 'rgba(23,48,90,.25)'; }
    else if (cur || playing) { ctx.fillStyle = '#fff6cf'; ctx.fill(); ctx.strokeStyle = '#ffc233'; }
    else { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,1)'; }
    ctx.lineWidth = 2.5 * U; ctx.lineJoin = 'round'; ctx.stroke();
    if (cur) { // hold progress ring
      const f = clamp(N.hold / need(), 0, 1), rr = r * 1.45;
      ctx.lineWidth = 5 * U; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, 7); ctx.stroke();
      if (f > 0) { ctx.strokeStyle = '#3fae6a'; ctx.beginPath(); ctx.arc(p.x, p.y, rr, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke(); }
      // time left: thin outer ring
      const tl = 1 - clamp(G.t / d.limit, 0, 1);
      ctx.lineWidth = 2 * U; ctx.strokeStyle = 'rgba(23,48,90,.25)';
      ctx.beginPath(); ctx.arc(p.x, p.y, rr + 8 * U, -Math.PI / 2, -Math.PI / 2 + tl * Math.PI * 2); ctx.stroke();
    }
  }
}
function band() {
  if (!(G.phase === 'sing' || G.phase === 'between') || G.idx >= G.seq.length) return;
  const t = G.seq[G.idx], tol = D().tol / 100;
  const y1 = yOf(t + tol), y2 = yOf(t - tol);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(255,240,170,0)'); g.addColorStop(.5, 'rgba(255,240,170,.28)'); g.addColorStop(1, 'rgba(255,240,170,.45)');
  ctx.fillStyle = g; ctx.fillRect(0, y1, W, y2 - y1);
}
function bird(x, y, s, now) {
  const flapRate = B.on ? 16 : 4;
  B.flap += flapRate / 60;
  const w = Math.sin(B.flap) * (B.on ? .9 : .25);
  const happy = B.happy;
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  const tilt = clamp(B.vy * .0016, -.35, .35);
  ctx.rotate(tilt);
  // shadow-ish outline
  ctx.fillStyle = '#f29d14';
  ctx.beginPath(); ctx.moveTo(-30, 2); ctx.lineTo(-52, -10); ctx.lineTo(-46, 6); ctx.lineTo(-54, 16); ctx.lineTo(-28, 12); ctx.fill(); // tail
  ctx.fillStyle = '#ffc233'; ctx.beginPath(); ctx.ellipse(0, 0, 34, 29, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff0bf'; ctx.beginPath(); ctx.ellipse(6, 9, 20, 15, 0, 0, 7); ctx.fill();
  // wing
  ctx.save(); ctx.translate(-6, -2); ctx.rotate(-.2 - w * .8); ctx.scale(1, 1 - Math.abs(w) * .35);
  ctx.fillStyle = '#f5a300'; ctx.beginPath(); ctx.ellipse(-4, -6, 18, 11, -.3, 0, 7); ctx.fill(); ctx.restore();
  // eye
  B.blink -= 1 / 60; if (B.blink < -3.5) B.blink = .12;
  ctx.fillStyle = '#17305a';
  if (happy > .5) { ctx.lineWidth = 3; ctx.strokeStyle = '#17305a'; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(14, -7, 5, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
  else if (B.blink > 0) { ctx.fillRect(9, -8, 10, 2.5); }
  else { ctx.beginPath(); ctx.arc(14, -8, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(15.8, -9.8, 1.8, 0, 7); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,143,106,.55)'; ctx.beginPath(); ctx.arc(18, 3, 4.5, 0, 7); ctx.fill();
  // beak (opens while singing)
  const open = B.on ? 4 + Math.sin(now / 70) * 2 : 0;
  ctx.fillStyle = '#ff7a50';
  ctx.beginPath(); ctx.moveTo(29, -6); ctx.lineTo(45, -1 - open * .3); ctx.lineTo(29, 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(29, 2); ctx.lineTo(42, 3 + open); ctx.lineTo(29, 6); ctx.fill();
  ctx.restore();
}
function hint(x, y, dir, now) {
  // dir -1 = voice is low, so point up; +1 = voice is high, so point down
  const s = U, yy = y + dir * 54 * s + Math.sin(now / 160) * 4 * s;
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(23,48,90,.25)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, yy + dir * 14 * s); ctx.lineTo(x + 13 * s, yy - dir * 4 * s); ctx.lineTo(x + 5 * s, yy - dir * 4 * s);
  ctx.lineTo(x + 5 * s, yy - dir * 14 * s); ctx.lineTo(x - 5 * s, yy - dir * 14 * s); ctx.lineTo(x - 5 * s, yy - dir * 4 * s); ctx.lineTo(x - 13 * s, yy - dir * 4 * s);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.font = `600 ${14 * U}px Fredoka, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff'; ctx.fillText(dir < 0 ? 'higher' : 'lower', x, yy + dir * 30 * s);
  ctx.textAlign = 'start';
}
function particles(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.k === 'note' ? 0 : 160) * dt;
    const a = clamp(p.life / p.max, 0, 1); ctx.globalAlpha = a;
    if (p.k === 'note') { ctx.fillStyle = '#fff'; ctx.font = `700 ${26 * U}px system-ui, sans-serif`; ctx.fillText('♪', p.x, p.y); }
    else if (p.k === 'star') { starShape(p.x, p.y, 7 * U, p.life * 6); ctx.fillStyle = p.c; ctx.fill(); }
    else { ctx.fillStyle = p.c || '#fff9d8'; ctx.beginPath(); ctx.arc(p.x, p.y, 3.2 * U, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}
function drawTrail(now) {
  const speed = 110 * U;
  while (trail.length && B.x - (now - trail[0].t) / 1000 * speed < -10) trail.shift();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i];
    if (b.t - a.t > 120) continue;
    const xa = B.x - 30 * U - (now - a.t) / 1000 * speed, xb = B.x - 30 * U - (now - b.t) / 1000 * speed;
    ctx.strokeStyle = b.hit ? 'rgba(255,214,90,.95)' : 'rgba(255,255,255,.75)';
    ctx.lineWidth = (b.hit ? 7 : 5) * U;
    ctx.beginPath(); ctx.moveTo(xa, a.y); ctx.lineTo(xb, b.y); ctx.stroke();
  }
}

function drawSky(now, dt) {
  sky(now);
  lanes();
  if (G.mode === 'level') { band(); drawStars(now); }
  // bird target position
  const sm = shownMidi();
  B.on = sm != null;
  let tx = W * .3;
  if (G.mode === 'level') {
    if (G.phase === 'listen' || G.phase === 'roundEnd') tx = W * .18;
    else { const p = starPos(Math.min(G.idx, G.seq.length - 1)); tx = Math.max(W * .18, p.x - 64 * U); }
  } else if (G.mode === 'calib') tx = W * .5;
  B.x += (tx - B.x) * Math.min(1, dt * 4);
  const [lo, hi] = range();
  let hit = false, dir = 0;
  if (sm != null) {
    const ty = yOf(clamp(sm, lo - .6, hi + .6));
    const ny = B.y + (ty - B.y) * Math.min(1, dt * 18);
    B.vy = (ny - B.y) / Math.max(dt, .001); B.y = ny;
    if (G.mode === 'level' && G.phase === 'sing') {
      const t = G.seq[G.idx], dist = S.octave ? wrap6(V.midi - t) : V.midi - t;
      hit = Math.abs(dist) * 100 <= D().tol; dir = hit ? 0 : (dist < 0 ? -1 : 1);
    } else if (G.mode === 'free') hit = Math.abs(sm - Math.round(sm)) < .2;
    trail.push({ y: B.y, t: now, hit });
  } else B.vy *= .9;
  B.happy += ((hit ? 1 : 0) - B.happy) * Math.min(1, dt * 8);
  drawTrail(now);
  const bob = B.on || reduced ? 0 : Math.sin(now / 400) * 4 * U;
  bird(B.x, B.y + bob, U * (G.mode === 'calib' ? 1.5 : 1), now);
  if (dir) hint(B.x, B.y, dir, now);
  if (G.mode === 'free' || G.mode === 'calib') noteLabel(sm);
  if (G.mode === 'calib' && G.phase === 'calib') {
    const f = clamp(G.cal.length / 70, 0, 1), r = 62 * U * 1.2;
    ctx.lineWidth = 7 * U; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.arc(B.x, B.y, r, 0, 7); ctx.stroke();
    if (f) { ctx.strokeStyle = '#ffc233'; ctx.beginPath(); ctx.arc(B.x, B.y, r, -Math.PI / 2, -Math.PI / 2 + f * 6.283); ctx.stroke(); }
  }
}
function noteLabel(sm) {
  if (sm == null) return;
  ctx.font = `700 ${56 * U}px Fredoka, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const ly = G.mode === 'calib' ? H - SAB - 96 * U : H - SAB - 26 * U;
  ctx.fillStyle = 'rgba(23,48,90,.2)'; ctx.fillText(letter(V.midi), W / 2, ly + 3);
  ctx.fillStyle = '#fff'; ctx.fillText(letter(V.midi), W / 2, ly);
  ctx.textAlign = 'start';
}

// Tuner view: a gauge that shows how far the voice is from the target
const T = { a: 0 };
function drawTuner(now, dt) {
  sky(now);
  if (G.mode === 'level') drawStars(now);
  const cx = W / 2, cy = H * .62, R = Math.min(W * .38, H * .3, 200 * U);
  let target = null, dist = null, tolS = D().tol / 100;
  if (G.mode === 'level' && G.idx < G.seq.length) target = G.seq[G.idx];
  if (V.midi != null) {
    if (target != null && (G.phase === 'sing' || G.phase === 'between')) dist = S.octave ? wrap6(V.midi - target) : V.midi - target;
    else if (G.mode !== 'level') { dist = V.midi - Math.round(V.midi); tolS = .15; }
  }
  const span = target != null ? 2 : .5;   // gauge edge = 2 semitones (game) or half a step (free)
  const A = 1.25;                          // radians from centre to each end
  const want = dist == null ? T.a * .9 : clamp(dist / span, -1, 1) * A;
  T.a += (want - T.a) * Math.min(1, dt * 14);
  // arcs
  const arc = (a0, a1, col, w) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2 + a0, -Math.PI / 2 + a1); ctx.stroke(); };
  ctx.lineCap = 'butt';
  arc(-A, A, 'rgba(255,255,255,.55)', 30 * U);
  const g = tolS / span * A;
  arc(-A, -g * 2, '#ff9b7a', 22 * U); arc(g * 2, A, '#ff9b7a', 22 * U);
  arc(-g * 2, -g, '#ffd45e', 22 * U); arc(g, g * 2, '#ffd45e', 22 * U);
  arc(-g, g, '#3fae6a', 26 * U);
  ctx.font = `600 ${15 * U}px Fredoka, system-ui, sans-serif`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  ctx.fillText('too low', cx + Math.sin(-A) * R, cy - Math.cos(-A) * R + 40 * U);
  ctx.fillText('too high', cx + Math.sin(A) * R, cy - Math.cos(A) * R + 40 * U);
  // needle: a dotted string from the hub to the bird, who rides along the arc
  const br = R * .66, bx = cx + Math.sin(T.a) * br, by = cy - Math.cos(T.a) * br;
  ctx.strokeStyle = dist == null ? 'rgba(255,255,255,.5)' : '#fff'; ctx.lineWidth = 4 * U; ctx.lineCap = 'round';
  ctx.setLineDash([2 * U, 9 * U]); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#17305a'; ctx.beginPath(); ctx.arc(cx, cy, 10 * U, 0, 7); ctx.fill();
  // big label
  const hit = dist != null && Math.abs(dist) <= tolS;
  const label = target != null ? letter(target) : (V.midi != null ? letter(V.midi) : '–');
  const ly = cy + 62 * U, lr = 38 * U;
  ctx.fillStyle = 'rgba(23,48,90,.18)'; ctx.beginPath(); ctx.arc(cx, ly + 4 * U, lr, 0, 7); ctx.fill();
  ctx.fillStyle = hit ? '#ffc233' : '#fff'; ctx.beginPath(); ctx.arc(cx, ly, lr, 0, 7); ctx.fill();
  ctx.font = `700 ${44 * U}px Fredoka, system-ui, sans-serif`; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#17305a'; ctx.fillText(label, cx, ly + 2 * U);
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 ${21 * U}px Fredoka, system-ui, sans-serif`;
  ctx.shadowColor = 'rgba(23,48,90,.35)'; ctx.shadowOffsetY = 2;
  let msg = '';
  if (G.mode === 'level' && G.phase === 'sing') msg = dist == null ? 'Sing the star note' : hit ? 'Hold it…' : dist < 0 ? 'Go higher' : 'Go lower';
  else if (G.mode !== 'level' && dist != null) msg = hit ? 'Right on!' : dist < 0 ? 'a little low' : 'a little high';
  ctx.fillStyle = '#fff'; ctx.fillText(msg, cx, ly + lr + 32 * U);
  ctx.shadowColor = 'transparent'; ctx.shadowOffsetY = 0;
  ctx.textAlign = 'start';
  B.happy += ((hit ? 1 : 0) - B.happy) * Math.min(1, dt * 8); B.on = V.midi != null; B.vy = 0;
  bird(bx, by, U * .85, now);
  if (hit && Math.random() < .3) sparkle({ x: bx, y: by });
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if ($('#play').classList.contains('on')) {
    update(dt);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (S.view === 'tuner' && G.mode === 'level') drawTuner(now, dt); else if (S.view === 'tuner' && G.mode === 'free') drawTuner(now, dt); else drawSky(now, dt);
    particles(dt);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- buttons ----------
$('#quit').addEventListener('click', () => { G.mode = null; setPhase('idle'); bubble(''); show('home'); });
$('#again').addEventListener('click', () => {
  if (G.mode !== 'level' || G.phase === 'listen' || G.phase === 'roundEnd') return;
  beginListen(.25);
});
$('#skip').addEventListener('click', () => {
  if (G.mode === 'calib') { if (S.center == null) { S.center = 64; save(); } const f = G.after; G.after = null; bubble(''); f && f(); return; }
  if (G.mode === 'level' && (G.phase === 'sing' || G.phase === 'between')) finishNote(false);
});
$('#rnext').addEventListener('click', () => go(() => startLevel(Math.min(G.lv + 1, LEVELS.length - 1))));
$('#ragain').addEventListener('click', () => go(() => startLevel(G.lv)));
$('#rhome').addEventListener('click', () => show('home'));

// settings
function syncSheet() {
  for (const seg of document.querySelectorAll('.seg')) {
    const k = seg.dataset.k;
    for (const b of seg.children) b.setAttribute('aria-pressed', String(String(S[k]) === b.dataset.v));
  }
  const ua = navigator.userAgent;
  $('#diag').textContent = [
    'Microphone: ' + (micOn ? 'on' : micErr ? 'blocked (' + micErr + ')' : 'not started yet'),
    ac ? 'Sound: ' + ac.state + ' · ' + ac.sampleRate + ' Hz' + (navigator.audioSession ? ' · session ' + navigator.audioSession.type : '') + (rebuilt ? ' · rebuilt' : '') : 'Sound: not started yet',
    'My note: ' + (S.center == null ? 'not set' : letter(S.center) + (Math.floor(S.center / 12) - 1)),
    'Secure page: ' + (isSecureContext ? 'yes' : 'no'),
    /iPhone|iPad/.test(ua) ? 'Device: ' + (/iPad/.test(ua) ? 'iPad' : 'iPhone') : ''
  ].filter(Boolean).join('\n');
}
$('#gear').addEventListener('click', () => { syncSheet(); $('#sheet').hidden = false; });
$('#close').addEventListener('click', () => { $('#sheet').hidden = true; renderHome(); });
$('#sheet').addEventListener('click', e => {
  if (e.target.id === 'sheet') { $('#sheet').hidden = true; renderHome(); return; }
  const b = e.target.closest('.seg button'); if (!b) return;
  const k = b.parentElement.dataset.k;
  S[k] = k === 'octave' ? +b.dataset.v : b.dataset.v; save(); syncSheet();
});
$('#recal').addEventListener('click', () => { $('#sheet').hidden = true; go(() => show('home'), true); });
$('#testsnd').addEventListener('click', () => {
  const a = audio(); const t = a.currentTime + .05;
  [60, 64, 67, 72].forEach((m, i) => tone(m, t + i * .28, .26));
  setTimeout(syncSheet, 300); setTimeout(syncSheet, 1500);
});
$('#reset').addEventListener('click', () => { S.best = {}; save(); $('#reset').textContent = 'Stars cleared'; setTimeout(() => $('#reset').textContent = 'Clear stars', 1500); });

renderHome();
window.songbird = { G, S, V };   // handy for debugging from the console
}
