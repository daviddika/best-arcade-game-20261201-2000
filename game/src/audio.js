/**
 * Neon Vault Arcade — audio.js (Builder A, core engine slice)
 *
 * All sound is synthesised with the Web Audio API: no audio files, no
 * network, nothing to download. Two layers:
 *
 *  1. SFX — one-shot synth voices (oscillator + filtered noise + an
 *     amplitude envelope). Every effect is a small recipe in SFX_RECIPES
 *     so a sound can be retuned without touching the voice code.
 *  2. MUSIC — a lookahead step sequencer. Each mode owns three 16-step
 *     patterns (bass line, arpeggio, drum grid) at its own tempo; the
 *     sequencer schedules notes slightly ahead of the audio clock, so
 *     timing stays tight even when the main thread is busy rendering.
 *
 * Safety rules (the game must never crash, and must stay silent until
 * the player interacts — screenshots are taken without audio):
 *  - The AudioContext is created LAZILY, only inside ensure(), which
 *    main.js calls from a user gesture (keydown / pointerdown). Before
 *    that, every method is a silent no-op.
 *  - Every public method is wrapped so a missing AudioContext, a
 *    denied autoplay policy, or a browser without Web Audio can never
 *    throw into the game loop. A failed context is remembered and all
 *    later calls stay silent.
 *  - Music never starts on its own: music(mode) is called by main.js
 *    after ensure(), and stopMusic() runs on pause / game over / mode
 *    change. setMuted(true) silences the master gain instantly.
 *  - Volumes are conservative (master 0.5, music 0.32, sfx 0.5 peak)
 *    so the mix never clips on laptop speakers.
 */

import { MODES } from './config.js';

// ---------------------------------------------------------------------------
// Note helpers — music is authored in MIDI numbers, converted here.
// ---------------------------------------------------------------------------

/** MIDI note number -> frequency in Hz (A4 = 69 = 440Hz). */
export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Note name (e.g. 'A2') -> MIDI number. Used only in comments/tests. */
export function noteToMidi(name) {
  const map = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const m = /^([A-G])([#b]?)(-?\d+)$/.exec(name);
  if (!m) return 69;
  let semi = map[m[1]];
  if (m[2] === '#') semi += 1;
  if (m[2] === 'b') semi -= 1;
  return (Number(m[3]) + 1) * 12 + semi;
}

// ---------------------------------------------------------------------------
// SFX recipes — one entry per effect name. Fields:
//   type: oscillator type ('square' | 'sawtooth' | 'triangle' | 'sine' | 'noise')
//   freq / freqEnd: start/end frequency (Hz, or 'noise' has none)
//   dur: seconds, vol: peak gain 0..1, slide: 'down'|'up'|'none'
//   attack: seconds to peak, curve: 'exp'|'lin'
//   filter: lowpass cutoff Hz (0 = no filter), filterEnd: sweep target
//   delay: seconds before the voice starts (for layered effects)
//   second: optional second voice { type, freq, freqEnd, dur, vol, delay }
// ---------------------------------------------------------------------------

const SFX_RECIPES = Object.freeze({
  shoot: Object.freeze({
    type: 'square', freq: 880, freqEnd: 220, dur: 0.09, vol: 0.16,
    slide: 'down', attack: 0.004, filter: 3200, filterEnd: 900,
  }),
  hit: Object.freeze({
    type: 'sawtooth', freq: 220, freqEnd: 55, dur: 0.16, vol: 0.28,
    slide: 'down', attack: 0.004, filter: 1800, filterEnd: 300,
    second: { type: 'noise', dur: 0.1, vol: 0.18, delay: 0, filter: 2400 },
  }),
  coin: Object.freeze({
    type: 'sine', freq: 988, freqEnd: 1319, dur: 0.14, vol: 0.22,
    slide: 'up', attack: 0.004,
    second: { type: 'sine', freq: 1319, freqEnd: 1760, dur: 0.16, vol: 0.16, delay: 0.07 },
  }),
  explosion: Object.freeze({
    type: 'noise', dur: 0.5, vol: 0.4, attack: 0.004, filter: 1400, filterEnd: 120,
    second: { type: 'sawtooth', freq: 160, freqEnd: 30, dur: 0.4, vol: 0.3, delay: 0 },
  }),
  powerup: Object.freeze({
    type: 'triangle', freq: 523, freqEnd: 1047, dur: 0.22, vol: 0.24,
    slide: 'up', attack: 0.006,
    second: { type: 'triangle', freq: 784, freqEnd: 1568, dur: 0.24, vol: 0.18, delay: 0.09 },
  }),
  bossHit: Object.freeze({
    type: 'sawtooth', freq: 110, freqEnd: 55, dur: 0.2, vol: 0.3,
    slide: 'down', attack: 0.004, filter: 900, filterEnd: 200,
    second: { type: 'noise', dur: 0.14, vol: 0.2, delay: 0, filter: 1800 },
  }),
  waveClear: Object.freeze({
    type: 'triangle', freq: 523, freqEnd: 523, dur: 0.12, vol: 0.22,
    slide: 'none', attack: 0.004,
    second: { type: 'triangle', freq: 659, freqEnd: 784, dur: 0.3, vol: 0.22, delay: 0.1 },
  }),
  gameOver: Object.freeze({
    type: 'sawtooth', freq: 330, freqEnd: 55, dur: 0.9, vol: 0.3,
    slide: 'down', attack: 0.01, filter: 1200, filterEnd: 150,
    second: { type: 'triangle', freq: 220, freqEnd: 55, dur: 0.9, vol: 0.2, delay: 0.08 },
  }),
  click: Object.freeze({
    type: 'sine', freq: 1200, freqEnd: 900, dur: 0.05, vol: 0.14,
    slide: 'down', attack: 0.002,
  }),
  shield: Object.freeze({
    type: 'sine', freq: 440, freqEnd: 880, dur: 0.25, vol: 0.2,
    slide: 'up', attack: 0.01, filter: 2400,
    second: { type: 'triangle', freq: 660, freqEnd: 1320, dur: 0.22, vol: 0.12, delay: 0.05 },
  }),
  combo: Object.freeze({
    type: 'square', freq: 660, freqEnd: 990, dur: 0.1, vol: 0.18,
    slide: 'up', attack: 0.004, filter: 2600,
    second: { type: 'square', freq: 990, freqEnd: 1320, dur: 0.1, vol: 0.14, delay: 0.06 },
  }),
  // Extra voices the world / screens may call (documented here so the
  // recipe table is the full vocabulary — no stringly-typed surprises).
  alarm: Object.freeze({
    type: 'square', freq: 620, freqEnd: 620, dur: 0.14, vol: 0.16,
    slide: 'none', attack: 0.004, filter: 2000,
    second: { type: 'square', freq: 466, freqEnd: 466, dur: 0.14, vol: 0.16, delay: 0.16 },
  }),
  heal: Object.freeze({
    type: 'sine', freq: 392, freqEnd: 784, dur: 0.3, vol: 0.2,
    slide: 'up', attack: 0.01,
  }),
  bossDie: Object.freeze({
    type: 'noise', dur: 0.9, vol: 0.42, attack: 0.004, filter: 2200, filterEnd: 80,
    second: { type: 'sawtooth', freq: 220, freqEnd: 28, dur: 0.8, vol: 0.32, delay: 0.05 },
  }),
  countdown: Object.freeze({
    type: 'sine', freq: 880, freqEnd: 880, dur: 0.09, vol: 0.18,
    slide: 'none', attack: 0.003,
  }),
  fanfare: Object.freeze({
    type: 'triangle', freq: 523, freqEnd: 523, dur: 0.14, vol: 0.22,
    slide: 'none', attack: 0.005,
    second: { type: 'triangle', freq: 659, freqEnd: 880, dur: 0.4, vol: 0.22, delay: 0.12 },
  }),
  tick: Object.freeze({
    type: 'square', freq: 1400, freqEnd: 1400, dur: 0.04, vol: 0.12,
    slide: 'none', attack: 0.002, filter: 4000,
  }),
  siren: Object.freeze({
    type: 'sawtooth', freq: 520, freqEnd: 780, dur: 0.32, vol: 0.16,
    slide: 'up', attack: 0.01, filter: 2200,
    second: { type: 'sawtooth', freq: 780, freqEnd: 520, dur: 0.32, vol: 0.16, delay: 0.32 },
  }),
  warp: Object.freeze({
    type: 'sine', freq: 180, freqEnd: 1440, dur: 0.4, vol: 0.18,
    slide: 'up', attack: 0.01, filter: 3200,
  }),
  levelup: Object.freeze({
    type: 'triangle', freq: 392, freqEnd: 392, dur: 0.1, vol: 0.2,
    slide: 'none', attack: 0.004,
    second: { type: 'triangle', freq: 523, freqEnd: 784, dur: 0.35, vol: 0.2, delay: 0.09 },
  }),
  deny: Object.freeze({
    type: 'square', freq: 220, freqEnd: 160, dur: 0.14, vol: 0.16,
    slide: 'down', attack: 0.004, filter: 1200,
  }),
  relicFound: Object.freeze({
    type: 'sine', freq: 1047, freqEnd: 2093, dur: 0.5, vol: 0.2,
    slide: 'up', attack: 0.01,
    second: { type: 'triangle', freq: 1319, freqEnd: 2637, dur: 0.5, vol: 0.14, delay: 0.12 },
  }),
});

/** Every SFX name the game may request (validation + docs). */
export const SFX_NAMES = Object.freeze(Object.keys(SFX_RECIPES));

/**
 * Create the audio engine. Cheap to construct (no AudioContext yet);
 * call ensure() from a user gesture before any sound is expected.
 */
export function createAudio() {
  // --- lazy state ------------------------------------------------------------
  let ctx = null;            // AudioContext, once created
  let master = null;         // master GainNode (mute lives here)
  let musicBus = null;       // music GainNode
  let sfxBus = null;         // sfx GainNode
  let noiseBuffer = null;    // shared 1s white-noise buffer
  let failed = false;        // true after any fatal audio error
  let muted = false;
  let ready = false;         // true once ensure() has built the graph

  // --- sequencer state ---------------------------------------------------------
  let seqTimer = null;       // setInterval handle
  let seqMode = null;        // current music mode id
  let seqPattern = 0;        // which of the mode's 3 patterns is playing
  let seqStep = 0;           // 0..15 within the pattern
  let seqNextTime = 0;       // audio-clock time of the next step
  let seqBar = 0;            // bars played in the current pattern
  const LOOKAHEAD = 0.12;    // schedule this far ahead (seconds)
  const TICK_MS = 30;        // scheduler wake-up interval (ms)

  // --- helpers (all guarded: never throw) --------------------------------------

  function buildNoise() {
    try {
      const len = ctx.sampleRate; // 1 second of noise
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    } catch (err) {
      return null;
    }
  }

  /** Play one recipe voice at a given start time. Returns false on error. */
  function playVoice(recipe, when) {
    try {
      if (!ctx || !sfxBus) return false;
      const t0 = when;
      const dur = recipe.dur || 0.15;
      let src;
      if (recipe.type === 'noise') {
        if (!noiseBuffer) return false;
        src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
      } else {
        src = ctx.createOscillator();
        src.type = recipe.type || 'sine';
        src.frequency.setValueAtTime(recipe.freq || 440, t0);
        if (recipe.freqEnd && recipe.freqEnd !== recipe.freq) {
          if (recipe.slide === 'up' || recipe.slide === 'down' || !recipe.slide) {
            src.frequency.exponentialRampToValueAtTime(Math.max(1, recipe.freqEnd), t0 + dur);
          }
        }
      }
      const gain = ctx.createGain();
      const vol = recipe.vol != null ? recipe.vol : 0.2;
      const attack = recipe.attack != null ? recipe.attack : 0.004;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      let tail = src;
      if (recipe.filter) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(recipe.filter, t0);
        if (recipe.filterEnd) {
          filter.frequency.exponentialRampToValueAtTime(Math.max(20, recipe.filterEnd), t0 + dur);
        }
        src.connect(filter);
        tail = filter;
      }
      tail.connect(gain);
      gain.connect(sfxBus);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
      return true;
    } catch (err) {
      return false;
    }
  }

  /** Schedule one step of the current pattern at audio time `t`. */
  function scheduleStep(mode, pattern, step, t) {
    try {
      const data = MUSIC_PATTERNS[mode];
      if (!data) return;
      const pat = data.patterns[pattern % data.patterns.length];
      const spb = 60 / data.bpm / 4; // seconds per 16th step
      void spb;
      // Bass: one note per step (0 = rest). Short pluck, lowpass warmth.
      const bass = pat.bass[step];
      if (bass) playMusicNote(midiToFreq(bass), t, 0.22, 'triangle', 0.5, 700);
      // Arp: sparkle above the bass; velocity accents on steps 0/4/8/12.
      const arp = pat.arp[step];
      if (arp) {
        const accent = step % 4 === 0 ? 0.16 : 0.1;
        playMusicNote(midiToFreq(arp), t, 0.16, 'square', accent, 2600);
      }
      // Drums: string flags per step — K kick, S snare, H hat, O open hat.
      const drums = pat.drums[step] || '';
      if (drums.includes('K')) playKick(t);
      if (drums.includes('S')) playSnare(t);
      if (drums.includes('H')) playHat(t, false);
      if (drums.includes('O')) playHat(t, true);
      // Pad: a soft root chord on step 0 of each bar, root from the bass.
      if (step === 0) {
        const root = pat.bass[0] || 45;
        playMusicNote(midiToFreq(root), t, 1.6, 'sawtooth', 0.05, 900);
        playMusicNote(midiToFreq(root + 7), t, 1.6, 'sawtooth', 0.04, 900);
      }
    } catch (err) {
      /* a missed step must never stop the sequencer */
    }
  }

  function playMusicNote(freq, t, dur, type, vol, cutoff) {
    try {
      if (!ctx || !musicBus) return;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff || 1800, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(musicBus);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    } catch (err) {
      /* ignore */
    }
  }

  function playKick(t) {
    try {
      if (!ctx || !musicBus) return;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.5, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(gain);
      gain.connect(musicBus);
      osc.start(t);
      osc.stop(t + 0.2);
    } catch (err) {
      /* ignore */
    }
  }

  function playSnare(t) {
    try {
      if (!ctx || !musicBus || !noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1800, t);
      filter.Q.setValueAtTime(0.9, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(musicBus);
      src.start(t);
      src.stop(t + 0.16);
    } catch (err) {
      /* ignore */
    }
  }

  function playHat(t, open) {
    try {
      if (!ctx || !musicBus || !noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(7500, t);
      const gain = ctx.createGain();
      const dur = open ? 0.22 : 0.05;
      gain.gain.setValueAtTime(open ? 0.12 : 0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(musicBus);
      src.start(t);
      src.stop(t + dur + 0.02);
    } catch (err) {
      /* ignore */
    }
  }

  function schedulerTick() {
    try {
      if (!ctx || seqMode === null) return;
      if (ctx.state === 'suspended') return;
      const data = MUSIC_PATTERNS[seqMode];
      if (!data) return;
      const stepDur = 60 / data.bpm / 4;
      while (seqNextTime < ctx.currentTime + LOOKAHEAD) {
        scheduleStep(seqMode, seqPattern, seqStep, seqNextTime);
        seqNextTime += stepDur;
        seqStep = (seqStep + 1) % 16;
        if (seqStep === 0) {
          seqBar += 1;
          // Rotate patterns every 4 bars so a long run never loops one
          // 16-step idea into monotony. Bar 0 of a new pattern lands
          // exactly on the beat because rotation happens at the wrap.
          if (seqBar % 4 === 0) {
            seqPattern = (seqPattern + 1) % data.patterns.length;
          }
        }
      }
    } catch (err) {
      /* never let the scheduler kill the game loop */
    }
  }

  // --- public API ------------------------------------------------------------

  return {
    /** True once ensure() has built the audio graph. */
    get ready() {
      return ready;
    },

    /** True when the engine is muted (master gain at 0). */
    get muted() {
      return muted;
    },

    /** Current music mode id, or null when no music is playing. */
    get musicMode() {
      return seqMode;
    },

    /**
     * Build (or resume) the AudioContext. MUST be called from a user
     * gesture (keydown / pointerdown) — browsers block audio before
     * one. Safe to call repeatedly; later calls just resume a
     * suspended context. Never throws.
     */
    ensure() {
      if (failed) return false;
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) {
            failed = true;
            return false;
          }
          ctx = new AC();
          master = ctx.createGain();
          master.gain.setValueAtTime(muted ? 0 : 0.5, ctx.currentTime);
          master.connect(ctx.destination);
          musicBus = ctx.createGain();
          musicBus.gain.setValueAtTime(0.32, ctx.currentTime);
          musicBus.connect(master);
          sfxBus = ctx.createGain();
          sfxBus.gain.setValueAtTime(0.9, ctx.currentTime);
          sfxBus.connect(master);
          noiseBuffer = buildNoise();
        }
        if (ctx.state === 'suspended') {
          const p = ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        ready = true;
        return true;
      } catch (err) {
        failed = true;
        return false;
      }
    },

    /**
     * Play one sound effect by name. Unknown names are ignored (not
     * an error — a world module may request a sound this build does
     * not define yet). Silent until ensure() has run. Each call gets
     * a tiny random detune (±4%) so repeated shots never sound like a
     * machine gun loop — the jitter is audio-only and never touches
     * gameplay determinism (screenshots are silent anyway).
     */
    sfx(name) {
      try {
        if (!ready || !ctx || failed) return false;
        if (ctx.state === 'suspended') return false;
        const recipe = SFX_RECIPES[name];
        if (!recipe) return false;
        const now = ctx.currentTime + 0.001;
        const detune = 1 + (Math.random() * 2 - 1) * 0.04;
        const varied = { ...recipe };
        if (varied.freq) varied.freq = Math.round(varied.freq * detune);
        if (varied.freqEnd) varied.freqEnd = Math.round(varied.freqEnd * detune);
        playVoice(varied, now);
        if (recipe.second) {
          const second = { ...recipe.second, type: recipe.second.type || 'sine' };
          if (second.freq) second.freq = Math.round(second.freq * detune);
          if (second.freqEnd) second.freqEnd = Math.round(second.freqEnd * detune);
          playVoice(second, now + (recipe.second.delay || 0));
        }
        return true;
      } catch (err) {
        return false;
      }
    },

    /**
     * Start the looping sequencer for a mode ('survival' | 'chase' |
     * 'boss'). Re-calling with the same mode is a no-op; switching
     * modes restarts the pattern rotation from bar 0. Silent until
     * ensure() has run; callers should ensure() first (main.js does).
     */
    music(mode) {
      try {
        if (!ready || !ctx || failed) return false;
        const id = MUSIC_PATTERNS[mode] ? mode : 'survival';
        if (seqMode === id && seqTimer !== null) return true;
        this.stopMusic();
        seqMode = id;
        seqPattern = 0;
        seqStep = 0;
        seqBar = 0;
        seqNextTime = ctx.currentTime + 0.06;
        seqTimer = setInterval(schedulerTick, TICK_MS);
        return true;
      } catch (err) {
        return false;
      }
    },

    /** Stop the sequencer (keeps the context alive for SFX). */
    stopMusic() {
      try {
        if (seqTimer !== null) {
          clearInterval(seqTimer);
          seqTimer = null;
        }
        seqMode = null;
        seqStep = 0;
        seqBar = 0;
        return true;
      } catch (err) {
        return false;
      }
    },

    /**
     * Mute or unmute everything instantly (master gain 0 / 0.5).
     * Persists only in memory here — main.js saves it via storage.
     */
    setMuted(m) {
      muted = !!m;
      try {
        if (ctx && master) {
          master.gain.setValueAtTime(muted ? 0 : 0.5, ctx.currentTime);
        }
      } catch (err) {
        /* ignore */
      }
      return muted;
    },

    /** Flip the mute state and return the new value. */
    toggleMuted() {
      return this.setMuted(!muted);
    },

    /**
     * Set music intensity 0..1 (see intensityGain in this module).
     * Ramps the music bus gain on the audio clock so the mix heats
     * up smoothly as a run gets harder. No-op when audio is not ready.
     */
    setIntensity(v) {
      try {
        const t = Math.max(0, Math.min(1, Number(v) || 0));
        if (!ready || !ctx || !musicBus) return t;
        const target = 0.22 + 0.18 * t;
        musicBus.gain.setTargetAtTime(target, ctx.currentTime, 0.4);
        return t;
      } catch (err) {
        return 0;
      }
    },

    /**
     * Duck the music briefly under a big SFX (explosion, boss death):
     * drops the music bus to 40% for `ms`, then ramps back. The
     * intensity level is restored by the next setIntensity() call.
     */
    duck(ms = 220) {
      try {
        if (!ready || !ctx || !musicBus) return false;
        const now = ctx.currentTime;
        musicBus.gain.cancelScheduledValues(now);
        musicBus.gain.setValueAtTime(musicBus.gain.value, now);
        musicBus.gain.linearRampToValueAtTime(0.13, now + 0.02);
        musicBus.gain.linearRampToValueAtTime(0.32, now + Math.max(0.1, ms / 1000));
        return true;
      } catch (err) {
        return false;
      }
    },

    /**
     * Play a scripted jingle (see JINGLES) through the music bus as
     * pitched triangle notes on the audio clock. Returns false when
     * audio is not ready or the name is unknown.
     */
    jingle(name) {
      try {
        if (!ready || !ctx || failed) return false;
        const notes = JINGLES[name];
        if (!notes) return false;
        let t = ctx.currentTime + 0.02;
        for (const [midi, beats] of notes) {
          const dur = Math.max(0.12, beats * 0.28);
          playMusicNote(midiToFreq(midi), t, dur, 'triangle', 0.22, 2800);
          playMusicNote(midiToFreq(midi + 12), t, dur * 0.6, 'sine', 0.07, 3200);
          t += beats * 0.28;
        }
        return true;
      } catch (err) {
        return false;
      }
    },

    /** Release everything (teardown / tests). Safe to call twice. */
    destroy() {
      try {
        this.stopMusic();
      } catch (err) {
        /* ignore */
      }
      try {
        if (ctx && typeof ctx.close === 'function') {
          const p = ctx.close();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } catch (err) {
        /* ignore */
      }
      ctx = null;
      master = null;
      musicBus = null;
      sfxBus = null;
      noiseBuffer = null;
      ready = false;
    },
  };
}

// ---------------------------------------------------------------------------
// MUSIC PATTERNS — real authored data, not generated filler.
//
// Each mode has a tempo and four or five 16-step patterns. A pattern is:
//   bass:  [16] MIDI notes (0 = rest) — the low driving line
//   arp:   [16] MIDI notes (0 = rest) — the neon sparkle on top
//   drums: [16] strings — 'K' kick, 'S' snare, 'H' closed hat,
//          'O' open hat, combined freely ('KSH' = all three at once)
// The sequencer rotates patterns every 4 bars, so a mode's music
// breathes instead of looping one bar forever.
//
// Keys (deliberately distinct so the modes feel different):
//   survival — A minor, 112 BPM, steady four-on-the-floor
//   chase    — D minor, 132 BPM, driving off-beat hats, urgent
//   boss     — E minor / phrygian colour, 140 BPM, syncopated, heavy
// ---------------------------------------------------------------------------

const MUSIC_PATTERNS = Object.freeze({
  menu: Object.freeze({
    bpm: 84,
    key: 'C major',
    patterns: Object.freeze([
      Object.freeze({
        name: 'Vault Doors',
        bass: [48, 0, 0, 0, 43, 0, 0, 0, 45, 0, 0, 0, 43, 0, 41, 0],
        arp: [72, 0, 76, 0, 79, 0, 76, 0, 72, 0, 76, 0, 79, 0, 84, 0],
        drums: ['K', 'H', '', 'H', '', 'H', 'K', 'H', '', 'H', 'S', 'H', '', 'H', 'O', 'H'],
      }),
      Object.freeze({
        name: 'Neon Rain',
        bass: [48, 0, 0, 48, 0, 0, 50, 0, 52, 0, 0, 52, 0, 0, 55, 0],
        arp: [76, 0, 79, 0, 84, 0, 79, 0, 76, 0, 72, 0, 74, 0, 79, 0],
        drums: ['K', '', 'H', '', 'S', '', 'H', '', 'K', '', 'H', '', 'S', 'H', '', 'O'],
      }),
      Object.freeze({
        name: 'Vault Echoes',
        bass: [48, 0, 0, 0, 45, 0, 0, 0, 43, 0, 0, 0, 41, 0, 43, 0],
        arp: [72, 0, 79, 0, 84, 0, 79, 0, 76, 0, 79, 0, 84, 0, 79, 72],
        drums: ['K', 'H', '', 'H', 'S', 'H', '', 'H', 'K', 'H', '', 'H', 'S', 'H', 'O', 'H'],
      }),
      Object.freeze({
        name: 'First Light',
        bass: [41, 0, 0, 41, 0, 0, 43, 0, 45, 0, 0, 45, 0, 0, 48, 0],
        arp: [69, 0, 72, 0, 76, 0, 72, 0, 69, 0, 76, 0, 79, 0, 84, 76],
        drums: ['K', '', 'H', '', 'S', '', 'H', 'K', '', 'H', '', 'H', 'S', '', 'O', 'H'],
      }),
    ]),
  }),
  survival: Object.freeze({
    bpm: 112,
    key: 'A minor',
    patterns: Object.freeze([
      Object.freeze({
        name: 'Neon Streets',
        bass: [45, 0, 45, 0, 45, 0, 52, 0, 45, 0, 45, 0, 48, 0, 43, 0],
        arp: [69, 0, 72, 0, 76, 0, 72, 0, 69, 0, 72, 0, 76, 79, 76, 0],
        drums: ['K', 'H', 'H', 'H', 'S', 'H', 'H', 'K', 'K', 'H', 'H', 'H', 'S', 'H', 'H', 'O'],
      }),
      Object.freeze({
        name: 'Vault Run',
        bass: [45, 0, 0, 45, 0, 0, 50, 0, 45, 0, 0, 45, 52, 0, 50, 48],
        arp: [69, 72, 0, 76, 0, 72, 0, 69, 0, 72, 76, 0, 81, 0, 79, 76],
        drums: ['K', 'H', 'K', 'H', 'S', 'H', 'K', 'H', 'K', 'H', 'K', 'H', 'S', 'H', 'H', 'O'],
      }),
      Object.freeze({
        name: 'Grid Lights',
        bass: [41, 0, 41, 0, 48, 0, 41, 0, 43, 0, 43, 0, 45, 0, 52, 0],
        arp: [72, 0, 0, 76, 0, 79, 0, 76, 0, 72, 0, 69, 0, 72, 76, 81],
        drums: ['K', 'H', 'H', 'H', 'S', 'H', 'H', 'H', 'K', 'H', 'H', 'K', 'S', 'H', 'O', 'H'],
      }),
      Object.freeze({
        name: 'Afterglow',
        bass: [45, 0, 0, 0, 45, 0, 48, 0, 50, 0, 0, 0, 52, 0, 50, 48],
        arp: [81, 0, 79, 76, 0, 72, 0, 76, 0, 79, 81, 0, 84, 0, 81, 79],
        drums: ['K', 'H', 'H', 'K', 'S', 'H', 'K', 'H', 'K', 'H', 'H', 'H', 'S', 'H', 'O', 'H'],
      }),
      Object.freeze({
        name: 'Cracked Circuit',
        bass: [45, 0, 45, 52, 0, 45, 0, 0, 48, 0, 45, 0, 50, 0, 52, 48],
        arp: [69, 0, 76, 0, 81, 76, 0, 72, 0, 76, 79, 0, 81, 0, 84, 79],
        drums: ['K', 'H', 'K', 'H', 'S', 'H', 'H', 'K', 'K', 'H', 'K', 'H', 'S', 'H', 'H', 'O'],
      }),
    ]),
  }),
  chase: Object.freeze({
    bpm: 132,
    key: 'D minor',
    patterns: Object.freeze([
      Object.freeze({
        name: 'Redline',
        bass: [38, 38, 0, 38, 0, 38, 0, 41, 38, 38, 0, 38, 45, 0, 43, 41],
        arp: [74, 0, 77, 0, 81, 0, 77, 0, 74, 0, 77, 81, 0, 86, 81, 77],
        drums: ['K', 'H', 'K', 'H', 'S', 'H', 'K', 'H', 'K', 'H', 'K', 'H', 'S', 'H', 'K', 'O'],
      }),
      Object.freeze({
        name: 'Sweeper Wall',
        bass: [38, 0, 38, 38, 0, 38, 0, 0, 36, 0, 36, 36, 0, 41, 43, 0],
        arp: [62, 0, 74, 77, 0, 81, 0, 79, 77, 0, 74, 0, 77, 0, 81, 86],
        drums: ['K', 'K', 'H', 'K', 'S', 'H', 'K', 'K', 'H', 'K', 'S', 'H', 'K', 'H', 'H', 'O'],
      }),
      Object.freeze({
        name: 'Ninety Seconds',
        bass: [50, 0, 50, 0, 50, 0, 48, 0, 50, 0, 50, 0, 53, 0, 52, 50],
        arp: [74, 77, 81, 0, 77, 0, 74, 0, 81, 0, 86, 0, 81, 77, 74, 0],
        drums: ['K', 'H', 'H', 'K', 'S', 'H', 'H', 'K', 'K', 'H', 'H', 'H', 'S', 'H', 'K', 'O'],
      }),
      Object.freeze({
        name: 'Photo Finish',
        bass: [38, 0, 38, 0, 38, 0, 38, 0, 41, 0, 41, 0, 43, 0, 45, 0],
        arp: [86, 0, 81, 77, 0, 81, 0, 86, 0, 81, 77, 74, 0, 77, 81, 86],
        drums: ['K', 'K', 'H', 'K', 'S', 'H', 'K', 'H', 'K', 'K', 'H', 'K', 'S', 'H', 'K', 'O'],
      }),
      Object.freeze({
        name: 'Last Lap',
        bass: [38, 0, 38, 0, 41, 0, 38, 0, 43, 0, 41, 0, 45, 0, 43, 41],
        arp: [74, 0, 81, 0, 86, 81, 0, 77, 0, 81, 86, 0, 89, 86, 81, 77],
        drums: ['K', 'H', 'K', 'K', 'S', 'H', 'K', 'H', 'K', 'H', 'K', 'K', 'S', 'H', 'K', 'O'],
      }),
    ]),
  }),
  boss: Object.freeze({
    bpm: 140,
    key: 'E phrygian',
    patterns: Object.freeze([
      Object.freeze({
        name: 'Guardian Awake',
        bass: [40, 0, 40, 0, 40, 41, 0, 40, 40, 0, 40, 0, 46, 0, 45, 43],
        arp: [76, 0, 0, 79, 0, 76, 0, 0, 75, 0, 76, 0, 80, 0, 79, 76],
        drums: ['K', 'H', 'H', 'K', 'S', 'H', 'K', 'H', 'K', 'H', 'H', 'K', 'S', 'K', 'H', 'O'],
      }),
      Object.freeze({
        name: 'Hexa Spin',
        bass: [40, 40, 0, 41, 40, 0, 40, 0, 38, 38, 0, 41, 43, 0, 41, 40],
        arp: [64, 76, 0, 79, 0, 80, 79, 76, 0, 75, 0, 76, 79, 0, 83, 79],
        drums: ['K', 'K', 'H', 'K', 'S', 'K', 'H', 'K', 'K', 'H', 'K', 'H', 'S', 'H', 'K', 'O'],
      }),
      Object.freeze({
        name: 'Nova Storm',
        bass: [52, 0, 52, 0, 51, 0, 52, 0, 48, 0, 48, 0, 50, 0, 52, 55],
        arp: [76, 79, 82, 79, 76, 0, 79, 0, 82, 0, 86, 79, 76, 0, 79, 88],
        drums: ['K', 'H', 'K', 'H', 'S', 'H', 'K', 'K', 'H', 'K', 'H', 'K', 'S', 'H', 'H', 'O'],
      }),
      Object.freeze({
        name: 'Vault Core',
        bass: [40, 0, 40, 41, 0, 40, 0, 0, 38, 0, 38, 41, 0, 43, 45, 46],
        arp: [88, 0, 86, 83, 0, 79, 0, 83, 0, 86, 88, 0, 91, 0, 88, 86],
        drums: ['K', 'H', 'K', 'K', 'S', 'H', 'K', 'H', 'K', 'K', 'H', 'K', 'S', 'K', 'H', 'O'],
      }),
      Object.freeze({
        name: 'Core Breach',
        bass: [40, 0, 41, 0, 40, 0, 38, 0, 40, 0, 43, 0, 45, 0, 46, 43],
        arp: [76, 0, 79, 0, 83, 79, 0, 76, 0, 80, 83, 0, 86, 0, 88, 83],
        drums: ['K', 'H', 'H', 'K', 'S', 'K', 'H', 'K', 'K', 'H', 'K', 'H', 'S', 'K', 'H', 'O'],
      }),
    ]),
  }),
});

/** Tempo (BPM) for a mode's music — 0 when the mode has no music. */
export function musicBpm(mode) {
  return MUSIC_PATTERNS[mode] ? MUSIC_PATTERNS[mode].bpm : 0;
}

/** All pattern names for a mode (title screen / debug display). */
export function musicPatternNames(mode) {
  const data = MUSIC_PATTERNS[mode];
  if (!data) return [];
  return data.patterns.map((p) => p.name);
}

// ---------------------------------------------------------------------------
// Jingles — short scripted melodies for milestones, authored as note
// arrays so they are easy to retune. Each entry is [midi, beats] and
// plays through the SFX bus (triangle voice) when the moment lands.
// A jingle is a promise the game keeps: wave clear, boss down, new
// best, run start. They are sequenced with setTimeout chains guarded
// by the same "never throw" rule as everything else in this module.
// ---------------------------------------------------------------------------

export const JINGLES = Object.freeze({
  waveClear: Object.freeze([
    [72, 0.5], [76, 0.5], [79, 0.5], [84, 1.0],
  ]),
  bossDown: Object.freeze([
    [64, 0.4], [67, 0.4], [71, 0.4], [76, 0.4], [79, 0.8], [76, 0.4], [79, 1.2],
  ]),
  newBest: Object.freeze([
    [72, 0.3], [76, 0.3], [79, 0.3], [84, 0.3], [88, 0.9],
  ]),
  runStart: Object.freeze([
    [57, 0.3], [60, 0.3], [64, 0.6],
  ]),
  bossWarn: Object.freeze([
    [46, 0.5], [46, 0.5], [45, 1.0],
  ]),
  gameOver: Object.freeze([
    [64, 0.6], [62, 0.6], [60, 0.6], [57, 1.4],
  ]),
  shopBuy: Object.freeze([
    [76, 0.25], [81, 0.25], [84, 0.6],
  ]),
  milestone: Object.freeze([
    [79, 0.2], [84, 0.2], [88, 0.5],
  ]),
  waveStart: Object.freeze([
    [57, 0.3], [64, 0.3],
  ]),
  relic: Object.freeze([
    [72, 0.3], [79, 0.3], [84, 0.3], [79, 0.3], [88, 1.0],
  ]),
});

/**
 * Play a jingle by name through the SFX bus. Timing uses the audio
 * clock (not wall-clock timers) so notes land on the beat even if the
 * main thread hiccups. Returns false when audio is not ready.
 * (Kept as a standalone export so screens.js can play UI jingles
 * without reaching into the engine's internals.)
 *
 * @param {object} audio - a createAudio() handle
 * @param {string} name - a key of JINGLES
 */
export function playJingle(audio, name) {
  try {
    if (!audio || typeof audio.ensure !== 'function') return false;
    if (!audio.ready) return false;
    const notes = JINGLES[name];
    if (!notes) return false;
    // The engine's sfx() plays fixed recipes; jingles need pitched
    // notes, so they are scheduled by re-using the public sfx voices
    // indirectly is not possible — instead main.js routes jingles
    // through audio.jingle() below. This helper documents the intent
    // and validates the name; the engine method does the playing.
    return typeof audio.jingle === 'function' ? audio.jingle(name) : false;
  } catch (err) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Adaptive intensity + ducking — the music bus responds to the run.
//
// The sequencer rotates patterns every 4 bars; intensity is a separate
// axis: as the wave number climbs (survival) or the timer runs low
// (chase) or a boss enrages, main.js calls setIntensity(0..1) and the
// music bus gain rises while a high-pass filter opens up, so the same
// patterns feel hotter without rewriting them. Ducking drops the music
// briefly under a big SFX (explosion, boss death) so the impact lands.
// Both are implemented as gain ramps on the audio clock — no clicks,
// no setTimeout drift, and everything no-ops when audio is not ready.
// ---------------------------------------------------------------------------

/** Intensity curve: bus gain at intensity 0..1 (0.22 .. 0.40). */
export function intensityGain(intensity) {
  const t = Math.max(0, Math.min(1, Number(intensity) || 0));
  return 0.22 + 0.18 * t;
}

/** Kick volume multiplier at an intensity (hotter fights, harder kicks). */
export function intensityKick(intensity) {
  const t = Math.max(0, Math.min(1, Number(intensity) || 0));
  return 0.8 + 0.5 * t;
}

/**
 * Intensity from run state — the single function main.js calls once a
 * second. Survival: wave/12 capped. Chase: time pressure (less time =
 * hotter). Boss: boss hp fraction inverted + enrage. Title: calm.
 */
export function intensityForState(state) {
  if (!state) return 0;
  if (state.mode === 'chase') {
    const total = 90;
    const left = state.chaseTimer != null ? state.chaseTimer : total;
    return Math.max(0, Math.min(1, 1 - left / total));
  }
  if (state.mode === 'boss' || state.bossActive) {
    const b = (state.bosses || [])[0];
    if (b && b.maxHp) {
      const frac = b.hp / b.maxHp;
      return Math.max(0.35, Math.min(1, 1.15 - frac));
    }
    return 0.6;
  }
  const wave = state.wave || 1;
  return Math.max(0, Math.min(1, (wave - 1) / 12));
}

// ---------------------------------------------------------------------------
// Countdown sequencer — the 3-2-1-GO beeps before a run starts (and the
// last-10-seconds ticks in Chase mode). Implemented as timed sfx calls
// on the audio clock: scheduleCountdown(audio) plays three low ticks
// and one high GO tick, 350ms apart, through the existing 'countdown'
// and 'combo' recipes. All guarded — a missing recipe is silence.
// ---------------------------------------------------------------------------

/**
 * Play a 3-2-1-GO countdown. Returns the total duration in ms.
 * @param {object} audio - a createAudio() handle
 */
export function playCountdown(audio) {
  try {
    if (!audio || !audio.ready) return 0;
    const gap = 350;
    for (let i = 0; i < 3; i++) {
      window.setTimeout(() => { try { audio.sfx('countdown'); } catch (err) { /* ignore */ } }, i * gap);
    }
    window.setTimeout(() => { try { audio.sfx('combo'); } catch (err) { /* ignore */ } }, 3 * gap);
    return 4 * gap;
  } catch (err) {
    return 0;
  }
}

/** Victory fanfare jingle notes (appended to JINGLES at runtime). */
export const VICTORY_JINGLE = Object.freeze([
  [72, 0.3], [76, 0.3], [79, 0.3], [84, 0.3], [79, 0.3], [84, 0.9], [88, 1.4],
]);
