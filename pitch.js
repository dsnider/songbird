// Songbird pitch detection (YIN). Works on a Float32Array of samples.
// Returns {freq, clarity} or null when there's no clear pitch.
function detectPitch(buf, sampleRate, opts) {
  opts = opts || {};
  const minF = opts.minFreq || 70, maxF = opts.maxFreq || 1200;
  const thresh = opts.threshold || 0.15;
  const N = buf.length;
  const maxT = Math.min(Math.floor(sampleRate / minF), Math.floor(N / 2));
  const minT = Math.max(2, Math.floor(sampleRate / maxF));
  const W = N - maxT;

  let rms = 0;
  for (let i = 0; i < N; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / N);
  if (rms < (opts.minRms || 0.004)) return null;

  const cmnd = new Float32Array(maxT + 2);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxT + 1; tau++) {
    let s = 0;
    for (let j = 0; j < W; j++) {
      const d = buf[j] - buf[j + tau];
      s += d * d;
    }
    running += s;
    cmnd[tau] = running > 0 ? (s * tau) / running : 1;
  }

  let tau = -1;
  for (let t = minT; t <= maxT; t++) {
    if (cmnd[t] < thresh) {
      while (t + 1 <= maxT && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;

  // Parabolic interpolation for sub-sample accuracy
  const x0 = cmnd[tau - 1], x1 = cmnd[tau], x2 = cmnd[tau + 1];
  const a = (x0 + x2 - 2 * x1) / 2, b = (x2 - x0) / 2;
  const better = a ? tau - b / (2 * a) : tau;
  return { freq: sampleRate / better, clarity: 1 - x1, rms };
}

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
function freqToMidi(f) { return 69 + 12 * Math.log2(f / 440); }
function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function midiName(m) {
  const r = Math.round(m);
  return NOTE_NAMES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
}

if (typeof module !== 'undefined') module.exports = { detectPitch, freqToMidi, midiToFreq, midiName };
