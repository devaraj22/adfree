import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Generates a clean, royalty-free 45-second 48kHz stereo soundtrack +
 * frame-synced tactile UI SFX for the AdFree Chrome Web Store promo video.
 * Zero external packages or samples required.
 */
const SAMPLE_RATE = 48000;
const DURATION_SEC = 45.0;
const TOTAL_SAMPLES = Math.floor(SAMPLE_RATE * DURATION_SEC);
const BPM = 112;
const BEAT_SEC = 60 / BPM;

export function generatePromoAudio(outPath, typedUrlLength = 26) {
  const left = new Float32Array(TOTAL_SAMPLES);
  const right = new Float32Array(TOTAL_SAMPLES);

  // Deterministic PRNG so audio renders identically every time
  let seed = 0x51a9c3;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  const addStereo = (startSec, durSec, fn, pan = 0) => {
    const startIdx = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
    const endIdx = Math.min(TOTAL_SAMPLES, Math.floor((startSec + durSec) * SAMPLE_RATE));
    const lGain = Math.cos(((pan + 1) * Math.PI) / 4);
    const rGain = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = startIdx; i < endIdx; i++) {
      const t = (i - startIdx) / SAMPLE_RATE;
      const sample = fn(t, durSec);
      left[i] += sample * lGain;
      right[i] += sample * rGain;
    }
  };

  // --- SFX Primitives ---
  const addPop = (at, freq = 520, amp = 0.22, pan = 0) => {
    addStereo(
      at,
      0.095,
      (t) => {
        const env = Math.exp(-t * 38) * Math.min(1, t / 0.004);
        const f = freq * (1 + 0.6 * Math.exp(-t * 45));
        return Math.sin(2 * Math.PI * f * t) * env * amp;
      },
      pan
    );
  };

  const addTick = (at, freq = 1400, amp = 0.14, pan = 0) => {
    addStereo(
      at,
      0.04,
      (t) => {
        const env = Math.exp(-t * 110) * Math.min(1, t / 0.0015);
        return (Math.sin(2 * Math.PI * freq * t) + 0.35 * rand()) * env * amp;
      },
      pan
    );
  };

  const addMouseClick = (at, amp = 0.26) => {
    addStereo(at, 0.032, (t) => {
      const env = Math.exp(-t * 160);
      return (Math.sin(2 * Math.PI * 1950 * t) * 0.55 + rand() * 0.45) * env * amp;
    });
    addStereo(at + 0.036, 0.025, (t) => {
      const env = Math.exp(-t * 190);
      return (Math.sin(2 * Math.PI * 1350 * t) * 0.5 + rand() * 0.35) * env * (amp * 0.65);
    });
  };

  const addToggleSnap = (at, amp = 0.28) => {
    addStereo(at, 0.06, (t) => {
      const env = Math.exp(-t * 95);
      return (Math.sin(2 * Math.PI * 820 * t) * 0.6 + rand() * 0.4) * env * amp;
    });
    addStereo(at + 0.028, 0.14, (t) => {
      const env = Math.exp(-t * 24) * Math.min(1, t / 0.003);
      return (
        (Math.sin(2 * Math.PI * 659.25 * t) + 0.5 * Math.sin(2 * Math.PI * 987.77 * t)) *
        env *
        (amp * 0.55)
      );
    });
  };

  const addKeystroke = (at, pan = 0) => {
    const pitch = 2100 + rand() * 550;
    addStereo(
      at,
      0.028,
      (t) => {
        const env = Math.exp(-t * 200) * Math.min(1, t / 0.001);
        return (rand() * 0.65 + Math.sin(2 * Math.PI * pitch * t) * 0.35) * env * 0.16;
      },
      pan
    );
  };

  const addChime = (at, freqs, dur = 1.1, amp = 0.11) => {
    freqs.forEach((f, idx) => {
      addStereo(
        at + idx * 0.035,
        dur,
        (t) => {
          const env = Math.exp(-t * 3.4) * Math.min(1, t / 0.012);
          return (
            (Math.sin(2 * Math.PI * f * t) + 0.22 * Math.sin(4 * Math.PI * f * t)) *
            env *
            amp
          );
        },
        (idx - (freqs.length - 1) / 2) * 0.35
      );
    });
  };

  const addSwoosh = (at, dur = 1.2, lowToHigh = true, amp = 0.22) => {
    let lp = 0;
    let bp = 0;
    const startIdx = Math.max(0, Math.floor(at * SAMPLE_RATE));
    const endIdx = Math.min(TOTAL_SAMPLES, Math.floor((at + dur) * SAMPLE_RATE));
    for (let i = startIdx; i < endIdx; i++) {
      const p = (i - startIdx) / (endIdx - startIdx);
      const shape = Math.sin(Math.PI * p) ** 1.4;
      const cutoff = lowToHigh
        ? 0.02 + 0.26 * (p ** 1.6)
        : 0.28 - 0.24 * (p ** 1.2);
      const n = rand();
      lp += cutoff * (n - lp);
      bp = bp * 0.72 + (n - lp) * 0.28;
      const val = bp * shape * amp;
      const pan = lowToHigh ? p * 0.7 - 0.35 : 0;
      left[i] += val * Math.cos(((pan + 1) * Math.PI) / 4);
      right[i] += val * Math.sin(((pan + 1) * Math.PI) / 4);
    }
  };

  // --- Minimal Upbeat Electronic Music Bed (112 BPM, Fmaj7 - G6 - Em7 - Am7) ---
  const chords = [
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [196.0, 246.94, 293.66, 329.63], // G6
    [164.81, 196.0, 246.94, 293.66], // Em7
    [220.0, 261.63, 329.63, 392.0],  // Am7
  ];
  const barSec = BEAT_SEC * 4;
  const totalBars = Math.ceil(DURATION_SEC / barSec);

  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = bar * barSec;
    const chord = chords[bar % chords.length];
    const inHook = barStart < 2.9;
    const inTyping = barStart >= 33.0 && barStart < 37.8;
    const inOutro = barStart >= 38.0;

    // Warm subtle pad (drops in slightly quieter on hook & typing)
    const padAmp = inHook ? 0.022 : inTyping ? 0.026 : inOutro ? 0.048 : 0.036;
    chord.forEach((freq, idx) => {
      addStereo(
        barStart,
        barSec * 1.02,
        (t) => {
          const attack = Math.min(1, t / 0.18);
          const release = t > barSec * 0.78 ? Math.max(0, 1 - (t - barSec * 0.78) / (barSec * 0.24)) : 1;
          const vibrato = 1 + 0.002 * Math.sin(2 * Math.PI * 3.5 * t);
          return Math.sin(2 * Math.PI * freq * vibrato * t) * attack * release * padAmp;
        },
        (idx - 1.5) * 0.28
      );
    });

    // Soft rhythmic pulse (kick + pluck + gentle hat) from 3.0s to 43.2s
    for (let b = 0; b < 4; b++) {
      const beatAt = barStart + b * BEAT_SEC;
      if (beatAt >= 43.6) continue;
      if (beatAt >= 3.0 && !inTyping) {
        // Gentle warm kick on beats 0 and 2 (all 4 during high-energy middle)
        const kickAmp = b % 2 === 0 ? 0.16 : 0.095;
        addStereo(beatAt, 0.2, (t) => {
          const f = 48 + 92 * Math.exp(-t * 28);
          const env = Math.exp(-t * 14) * Math.min(1, t / 0.004);
          return Math.sin(2 * Math.PI * f * t) * env * kickAmp;
        });

        // Crisp quiet off-beat shaker
        const hatAt = beatAt + BEAT_SEC * 0.5;
        if (hatAt < 43.4) {
          addStereo(
            hatAt,
            0.045,
            (t) => rand() * Math.exp(-t * 85) * 0.032,
            b % 2 === 0 ? -0.25 : 0.25
          );
        }
      }

      // Soft melodic marimba-like pluck arpeggio
      if (beatAt >= 3.0 && beatAt < 42.8) {
        const note = chord[(b + bar) % chord.length] * (b === 3 ? 2 : 1);
        const pluckAmp = inTyping ? 0.025 : 0.046;
        addStereo(
          beatAt,
          0.32,
          (t) => {
            const env = Math.exp(-t * 10.5) * Math.min(1, t / 0.006);
            return (
              (Math.sin(2 * Math.PI * note * t) + 0.18 * Math.sin(4 * Math.PI * note * t)) *
              env *
              pluckAmp
            );
          },
          ((b % 2) * 2 - 1) * 0.24
        );
      }
    }
  }

  // --- Frame-Synced Scene SFX ---
  // Scene 1: Chaos pop-ups entering (0:00 - 0:03)
  [0.22, 0.52, 0.85, 1.18, 1.5, 1.85, 2.15].forEach((t, i) => {
    addPop(t, 360 + i * 48, 0.17, ((i % 2) * 2 - 1) * 0.45);
  });

  // Scene 2: Brand reveal snap to white (0:03)
  addSwoosh(2.85, 0.65, true, 0.26);
  addChime(3.05, [349.23, 440.0, 523.25, 659.25], 1.35, 0.11);

  // Scene 3: 3-card feature grid (0:07 - 0:13)
  addPop(7.15, 480, 0.15, -0.45);
  addPop(7.42, 540, 0.15, 0);
  addPop(7.68, 600, 0.15, 0.45);
  addSwoosh(9.2, 0.35, false, 0.14); // Pop-up bounces off
  addPop(10.35, 680, 0.14, 0);       // Cookie banner collapses
  addMouseClick(11.45, 0.22);        // Cursor clicks tracker
  addPop(11.65, 860, 0.13, 0.4);

  // Scene 4: Video streaming (0:13 - 0:17)
  addMouseClick(13.35, 0.18);
  addChime(14.15, [523.25, 659.25], 0.55, 0.09);

  // Scene 5: Safe browsing (0:17 - 0:21)
  addPop(17.65, 410, 0.15, -0.4);
  addPop(18.12, 460, 0.15, 0.4);
  addPop(18.58, 510, 0.15, 0);
  addChime(19.1, [523.25, 659.25, 783.99], 0.85, 0.1);

  // Scene 6: Before / After wipe swoosh (0:21 - 0:25)
  addSwoosh(21.4, 2.7, true, 0.21);
  addChime(24.15, [659.25, 880.0], 0.6, 0.075);

  // Scene 7: Real rules counter roll-up (0:25 - 0:29)
  for (let i = 0; i < 18; i++) {
    const p = i / 17;
    const at = 25.25 + p * 2.15;
    addTick(at, 950 + p * 1150, 0.075 + p * 0.035, (i % 2 === 0 ? -0.15 : 0.15));
  }
  addChime(27.5, [523.25, 659.25, 1046.5], 0.9, 0.11);

  // Scene 8: Toolbar click + popup + toggle snap ON (0:29 - 0:33)
  addMouseClick(30.2, 0.26);
  addPop(30.42, 620, 0.12, 0.25);
  addToggleSnap(31.7, 0.3);

  // Scene 9: URL typing (0:33.5 - 0:36.2)
  const chars = Math.max(8, Math.min(48, typedUrlLength));
  const typeStart = 33.6;
  const typeDur = 2.45;
  for (let i = 0; i < chars; i++) {
    const at = typeStart + (i / chars) * typeDur;
    addKeystroke(at, ((i % 3) - 1) * 0.18);
  }
  addChime(36.35, [523.25, 783.99, 1046.5], 0.8, 0.09);

  // Scene 10: Final CTA chord swell (0:38 - 0:45)
  addSwoosh(37.9, 0.5, true, 0.18);
  addChime(38.2, [174.61, 261.63, 349.23, 440.0, 523.25, 659.25], 3.8, 0.075);
  addPop(39.4, 720, 0.16, 0);

  // --- Soft Master Limiter & Fade In/Out ---
  let peak = 0;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const t = i / SAMPLE_RATE;
    const fadeIn = Math.min(1, t / 0.18);
    const fadeOut = t > DURATION_SEC - 1.4 ? Math.max(0, (DURATION_SEC - t) / 1.4) : 1;
    const env = fadeIn * fadeOut;
    left[i] = Math.tanh(left[i] * 1.15) * env;
    right[i] = Math.tanh(right[i] * 1.15) * env;
    const ap = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (ap > peak) peak = ap;
  }

  const targetPeak = 0.84; // ~ -1.5 dBFS
  const norm = peak > 0 ? targetPeak / peak : 1;

  // Write 48kHz 16-bit stereo WAV
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = TOTAL_SAMPLES * numChannels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * numChannels * bytesPerSample, 28);
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const l = Math.max(-32767, Math.min(32767, Math.round(left[i] * norm * 32767)));
    const r = Math.max(-32767, Math.min(32767, Math.round(right[i] * norm * 32767)));
    buf.writeInt16LE(l, offset);
    buf.writeInt16LE(r, offset + 2);
    offset += 4;
  }

  writeFileSync(outPath, buf);
  return { outPath, bytes: buf.length, durationSec: DURATION_SEC };
}

// Allow standalone invocation
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const out = resolve(process.cwd(), 'store-assets', 'video', 'audio.wav');
  const res = generatePromoAudio(out);
  console.log(`Generated audio: ${res.outPath} (${(res.bytes / 1024 / 1024).toFixed(2)} MiB, ${res.durationSec}s)`);
}
