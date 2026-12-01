/**
 * Neon Vault Arcade — main.js (Builder A, core engine slice)
 * Repository: best-arcade-game-20261201-2000
 *
 * Boot + fixed-step game loop + screen state machine. This is the only
 * module that knows about the DOM (canvas, #status), the clock
 * (requestAnimationFrame), and the screen flow. Everything else is a
 * pure-ish subsystem: config (data), random (seeded chance), world
 * (simulation), render (painting), input (devices), audio (synthesis),
 * storage (persistence), screens (overlay layouts, Builder C).
 *
 * ===========================================================================
 * WORLD API — the exact contract this file expects from world.js (Builder B)
 * ===========================================================================
 *   import { createWorld, EVENT_HIT, EVENT_OVER, EVENT_WAVE, EVENT_BOSS }
 *     from './world.js';
 *
 *   const world = createWorld(random);
 *     - `random` is a createRandom(seed) instance (see random.js). The
 *       world must take ALL of its chance from it — never Math.random()
 *       for gameplay — so ?shot=&seed= staging is reproducible.
 *
 *   world.state — the single mutable simulation state, ALSO exposed as
 *     window.__world for screenshots, debugging and the harness. Fields:
 *       screen        string — mirrors the main.js screen (title, play…)
 *       mode          'survival' | 'chase' | 'boss'
 *       score         number — current run score
 *       lives         number — ships remaining (3 at run start)
 *       wave          number — current wave (survival) or boss index+1
 *       coins         number — coins collected this run
 *       combo         number — current kill chain length
 *       comboTimer    number — seconds left on the combo window
 *       comboWindow   number — full combo window (upgrades may extend)
 *       player        { x, y, vx, vy, r, hp, maxHp, fireCooldown,
 *                       invuln, shield } — the Volt Runner
 *       enemies[]     { x, y, vx, vy, r, hp, maxHp, type, shape, color,
 *                       rot, flash, seed } — see ENEMY_TYPES in config.js
 *       bullets[]     { x, y, vx, vy, r, damage } — player fire
 *       enemyBullets[] { x, y, vx, vy, r, color } — hostile fire
 *       coinsArr[]    { x, y, r, spin, value } — coin pickups
 *       powerups[]    { x, y, r, kind, color, phase } — drops
 *       particles[]   { x, y, vx, vy, life, maxLife, size, color }
 *       texts[]       { x, y, text, life, maxLife, size, color }
 *       bosses[]      { x, y, vx, vy, r, hp, maxHp, name, shape, color,
 *                       bossIndex, rot, spin, flash, telegraph }
 *       shake         number — screen-shake magnitude (decays in step)
 *       damageFlash   number — red wash 0..1 (decays in step)
 *       time          number — seconds since run start (attract: idle)
 *       gameOver      boolean — set when the run ends
 *       finalScore    number — score at the moment the run ended
 *       waveClear     boolean — transient flag: a wave was just cleared
 *       bossActive    boolean — a boss fight is live
 *       bossWarning   number — seconds left on the boss warning banner
 *       chaseTimer    number — seconds left (chase mode)
 *       sweeperX      number — chase wall x position (px, -80 = offscreen)
 *       banner        { text, sub, until, duration } | null — centre banner
 *       kills         number — enemies destroyed this run
 *       maxCombo      number — best chain this run
 *       bossesDown    number — bosses defeated this run
 *       flawlessWave  boolean — last cleared wave took no hit
 *       debug         boolean — render collision circles when true
 *       fps           number — measured frames per second (main.js writes)
 *       scores        { survival, chase, boss, total } | null — score
 *                       tables for the game-over overlay (main.js writes)
 *       activePowerups [{ kind, remaining, duration }] — timers the HUD
 *                       draws (top-left, under the hull pips)
 *       warpRings     [{ x, y, life, maxLife, color }] — spawn rings
 *       muzzle        number — 0..1 muzzle-flash strength (decays in step)
 *       runSummary    object — filled by main.js at game over (see below)
 *
 *   world.reset(mode) — (re)initialise state for a fresh run in `mode`
 *     (or for the attract/title backdrop when mode is null). Safe to
 *     call any time; clears arrays, resets the player, wave 1.
 *
 *   world.startMode(mode) — begin a run: reset(mode), arm the first
 *     wave / timer / boss, set state.screen = 'play'. Called by main.js
 *     after the player picks a mode.
 *
 *   world.step(dt, input, attract) — advance the simulation by dt
 *     seconds (always STEP = 1/60 from the fixed-step loop). `input`
 *     is the createInput() handle (direction(), firing, takeActions()).
 *     `attract` is true on the title screen (world idles / drifts).
 *     Returns a bitmask of events (below). The world owns ALL gameplay
 *     rules: movement, firing, collisions, spawning, waves, bosses,
 *     combo, coins, power-ups, shake, banners, game-over detection.
 *
 *   Events (bitmask returned by step):
 *     EVENT_HIT  = 1 — the player took a hit (sfx: hit, flash, shake)
 *     EVENT_OVER = 2 — the run ended (gameOver is now true)
 *     EVENT_WAVE = 4 — a wave was cleared (bonus, banner, jingle)
 *     EVENT_BOSS = 8 — a boss was defeated (fanfare, relic roll)
 *     (Bits 16/32/64 are reserved: EVENT_COIN, EVENT_POWERUP, EVENT_COMBO.)
 *
 *   This file defines the same numeric constants locally (EVENT_HIT etc.)
 *   so the loop works even if world.js is momentarily unavailable; when
 *   the real world module loads, its exports take precedence.
 *
 * SHOTS API (shots.js, Builder C):
 *   stageShot(query, world, render, input) — drives the game into a
 *   staged state for one of ?shot=start|play|boss|end&seed=N and returns
 *   a promise (or void). main.js falls back to its own staging when the
 *   module is absent (see stageShotFallback below).
 *
 * SCREENS API (screens.js, Builder C):
 *   drawOverlay(ctx, screen, state, best, scores) — paints every
 *   non-play screen (render.js calls it; main.js never draws menus).
 *   handleOverlayClick(screen, x, y, state) — OPTIONAL. When present
 *   it returns a string action ('start' | 'mode:survival' | 'back' |
 *   'shop' | 'help' | 'restart' | null). main.js falls back to its own
 *   click geometry (MODE_CARD_RECTS below) when it is absent.
 *
 * SCREEN FLOW (this file's state machine):
 *   title ──confirm/click──▶ mode-select ──1/2/3/click──▶ play
 *   play ──P/Esc──▶ paused ──P/Esc──▶ play
 *   play ──lives out / timer out──▶ over ──R/confirm──▶ mode-select
 *   title/mode-select ──H──▶ help ──back──▶ previous screen
 *   title/mode-select ──S──▶ shop ──back──▶ previous screen
 *   over ──H──▶ help (returns to over)
 *   Any screen ──M──▶ mute toggle (never changes the screen)
 *
 * FIXED-STEP LOOP:
 *   requestAnimationFrame feeds real time; an accumulator steps the
 *   world in STEP slices (max MAX_FRAME seconds per frame, so a tab
 *   that was hidden for a minute does not simulate a minute). Rendering
 *   happens once per rAF, after stepping. In shot mode the loop still
 *   runs, but staging fast-forwards the world synchronously first.
 */

import {
  FIELD,
  STEP,
  MAX_FRAME,
  LIVES,
  BEST_KEY,
  SCORES_KEY,
  COLORS,
  SCREEN_TITLE,
  SCREEN_MODESELECT,
  SCREEN_PLAY,
  SCREEN_PAUSED,
  SCREEN_OVER,
  SCREEN_HELP,
  SCREEN_SHOP,
  MODES,
  MODE_ORDER,
  DEFAULT_MODE,
  PLAYER,
  COMBO_WINDOW_SECONDS,
  MODE_INTROS,
  TIPS,
  ACHIEVEMENTS,
  MILESTONES,
  GAME_VERSION,
  dailySeed,
  SHOT_READY_PAINTS,
  SHOT_PLAY_SECONDS,
  SHOT_BOSS_SECONDS,
  SHOT_END_SECONDS,
  DEFAULT_SEED,
} from './config.js';
import { createRandom, hashSeed } from './random.js';
import {
  createInput,
  createScriptedInput,
  ACTION_CONFIRM,
  ACTION_PAUSE,
  ACTION_MUTE,
  ACTION_BACK,
  ACTION_MODE1,
  ACTION_MODE2,
  ACTION_MODE3,
  ACTION_HELP,
  ACTION_SHOP,
  ACTION_RESTART,
  ACTION_QUIT,
  ACTION_DEBUG,
  ACTION_BUY4,
  ACTION_BUY5,
  ACTION_BUY6,
  ACTION_BUY7,
  ACTION_BUY8,
  modeActionToId,
  pollGamepad,
  gamepadLabel,
} from './input.js';
import { createAudio, playJingle, intensityForState, playCountdown } from './audio.js';
import { createRenderer, formatScore } from './render.js';
// Coordinator note (integration): the in-run shop spends RUN coins through
// shop.js buyUpgrade(state, id) — NOT storage.js buyUpgrade, which spends
// persistent vault coins and applies nothing to the live run. closeShop is
// what unfreezes the world after a wave-clear shop; nothing called it before.
import { closeShop, buyUpgrade as buyRunUpgrade } from './shop.js';
import { SHOP_UPGRADES } from './screens.js';
import {
  readBest,
  saveBest,
  readScores,
  saveScore,
  readMuted,
  saveMuted,
  readVaultCoins,
  addVaultCoins,
  readUpgrades,
  readLastMode,
  saveLastMode,
  readHistory,
  addHistory,
  recordStreakDay,
} from './storage.js';

// ---------------------------------------------------------------------------
// Event bitmask — mirrors world.js exports (see the header contract).
// ---------------------------------------------------------------------------

export const EVENT_HIT = 1;
export const EVENT_OVER = 2;
export const EVENT_WAVE = 4;
export const EVENT_BOSS = 8;
export const EVENT_COIN = 16;
export const EVENT_POWERUP = 32;
export const EVENT_COMBO = 64;

// ---------------------------------------------------------------------------
// Click geometry for the mode-select screen (the contract with screens.js).
// Three cards in a row, centred; screens.js draws them at these rects so
// a click here and a click there always mean the same mode.
// ---------------------------------------------------------------------------

export const MODE_CARD_RECTS = Object.freeze([
  Object.freeze({ x: 140, y: 250, w: 320, h: 260, mode: 'survival' }),
  Object.freeze({ x: 480, y: 250, w: 320, h: 260, mode: 'chase' }),
  Object.freeze({ x: 820, y: 250, w: 320, h: 260, mode: 'boss' }),
]);

/** Title screen "click anywhere" advances to mode-select. */
export const TITLE_CLICK_ADVANCES = true;

/** Game-over screen button rects (contract with screens.js). */
export const OVER_BUTTON_RECTS = Object.freeze({
  again: Object.freeze({ x: 440, y: 520, w: 180, h: 56, action: 'again' }),
  modes: Object.freeze({ x: 660, y: 520, w: 180, h: 56, action: 'modes' }),
});

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

/** Parse the location query string into a plain object. */
function parseQuery() {
  const out = {};
  try {
    const q = window.location.search || '';
    for (const part of q.replace(/^\?/, '').split('&')) {
      if (!part) continue;
      const [k, v] = part.split('=');
      out[decodeURIComponent(k || '')] = decodeURIComponent(v || '');
    }
  } catch (err) {
    /* file:// or odd environments: no query, no shots */
  }
  return out;
}

/** Clamp a number into [min, max]. */
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** Today's date as YYYY-MM-DD for score entries. */
function todayISO() {
  try {
    return new Date().toISOString().slice(0, 10);
  } catch (err) {
    return '2026-12-02';
  }
}

// ---------------------------------------------------------------------------
// Fallback world — used ONLY when world.js (Builder B) is unavailable.
// It implements the documented API with a minimal but genuinely playable
// simulation (move, fire, drifting enemies, collisions, coins, waves),
// so the title screen, shot staging and smoke tests work standalone.
// The real world replaces it in the merged repo; nothing here is a stub
// that pretends to be the full game — it is a small honest game.
// ---------------------------------------------------------------------------

function createFallbackWorld(rng) {
  const state = {
    screen: SCREEN_TITLE, mode: DEFAULT_MODE, score: 0, lives: LIVES,
    wave: 1, coins: 0, combo: 0, comboTimer: 0, comboWindow: COMBO_WINDOW_SECONDS,
    player: {
      x: PLAYER.startX, y: PLAYER.startY, vx: 0, vy: 0, r: PLAYER.radius,
      hp: PLAYER.maxHp, maxHp: PLAYER.maxHp, fireCooldown: 0, invuln: 0, shield: 0,
    },
    enemies: [], bullets: [], enemyBullets: [], coinsArr: [], powerups: [],
    particles: [], texts: [], bosses: [], shake: 0, damageFlash: 0,
    time: 0, gameOver: false, finalScore: 0, waveClear: false,
    bossActive: false, bossWarning: 0, chaseTimer: 90, sweeperX: -80,
    banner: null, kills: 0, maxCombo: 0, bossesDown: 0, flawlessWave: false,
    debug: false, fps: 0, scores: null, _spawnT: 0, _waveLeft: 0, _tookHit: false,
  };

  function spawnEnemy() {
    const side = rng.pick(['top', 'left', 'right']);
    let x = rng.range(60, FIELD.width - 60);
    let y = -30;
    if (side === 'left') { x = -30; y = rng.range(120, 400); }
    if (side === 'right') { x = FIELD.width + 30; y = rng.range(120, 400); }
    const kind = rng.weighted([['drone', 7], ['weaver', 2], ['tank', 1]]);
    const hp = kind === 'tank' ? 6 : kind === 'weaver' ? 2 : 1;
    state.enemies.push({
      x, y, vx: 0, vy: kind === 'tank' ? 55 : 140, r: kind === 'tank' ? 26 : 15,
      hp, maxHp: hp, type: kind, shape: kind === 'tank' ? 'hex' : kind === 'weaver' ? 'tri' : 'dart',
      color: kind === 'tank' ? '#c084fc' : kind === 'weaver' ? '#ff9f1c' : '#ff5d7a',
      rot: 0, flash: 0, seed: rng.next() * 10,
    });
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = rng.angle();
      const sp = rng.range(60, 320);
      state.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rng.range(0.3, 0.7), maxLife: 0.7, size: rng.range(1.5, 3.5), color,
      });
    }
  }

  function addText(x, y, text, color, size) {
    state.texts.push({ x, y, text, life: 0.9, maxLife: 0.9, size: size || 16, color: color || '#ffffff' });
  }

  return {
    state,
    reset(mode) {
      state.mode = mode || DEFAULT_MODE;
      state.score = 0; state.lives = LIVES; state.wave = 1; state.coins = 0;
      state.combo = 0; state.comboTimer = 0; state.kills = 0; state.maxCombo = 0;
      state.bossesDown = 0; state.time = 0; state.gameOver = false; state.finalScore = 0;
      state.waveClear = false; state.bossActive = false; state.bossWarning = 0;
      state.chaseTimer = 90; state.sweeperX = -80; state.banner = null;
      state.enemies = []; state.bullets = []; state.enemyBullets = [];
      state.coinsArr = []; state.powerups = []; state.particles = [];
      state.texts = []; state.bosses = []; state.shake = 0; state.damageFlash = 0;
      state.player.x = PLAYER.startX; state.player.y = PLAYER.startY;
      state.player.vx = 0; state.player.vy = 0;
      state.player.hp = PLAYER.maxHp; state.player.maxHp = PLAYER.maxHp;
      state.player.fireCooldown = 0; state.player.invuln = 2; state.player.shield = 0;
      state._spawnT = 0; state._waveLeft = 6; state._tookHit = false;
    },
    startMode(mode) {
      this.reset(mode);
      state.screen = SCREEN_PLAY;
      const intro = { survival: 'WAVE 1', chase: '90 SECONDS', boss: 'HEXA AWAKENS' }[mode] || 'WAVE 1';
      state.banner = { text: intro, sub: 'Good luck, Runner.', until: 2, duration: 2 };
    },
    step(dt, input, attract) {
      let events = 0;
      state.time += dt;
      const p = state.player;
      if (attract) {
        // Attract drift: the ship bobs gently; a few enemies wander.
        p.x = FIELD.width / 2 + Math.sin(state.time * 0.35) * 200;
        p.y = 380 + Math.sin(state.time * 0.7) * 80;
        if (state.enemies.length < 3 && rng.chance(dt * 0.5)) spawnEnemy();
        for (const e of state.enemies) { e.y += e.vy * dt * 0.4; e.rot += dt; }
        state.enemies = state.enemies.filter((e) => e.y < FIELD.height + 60);
        return 0;
      }
      if (state.gameOver) return 0;
      // Movement.
      const dir = input.direction ? input.direction() : { x: 0, y: 0 };
      p.vx += dir.x * PLAYER.accel * dt;
      p.vy += dir.y * PLAYER.accel * dt;
      const damp = Math.exp(-PLAYER.drag * dt);
      p.vx *= damp; p.vy *= damp;
      const sp = Math.hypot(p.vx, p.vy);
      const max = PLAYER.speed;
      if (sp > max) { p.vx = (p.vx / sp) * max; p.vy = (p.vy / sp) * max; }
      p.x = clamp(p.x + p.vx * dt, 20, FIELD.width - 20);
      p.y = clamp(p.y + p.vy * dt, 120, FIELD.height - 20);
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      p.invuln = Math.max(0, p.invuln - dt);
      p.shield = Math.max(0, (p.shield || 0) - dt);
      if (input.firing && p.fireCooldown <= 0) {
        p.fireCooldown = PLAYER.fireCooldown;
        state.bullets.push({ x: p.x, y: p.y - 20, vx: 0, vy: -PLAYER.bulletSpeed, r: PLAYER.bulletRadius, damage: 1 });
      }
      // Spawning.
      state._spawnT -= dt;
      if (state._spawnT <= 0 && state._waveLeft > 0) {
        state._spawnT = 0.9;
        state._waveLeft -= 1;
        spawnEnemy();
      }
      // Enemies drift + bullets move.
      for (const e of state.enemies) {
        e.y += e.vy * dt;
        e.x += Math.sin(state.time * 2 + (e.seed || 0)) * 20 * dt;
        e.rot += dt * 0.8;
        e.flash = Math.max(0, (e.flash || 0) - dt * 6);
      }
      for (const b of state.bullets) { b.y += b.vy * dt; b.x += b.vx * dt; }
      state.bullets = state.bullets.filter((b) => b.y > -30 && b.y < FIELD.height + 30);
      // Bullet vs enemy.
      for (const b of state.bullets) {
        for (const e of state.enemies) {
          const dx = b.x - e.x; const dy = b.y - e.y;
          const rr = (b.r || 5) + (e.r || 15);
          if (dx * dx + dy * dy < rr * rr) {
            b.dead = true; e.hp -= b.damage || 1; e.flash = 1;
            if (e.hp <= 0) {
              e.dead = true;
              state.kills += 1;
              state.combo += 1;
              state.comboTimer = state.comboWindow;
              state.maxCombo = Math.max(state.maxCombo, state.combo);
              const mult = Math.min(8, 1 + (state.combo - 1) * 0.5);
              const pts = Math.round((e.type === 'tank' ? 300 : e.type === 'weaver' ? 150 : 100) * mult);
              state.score += pts;
              addText(e.x, e.y, '+' + pts, '#aef7ff', 15);
              burst(e.x, e.y, e.color, 12);
              state.shake = Math.max(state.shake, 4);
              for (let i = 0; i < (e.type === 'tank' ? 5 : 2); i++) {
                state.coinsArr.push({ x: e.x + rng.jitter(20), y: e.y + rng.jitter(20), r: 9, spin: rng.next() * 6, value: 25 });
              }
            }
            break;
          }
        }
      }
      state.bullets = state.bullets.filter((b) => !b.dead);
      state.enemies = state.enemies.filter((e) => !e.dead && e.y < FIELD.height + 80);
      // Enemy vs player.
      if (p.invuln <= 0) {
        for (const e of state.enemies) {
          const dx = p.x - e.x; const dy = p.y - e.y;
          const rr = (p.r || 16) + (e.r || 15) - 4;
          if (dx * dx + dy * dy < rr * rr) {
            e.dead = true;
            burst(e.x, e.y, e.color, 14);
            if ((p.shield || 0) > 0) {
              p.shield = 0;
              addText(p.x, p.y - 30, 'SHIELD DOWN', '#7dd3fc', 16);
            } else {
              p.hp -= 1;
              state._tookHit = true;
              state.combo = 0; state.comboTimer = 0;
              state.damageFlash = 1;
              state.shake = 12;
              events |= EVENT_HIT;
              addText(p.x, p.y - 30, 'HIT!', '#ff5d7a', 18);
              if (p.hp <= 0) {
                state.lives -= 1;
                burst(p.x, p.y, '#22e6ff', 30);
                if (state.lives <= 0) {
                  state.gameOver = true;
                  state.finalScore = state.score;
                  events |= EVENT_OVER;
                } else {
                  p.hp = p.maxHp;
                  p.x = PLAYER.respawnX; p.y = PLAYER.respawnY;
                  p.vx = 0; p.vy = 0; p.invuln = 2;
                }
              } else {
                p.invuln = 2;
              }
            }
            break;
          }
        }
      }
      state.enemies = state.enemies.filter((e) => !e.dead);
      // Coins: drift toward the player inside the magnet radius.
      for (const c of state.coinsArr) {
        const dx = p.x - c.x; const dy = p.y - c.y;
        const d = Math.hypot(dx, dy);
        if (d < 90 && d > 1) { c.x += (dx / d) * 420 * dt; c.y += (dy / d) * 420 * dt; }
        if (d < 26) {
          c.dead = true;
          state.coins += 1;
          state.score += 25;
          events |= EVENT_COIN;
        }
      }
      state.coinsArr = state.coinsArr.filter((c) => !c.dead);
      // Wave clear: all spawned and all dead.
      if (state._waveLeft <= 0 && state.enemies.length === 0 && !state.gameOver) {
        state.wave += 1;
        state._waveLeft = 6 + state.wave * 2;
        state.waveClear = true;
        const bonus = 500 + 100 * state.wave;
        state.score += bonus;
        state.banner = { text: 'WAVE ' + state.wave, sub: 'Clear bonus +' + bonus, until: state.time + 2, duration: 2 };
        state.flawlessWave = !state._tookHit;
        state._tookHit = false;
        events |= EVENT_WAVE;
      }
      // Combo decay, particles, texts, shake decay.
      state.comboTimer = Math.max(0, state.comboTimer - dt);
      if (state.comboTimer <= 0) state.combo = 0;
      for (const pt of state.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt; }
      state.particles = state.particles.filter((pt) => pt.life > 0);
      for (const t of state.texts) { t.y -= 40 * dt; t.life -= dt; }
      state.texts = state.texts.filter((t) => t.life > 0);
      state.shake = Math.max(0, state.shake - dt * 30);
      state.damageFlash = Math.max(0, state.damageFlash - dt * 3);
      if (state.mode === 'chase') {
        state.chaseTimer -= dt;
        state.sweeperX = Math.min(400, -80 + state.time * 26);
        if (state.chaseTimer <= 0) {
          state.gameOver = true;
          state.finalScore = state.score;
          events |= EVENT_OVER;
        }
      }
      return events;
    },
  };
}

// ---------------------------------------------------------------------------
// Boot — wires the DOM, subsystems and state machine together, then starts
// the fixed-step loop. Called once, at module load (the script tag is at
// the end of the body, so the canvas already exists). Every step is
// guarded: a failure in one subsystem (audio, storage, world module)
// degrades the game instead of killing it.
// ---------------------------------------------------------------------------

async function boot() {
  const canvas = document.getElementById('game');
  const statusEl = document.getElementById('status');
  if (!canvas) return; // nothing to play on; index.html shows fallback

  const query = parseQuery();
  const seed = query.daily === '1'
    ? dailySeed()
    : Number(query.seed) > 0 ? Math.floor(Number(query.seed)) : DEFAULT_SEED;
  const shotName = typeof query.shot === 'string' ? query.shot : null;
  const isShot = shotName === 'start' || shotName === 'play' || shotName === 'boss' || shotName === 'end';
  const debug = query.debug === '1';

  // --- subsystems ------------------------------------------------------------
  const rng = createRandom(seed);
  const input = createInput(canvas);
  const audio = createAudio();
  const renderer = createRenderer(canvas);
  const scripted = createScriptedInput({ direction: { x: 0, y: 0 }, firing: false });

  // Mute preference restores before the first note plays.
  let muted = false;
  try {
    muted = readMuted();
    audio.setMuted(muted);
  } catch (err) {
    muted = false;
  }

  // --- world (Builder B) with the fallback above ------------------------------
  let world = null;
  let worldEvents = { EVENT_HIT, EVENT_OVER, EVENT_WAVE, EVENT_BOSS };
  try {
    const mod = await import('./world.js');
    if (mod && typeof mod.createWorld === 'function') {
      world = mod.createWorld(createRandom(seed));
      if (mod.EVENT_HIT) worldEvents = {
        EVENT_HIT: mod.EVENT_HIT, EVENT_OVER: mod.EVENT_OVER,
        EVENT_WAVE: mod.EVENT_WAVE, EVENT_BOSS: mod.EVENT_BOSS,
      };
    }
  } catch (err) {
    // world.js not present yet (slice A tested standalone) — use the
    // fallback world. The merged repo always ships the real one.
    world = createFallbackWorld(createRandom(seed));
  }
  if (!world) world = createFallbackWorld(createRandom(seed));

  // Optional overlay click handler (screens.js, Builder C). Loaded
  // dynamically so its absence degrades to the built-in geometry.
  let overlayClick = null;
  try {
    const screens = await import('./screens.js');
    if (screens && typeof screens.handleOverlayClick === 'function') {
      overlayClick = screens.handleOverlayClick;
    }
  } catch (err) {
    overlayClick = null;
  }

  // Optional shot stager (shots.js, Builder C) — same graceful fallback.
  let stageShotFn = null;
  try {
    const shots = await import('./shots.js');
    if (shots && typeof shots.stageShot === 'function') stageShotFn = shots.stageShot;
  } catch (err) {
    stageShotFn = null;
  }

  // --- run state (owned by main.js, not by the world) -------------------------
  let screen = SCREEN_TITLE;
  let prevScreen = SCREEN_TITLE; // where HELP/SHOP return to
  let mode = readLastModeSafe();
  let best = readBestSafe();
  let scores = readScoresSafe();
  let paused = false;
  let runActive = false;         // a run is in progress (not title/over)
  let runSummary = null;         // filled at game over (for the overlay)
  let sessionStats = {           // this browser session only (not saved)
    runs: 0, totalScore: 0, bestRun: 0, totalCoins: 0,
    startedAt: new Date().toISOString(),
  };
  let lastIntensityAt = 0;       // performance.now() of the last music-intensity update
  let stepErrors = 0;            // consecutive world.step() throws (recovery)
  let hitMilestones = new Set(); // milestone keys already celebrated this run
  let lastActions = 0;
  let fps = 60;
  let frames = 0;
  let fpsTime = 0;
  let paints = 0;                // frames painted (shot-ready gate)
  let shotReady = false;
  let announced = '';            // last #status text (avoid repeats)
  let helpReturn = SCREEN_TITLE;
  let shopReturn = SCREEN_TITLE;
  let tipIndex = 0;              // rotating title-screen tip
  let lastActivityAt = 0;        // performance.now() of last input
  let lastTipAt = 0;             // performance.now() of last idle tip
  let startTime = 0;             // performance.now() at boot
  let audioUnlocked = false;     // ensure() has been called once
  let overFinalised = false;     // game-over bookkeeping runs once

  function readBestSafe() {
    try { return readBest(); } catch (err) { return 0; }
  }
  function readScoresSafe() {
    try { return readScores(); } catch (err) { return { survival: [], chase: [], boss: [], total: [] }; }
  }
  function readLastModeSafe() {
    try { return readLastMode(); } catch (err) { return DEFAULT_MODE; }
  }

  // --- announcements (screen-reader status line) ------------------------------
  function announce(text) {
    if (!text || text === announced) return;
    announced = text;
    if (statusEl) {
      statusEl.textContent = '';
      // Clearing first forces assistive tech to re-read identical text.
      window.setTimeout(() => { if (statusEl) statusEl.textContent = text; }, 30);
    }
  }

  function announceScreen() {
    switch (screen) {
      case SCREEN_TITLE:
        announce('Neon Vault Arcade. Title screen. Press Enter or click to choose a mode.');
        break;
      case SCREEN_MODESELECT:
        announce('Choose a mode. Press 1 for Wave Survival, 2 for Time-Attack Chase, 3 for Boss Rush.');
        break;
      case SCREEN_PLAY:
        announce(`${MODES[mode].name}. Score ${formatScore(world.state.score)}. ${world.state.lives} ships left.`);
        break;
      case SCREEN_PAUSED:
        announce('Paused. Press P to resume, H for help, M to mute.');
        break;
      case SCREEN_OVER:
        announce(`Game over. Final score ${formatScore(world.state.finalScore || world.state.score)}. Press R to play again.`);
        break;
      case SCREEN_HELP:
        announce('Help. Controls and scoring. Press Escape or H to go back.');
        break;
      case SCREEN_SHOP:
        announce('Vault shop. Spend banked coins on upgrades. Press Escape to go back.');
        break;
      default:
        break;
    }
  }

  // --- screen switching --------------------------------------------------------
  function setScreen(next) {
    if (next === screen) return;
    prevScreen = screen;
    screen = next;
    // Leaving the shop unfreezes the world: the world froze itself when it
    // opened the shop (shopOpen), and only closeShop() resumes it. Without
    // this the run stayed frozen on a live-looking play field forever.
    // Coordinator note (integration): nothing called closeShop before.
    if (prevScreen === SCREEN_SHOP && next !== SCREEN_SHOP) {
      try { closeShop(world.state); } catch (err) { /* world may be the fallback */ }
    }
    world.state.screen = next;
    input.clear();
    try {
      if (renderer.beginTransition) renderer.beginTransition('fade');
    } catch (err) { /* transitions are cosmetic */ }
    if (next === SCREEN_PLAY) {
      runActive = true;
      paused = false;
      startMusic(mode);
      announceScreen();
    } else if (next === SCREEN_PAUSED) {
      paused = true;
      audio.stopMusic();
      announceScreen();
    } else if (next === SCREEN_OVER) {
      runActive = false;
      audio.stopMusic();
      announceScreen();
    } else {
      if (next === SCREEN_TITLE || next === SCREEN_MODESELECT) {
        runActive = false;
        audio.stopMusic();
        // Title music: a calm menu loop once the player has unlocked
        // audio (never before the first gesture — autoplay policy).
        if (audioUnlocked) {
          try { audio.music('menu'); } catch (err) { /* ignore */ }
        }
      }
      announceScreen();
    }
  }

  // --- audio helpers ------------------------------------------------------------
  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    try { audio.ensure(); } catch (err) { /* silent without audio */ }
  }

  function startMusic(modeId) {
    if (!audioUnlocked) return;
    try {
      const musicMode = MODES[modeId] ? MODES[modeId].music : 'survival';
      audio.music(musicMode);
    } catch (err) { /* music is optional */ }
  }

  function toggleMute() {
    muted = !muted;
    try {
      audio.setMuted(muted);
      saveMuted(muted);
    } catch (err) { /* preference not saved, but the toggle still applies */ }
    announce(muted ? 'Muted.' : 'Sound on.');
    return muted;
  }

  // --- run lifecycle ---------------------------------------------------------------
  function startRun(modeId) {
    const m = MODES[modeId] ? modeId : DEFAULT_MODE;
    mode = m;
    try { saveLastMode(m); } catch (err) { /* ignore */ }
    overFinalised = false;
    runSummary = null;
    hitMilestones = new Set();
    unlockAudio();
    try {
      world.startMode(m);
    } catch (err) {
      world.reset(m);
      world.state.screen = SCREEN_PLAY;
    }
    world.state.scores = scores;
    world.state.fps = fps;
    setScreen(SCREEN_PLAY);
    try {
      audio.sfx('click');
      playJingle(audio, 'runStart');
      playCountdown(audio);
    } catch (err) { /* ignore */ }
    const intro = MODE_INTROS[m] || MODE_INTROS.survival;
    world.state.banner = {
      text: intro.title, sub: intro.sub,
      until: (world.state.time || 0) + 2.2, duration: 2.2,
    };
    // First-run hint: a player with no recorded history gets one
    // practical tip announced (and the banner sub carries the mode
    // hint). Veterans never see it — the check is the history table.
    try {
      const history = readHistory();
      if (history.length === 0 && best === 0) {
        const tip = TIPS[Math.floor(Math.random() * TIPS.length)];
        announce(`${intro.sub} Tip: ${tip}`);
      }
    } catch (err) { /* ignore */ }
  }

  function pauseRun() {
    if (screen !== SCREEN_PLAY) return;
    setScreen(SCREEN_PAUSED);
    try { audio.sfx('click'); } catch (err) { /* ignore */ }
  }

  function resumeRun() {
    if (screen !== SCREEN_PAUSED) return;
    setScreen(SCREEN_PLAY);
    try { audio.sfx('click'); } catch (err) { /* ignore */ }
  }

  /** Abandon the run from the pause screen: back to the title screen.
   * The run's score is NOT saved (a quit is not a finish — only a
   * run that ends through game over or the chase buzzer banks its
   * score and coins). Coins collected mid-run stay collected only on
   * a finished run, so quitting forfeits them: the pause screen says
   * so, and this function enforces it by finalising nothing. */
  function quitRun() {
    if (screen !== SCREEN_PAUSED) return;
    runActive = false;
    try {
      world.reset(null);
      world.state.screen = SCREEN_TITLE;
    } catch (err) { /* ignore */ }
    setScreen(SCREEN_TITLE);
    try { audio.sfx('click'); } catch (err) { /* ignore */ }
    announce('Run abandoned. Back at the title screen.');
  }

  /** One-time bookkeeping when a run ends (scores, vault, history). */
  function finaliseGameOver() {
    if (overFinalised) return;
    overFinalised = true;
    const st = world.state;
    const finalScore = st.finalScore || st.score || 0;
    const runCoins = st.coins || 0;
    const summary = {
      mode,
      score: finalScore,
      wave: st.wave || 1,
      coins: runCoins,
      kills: st.kills || 0,
      maxCombo: st.maxCombo || 0,
      bossesDown: st.bossesDown || 0,
      time: st.time || 0,
      date: todayISO(),
      isBest: false,
      rank: 0,
      isTop: false,
      newAchievements: [],
    };
    try {
      const prevBest = best;
      best = saveBest(finalScore);
      summary.isBest = finalScore > prevBest && finalScore > 0;
      const placed = saveScore(mode, { score: finalScore, wave: summary.wave, date: summary.date });
      summary.rank = placed.rank || 0;
      summary.isTop = !!placed.isTop;
      scores = placed.table || scores;
      st.scores = scores;
      if (runCoins > 0) addVaultCoins(runCoins);
      addHistory({ mode, score: finalScore, wave: summary.wave, coins: runCoins, kills: summary.kills });
      try {
        const streak = recordStreakDay(summary.date);
        summary.streak = streak.count;
      } catch (err) {
        summary.streak = 0;
      }
    } catch (err) {
      /* a failed save must never hide the game-over screen */
    }
    // Achievements: pure checks over the summary (see config.js for
    // the documented `test` strings — the checks live here).
    try {
      const found = [];
      const has = (id) => found.includes(id);
      void has;
      if (summary.kills >= 1) found.push('first-blood');
      if (mode === 'survival' && summary.wave >= 5) found.push('wave-5');
      if (mode === 'survival' && summary.wave >= 10) found.push('wave-10');
      if (mode === 'survival' && summary.wave >= 20) found.push('wave-20');
      if (mode === 'survival' && summary.wave >= 30) found.push('wave-30');
      if (summary.maxCombo >= 8) found.push('combo-8');
      if (summary.maxCombo >= 20) found.push('combo-20');
      if (summary.score >= 250000) found.push('score-250k');
      if (summary.coins >= 1000) found.push('coin-1000');
      if (summary.bossesDown >= 1) found.push('boss-1');
      if (summary.bossesDown >= 3) found.push('boss-3');
      if (mode === 'chase' && summary.time >= 60) found.push('chase-60');
      if (summary.score >= 100000) found.push('score-100k');
      if (st.flawlessWave) found.push('no-hit-wave');
      summary.newAchievements = found;
      summary.achievementNames = found.map((id) => {
        const a = ACHIEVEMENTS.find((x) => x.id === id);
        return a ? a.name : id;
      });
    } catch (err) {
      summary.newAchievements = [];
    }
    runSummary = summary;
    st.runSummary = summary;
    // Run recap, announced for screen readers and logged for the
    // session: one line that says how the run went, without opening
    // the overlay. The overlay (screens.js) renders the same numbers.
    const recap = `Game over. ${MODES[mode].name}, final score ${formatScore(finalScore)}`
      + `, wave ${summary.wave}, ${summary.kills} kills, ${summary.coins} coins banked`
      + (summary.isBest ? ', new best score!' : '.')
      + (summary.rank > 0 ? ` Ranked #${summary.rank} in ${MODES[mode].name}.` : '');
    announce(recap);
    // Session tally (this browser session only — never persisted).
    sessionStats.runs += 1;
    sessionStats.totalScore += finalScore;
    sessionStats.totalCoins += runCoins;
    if (finalScore > sessionStats.bestRun) sessionStats.bestRun = finalScore;
    try {
      audio.sfx('gameOver');
      playJingle(audio, 'gameOver');
      if (summary.isBest) playJingle(audio, 'newBest');
    } catch (err) { /* ignore */ }
  }

  /** Milestone watcher: celebrates combo/score/wave thresholds once
   * per run with a banner line, a sound and a status announcement.
   * Called once per rendered frame while playing (cheap: 7 checks). */
  function checkMilestones() {
    if (screen !== SCREEN_PLAY) return;
    const st = world.state;
    for (const m of MILESTONES) {
      const key = m.kind + ':' + m.at;
      if (hitMilestones.has(key)) continue;
      let hit = false;
      if (m.kind === 'combo' && (st.maxCombo || 0) >= m.at) hit = true;
      if (m.kind === 'score' && (st.score || 0) >= m.at) hit = true;
      if (m.kind === 'wave' && (st.wave || 0) >= m.at) hit = true;
      if (!hit) continue;
      hitMilestones.add(key);
      try {
        audio.sfx(m.sound || 'combo');
        playJingle(audio, 'milestone');
      } catch (err) { /* ignore */ }
      announce(m.text);
    }
  }

  // --- world event handling ---------------------------------------------------------
  function handleWorldEvents(events) {
    if (!events) return;
    const st = world.state;
    if (events & worldEvents.EVENT_HIT) {
      try { audio.sfx('hit'); } catch (err) { /* ignore */ }
      if (st.lives === 1) announce('Warning: last ship.');
    }
    if (events & worldEvents.EVENT_WAVE) {
      try {
        audio.sfx('waveClear');
        playJingle(audio, 'waveClear');
      } catch (err) { /* ignore */ }
      announce(`Wave ${st.wave} cleared. Score ${formatScore(st.score)}.`);
    }
    if (events & worldEvents.EVENT_BOSS) {
      try {
        audio.sfx('bossDie');
        playJingle(audio, 'bossDown');
      } catch (err) { /* ignore */ }
      announce(`Guardian defeated. ${st.bossesDown} down. Score ${formatScore(st.score)}.`);
    }
    if (events & EVENT_COIN) {
      try { audio.sfx('coin'); } catch (err) { /* ignore */ }
    }
    if (events & EVENT_POWERUP) {
      try { audio.sfx('powerup'); } catch (err) { /* ignore */ }
    }
    if (events & EVENT_COMBO) {
      try { audio.sfx('combo'); } catch (err) { /* ignore */ }
    }
    if (events & worldEvents.EVENT_OVER) {
      finaliseGameOver();
      setScreen(SCREEN_OVER);
    }
  }

  // --- input routing ------------------------------------------------------------------
  function inRect(x, y, r) {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  /** Route one click (FIELD coords) for the current screen. */
  function handleClick(x, y) {
    unlockAudio();
    // The overlay module owns its own buttons when it says so.
    if (overlayClick) {
      try {
        const action = overlayClick(screen, x, y, world.state);
        if (typeof action === 'string' && action) {
          if (routeOverlayAction(action)) return;
        }
      } catch (err) {
        /* fall through to the built-in geometry */
      }
    }
    if (screen === SCREEN_TITLE) {
      setScreen(SCREEN_MODESELECT);
      try { audio.sfx('click'); } catch (err) { /* ignore */ }
      return;
    }
    if (screen === SCREEN_MODESELECT) {
      for (const card of MODE_CARD_RECTS) {
        if (inRect(x, y, card)) {
          startRun(card.mode);
          return;
        }
      }
      return;
    }
    if (screen === SCREEN_OVER) {
      if (inRect(x, y, OVER_BUTTON_RECTS.again)) {
        startRun(mode);
        return;
      }
      if (inRect(x, y, OVER_BUTTON_RECTS.modes)) {
        setScreen(SCREEN_MODESELECT);
        try { audio.sfx('click'); } catch (err) { /* ignore */ }
        return;
      }
      return;
    }
    if (screen === SCREEN_HELP || screen === SCREEN_SHOP) {
      // Click anywhere on help/shop goes back (buttons included — the
      // overlay draws its own back button; this is the safety net).
      setScreen(screen === SCREEN_HELP ? helpReturn : shopReturn);
      try { audio.sfx('click'); } catch (err) { /* ignore */ }
      return;
    }
    // In play / pause, clicks are aim/fire — the world reads input.firing.
  }

  /** Actions returned by screens.js handleOverlayClick(). */
  function routeOverlayAction(action) {
    if (action === 'start' || action === 'to-modes') {
      setScreen(SCREEN_MODESELECT);
      return true;
    }
    if (action === 'back') {
      if (screen === SCREEN_HELP) setScreen(helpReturn);
      else if (screen === SCREEN_SHOP) setScreen(shopReturn);
      else if (screen === SCREEN_PAUSED) resumeRun();
      else setScreen(SCREEN_TITLE);
      return true;
    }
    if (action === 'help') {
      helpReturn = screen;
      setScreen(SCREEN_HELP);
      return true;
    }
    if (action === 'shop') {
      shopReturn = screen;
      setScreen(SCREEN_SHOP);
      return true;
    }
    if (action === 'restart' || action === 'again') {
      startRun(mode);
      return true;
    }
    if (action === 'resume') {
      resumeRun();
      return true;
    }
    if (action === 'quit') {
      quitRun();
      return true;
    }
    if (action && action.startsWith('mode:')) {
      const id = action.slice(5);
      if (MODES[id]) {
        startRun(id);
        return true;
      }
    }
    if (action && action.startsWith('buy:')) {
      const id = action.slice(4);
      try {
        // In-run shop: spends RUN coins (state.coins) and applies the upgrade
        // to the live player at once (shop.js). Coordinator note: the old
        // code called storage.js buyUpgrade, which spent persistent vault
        // coins and changed nothing in the run.
        const ok = buyRunUpgrade(world.state, id);
        if (ok) {
          playJingle(audio, 'shopBuy');
          const lvl = (world.state.upgrades && world.state.upgrades[id]) || 0;
          announce(`Bought ${id}, level ${lvl}. Balance ${world.state.coins} coins.`);
        } else {
          announce(world.state.shopError === 'maxed' ? 'Already maxed.' : 'Not enough coins.');
        }
      } catch (err) { /* ignore */ }
      return true;
    }
    return false;
  }

  /** Route the edge-action bitmask for the current screen. */
  function handleActions(actions) {
    if (!actions) return;
    if (actions & ACTION_MUTE) toggleMute();
    if (actions & ACTION_DEBUG) {
      try {
        world.state.debug = !world.state.debug;
        announce(world.state.debug ? 'Debug overlay on.' : 'Debug overlay off.');
      } catch (err) { /* ignore */ }
    }
    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_CONFIRM) {
        unlockAudio();
        setScreen(SCREEN_MODESELECT);
        try { audio.sfx('click'); } catch (err) { /* ignore */ }
      } else if (actions & ACTION_HELP) {
        helpReturn = SCREEN_TITLE;
        setScreen(SCREEN_HELP);
      } else if (actions & ACTION_SHOP) {
        shopReturn = SCREEN_TITLE;
        setScreen(SCREEN_SHOP);
      } else {
        const modeId = modeActionToId(actions);
        if (modeId) startRun(modeId);
      }
      return;
    }
    if (screen === SCREEN_MODESELECT) {
      const modeId = modeActionToId(actions);
      if (modeId) {
        startRun(modeId);
        return;
      }
      if (actions & ACTION_HELP) {
        helpReturn = SCREEN_MODESELECT;
        setScreen(SCREEN_HELP);
      } else if (actions & ACTION_SHOP) {
        shopReturn = SCREEN_MODESELECT;
        setScreen(SCREEN_SHOP);
      } else if (actions & ACTION_BACK) {
        setScreen(SCREEN_TITLE);
      }
      return;
    }
    if (screen === SCREEN_PLAY) {
      if (actions & ACTION_PAUSE) {
        pauseRun();
        return;
      }
      if (actions & ACTION_HELP) {
        helpReturn = SCREEN_PLAY;
        // Help from play pauses the run underneath.
        setScreen(SCREEN_PAUSED);
        helpReturn = SCREEN_PAUSED;
        setScreen(SCREEN_HELP);
        return;
      }
      return;
    }
    if (screen === SCREEN_PAUSED) {
      if (actions & ACTION_PAUSE) {
        resumeRun();
      } else if (actions & ACTION_BACK) {
        resumeRun();
      } else if (actions & ACTION_QUIT) {
        quitRun();
      } else if (actions & ACTION_HELP) {
        helpReturn = SCREEN_PAUSED;
        setScreen(SCREEN_HELP);
      } else if (actions & ACTION_SHOP) {
        shopReturn = SCREEN_PAUSED;
        setScreen(SCREEN_SHOP);
      } else if (actions & ACTION_RESTART) {
        startRun(mode);
      }
      return;
    }
    if (screen === SCREEN_OVER) {
      if (actions & ACTION_RESTART) {
        startRun(mode);
      } else if (actions & ACTION_CONFIRM) {
        setScreen(SCREEN_MODESELECT);
      } else if (actions & ACTION_HELP) {
        helpReturn = SCREEN_OVER;
        setScreen(SCREEN_HELP);
      } else if (actions & ACTION_BACK) {
        setScreen(SCREEN_MODESELECT);
      }
      return;
    }
    if (screen === SCREEN_HELP) {
      if (actions & (ACTION_BACK | ACTION_HELP | ACTION_PAUSE)) {
        setScreen(helpReturn);
        try { audio.sfx('click'); } catch (err) { /* ignore */ }
      }
      return;
    }
    if (screen === SCREEN_SHOP) {
      // Digit keys 1–8 buy the matching upgrade (the shop footer promises
      // it; digits 1–3 arrive as ACTION_MODE1..3, 4–8 as ACTION_BUY4..8).
      const buyBits = [
        [ACTION_MODE1, '1'], [ACTION_MODE2, '2'], [ACTION_MODE3, '3'],
        [ACTION_BUY4, '4'], [ACTION_BUY5, '5'], [ACTION_BUY6, '6'],
        [ACTION_BUY7, '7'], [ACTION_BUY8, '8'],
      ];
      for (const [bit, key] of buyBits) {
        if (actions & bit) {
          const upg = SHOP_UPGRADES.find((u) => u.key === key);
          if (upg) routeOverlayAction(`buy:${upg.id}`);
          return;
        }
      }
      if (actions & (ACTION_CONFIRM | ACTION_BACK | ACTION_SHOP | ACTION_PAUSE)) {
        setScreen(shopReturn);
        try { audio.sfx('click'); } catch (err) { /* ignore */ }
      }
      return;
    }
  }

  /** Merge keyboard + gamepad into one input view for the world step. */
  function mergedInput() {
    const pad = pollGamepad();
    const kbDir = input.direction();
    let x = kbDir.x;
    let y = kbDir.y;
    if (x === 0 && y === 0) {
      x = pad.direction.x;
      y = pad.direction.y;
    }
    const firing = input.firing || pad.firing;
    const actions = lastActions | pad.actions;
    lastActions = 0;
    return {
      direction: () => ({ x, y }),
      get firing() {
        return firing;
      },
      takeActions: () => {
        const a = actions;
        return a;
      },
      aim: input.aim,
      clicked: () => input.clicked(),
    };
  }

  // --- fixed-step loop -------------------------------------------------------------------
  let rafId = 0;
  let lastTime = 0;
  let accumulator = 0;

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    if (!lastTime) lastTime = now;
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!(dt > 0)) dt = STEP;
    if (dt > MAX_FRAME) dt = MAX_FRAME;

    // FPS meter (rolling 500ms window) — written into state for the
    // debug overlay and for shot staging diagnostics.
    frames += 1;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      fps = Math.round(frames / fpsTime);
      frames = 0;
      fpsTime = 0;
      world.state.fps = fps;
    }

    // Drain input once per rendered frame: edge actions are consumed
    // here, movement/firing are read live inside each world step.
    const actions = input.takeActions();
    lastActions = actions;
    if (actions) lastActivityAt = now;
    let click = input.clicked();
    while (click) {
      lastActivityAt = now;
      handleClick(click.x, click.y);
      click = input.clicked();
    }
    // Idle title screen: rotate a gameplay tip through #status every
    // 20s so a player staring at the title still learns the game.
    // Never fires in shot mode (screenshots must stay deterministic).
    if (!isShot && screen === SCREEN_TITLE && now - lastActivityAt > 20000 && now - lastTipAt > 20000) {
      lastTipAt = now;
      announce('Tip: ' + TIPS[tipIndex % TIPS.length]);
      tipIndex += 1;
    }
    // A keydown is also an audio unlock (autoplay policy): the first
    // gesture anywhere starts the context so music can begin.
    if (actions & (ACTION_CONFIRM | ACTION_PAUSE | ACTION_MUTE)) unlockAudio();
    handleActions(actions);

    // Adaptive music intensity, once a second: the mix heats up as
    // the wave climbs, the chase clock runs down, or a boss enrages.
    if (now - lastIntensityAt >= 1000 && audioUnlocked) {
      lastIntensityAt = now;
      try {
        audio.setIntensity(intensityForState(world.state));
      } catch (err) { /* ignore */ }
    }

    // Fixed-step simulation. Title/mode-select run the world in
    // attract mode (drift, no gameplay); play steps normally; paused /
    // over / help / shop freeze the simulation (render keeps animating
    // so the backdrop stays alive behind the overlay). Shot mode freezes
    // too: the staged frame is the screenshot, and live stepping would
    // drain its bullets and drift its enemies before the capture.
    // Coordinator note (integration).
    const attract = screen === SCREEN_TITLE || screen === SCREEN_MODESELECT;
    const frozen = isShot || screen === SCREEN_PAUSED || screen === SCREEN_OVER
      || screen === SCREEN_HELP || screen === SCREEN_SHOP;
    if (!frozen) {
      accumulator += dt;
      let steps = 0;
      while (accumulator >= STEP && steps < 16) {
        const view = mergedInput();
        let events = 0;
        try {
          events = world.step(STEP, view, attract) || 0;
          stepErrors = 0;
        } catch (err) {
          // A world error mid-run must not freeze the page. After 3
          // consecutive failures the real world is swapped for the
          // fallback world (same API, simpler rules) so the run can
          // continue instead of dying on a black screen.
          stepErrors += 1;
          if (typeof window !== 'undefined') window.__neonVaultError = String(err && err.message || err);
          if (stepErrors >= 3) {
            try {
              const keep = { score: world.state.score, mode: world.state.mode, lives: world.state.lives };
              world = createFallbackWorld(createRandom(seed));
              world.reset(keep.mode);
              world.state.score = keep.score;
              world.state.lives = keep.lives;
              world.state.screen = screen;
              announce('Recovered to a safe simulation. The run continues.');
            } catch (ignored) { /* keep the broken world; next frame retries */ }
            stepErrors = 0;
          }
          accumulator = 0;
          break;
        }
        if (screen === SCREEN_PLAY) handleWorldEvents(events);
        accumulator -= STEP;
        steps += 1;
      }
      if (steps >= 16) accumulator = 0; // spiral guard: drop backlog
      checkMilestones();
    }

    // The world opens the shop itself on a wave clear / boss intermission
    // (shopOpen + state.screen). Mirror it into the main screen machine so
    // the shop overlay actually draws; leaving it unmirrored froze the run
    // on a live-looking play field. Coordinator note (integration).
    if (world.state.shopOpen && screen !== SCREEN_SHOP) {
      shopReturn = screen;
      setScreen(SCREEN_SHOP);
    }

    // Paint.
    try {
      renderer.draw(world.state, screen, best, dt);
    } catch (err) {
      if (typeof window !== 'undefined') window.__neonVaultError = String(err && err.message || err);
    }
    paints += 1;

    // Shot mode: after two paints the staged frame is stable; declare
    // readiness for the harness/screenshot tool.
    if (isShot && !shotReady && paints >= SHOT_READY_PAINTS) {
      shotReady = true;
      window.__shotReady = true;
      window.__world = world.state;
    }
    // Always expose the live state (debug console, harness, tests).
    window.__world = world.state;
  }

  // --- shot staging (?shot=start|play|boss|end&seed=N) --------------------------------
  /**
   * Fallback staging, used when shots.js (Builder C) is absent. Drives
   * the world synchronously with a scripted input so the staged frame
   * is deterministic for the seed: the same seed always stages the
   * same playfield. The real stageShot() replaces this in the merged
   * repo; the contract (screen + world state after staging) is the same.
   */
  function stageShotFallback(name) {
    const script = createScriptedInput({ direction: { x: 0.3, y: -0.2 }, firing: true });
    if (name === 'start') {
      world.reset(null);
      world.state.screen = SCREEN_TITLE;
      setScreen(SCREEN_TITLE);
      // A few attract steps so the starfield/ship have settled.
      for (let i = 0; i < 30; i++) world.step(STEP, script, true);
      return;
    }
    if (name === 'play') {
      mode = 'survival';
      world.startMode('survival');
      setScreen(SCREEN_PLAY);
      script.setScript({ direction: { x: 0.4, y: -0.3 }, firing: true });
      for (let i = 0; i < Math.round(SHOT_PLAY_SECONDS / STEP); i++) {
        world.step(STEP, script, false);
      }
      return;
    }
    if (name === 'boss') {
      mode = 'boss';
      world.startMode('boss');
      setScreen(SCREEN_PLAY);
      script.setScript({ direction: { x: -0.3, y: 0.2 }, firing: true });
      for (let i = 0; i < Math.round(SHOT_BOSS_SECONDS / STEP); i++) {
        world.step(STEP, script, false);
      }
      // If the real boss has not spawned yet in the fallback world,
      // the frame still shows a live boss fight in the merged build;
      // here the wave is mid-flight, which is the honest fallback.
      return;
    }
    if (name === 'end') {
      mode = 'survival';
      world.startMode('survival');
      setScreen(SCREEN_PLAY);
      script.setScript({ direction: { x: 0.2, y: 0 }, firing: true });
      for (let i = 0; i < Math.round(SHOT_END_SECONDS / STEP); i++) {
        const ev = world.step(STEP, script, false) || 0;
        if (world.state.gameOver) break;
      }
      if (!world.state.gameOver) {
        // Force the end state for the screenshot: the run is over,
        // the score is final, the overlay shows the result.
        world.state.gameOver = true;
        world.state.finalScore = world.state.score;
        world.state.lives = 0;
      }
      finaliseGameOver();
      setScreen(SCREEN_OVER);
    }
  }

  async function stageShot(name) {
    // In shot mode the game must stay SILENT: never unlock audio, never
    // start music. Staging runs before the first painted frame.
    if (stageShotFn) {
      try {
        const scene = await stageShotFn(name, world, renderer, scripted);
        // The stager returns the screen to draw ({screen, best}) — apply it.
        // Coordinator note (integration): before this fix the return value
        // was ignored, so every ?shot= frame drew the title screen.
        if (scene && typeof scene.screen === 'string') setScreen(scene.screen);
        if (scene && scene.screen === SCREEN_OVER) finaliseGameOver();
        return;
      } catch (err) {
        // A broken stager falls back to the local staging below.
      }
    }
    stageShotFallback(name);
  }

  // --- page lifecycle ---------------------------------------------------------------------
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      pauseRun();
      announce('Paused — tab hidden.');
    }
  });

  window.addEventListener('blur', () => {
    if (screen === SCREEN_PLAY) pauseRun();
  });

  // The canvas backing store is fixed at 1280x720; if anything ever
  // resizes it, restore it so input mapping and rendering stay exact.
  window.addEventListener('resize', () => {
    if (canvas.width !== FIELD.width) canvas.width = FIELD.width;
    if (canvas.height !== FIELD.height) canvas.height = FIELD.height;
  });

  // First-gesture audio unlock (autoplay policy): any keydown or
  // pointerdown on the page unlocks the context for later music/SFX.
  const unlockOnce = () => { unlockAudio(); };
  window.addEventListener('keydown', unlockOnce, { once: false });
  window.addEventListener('pointerdown', unlockOnce, { once: false });

  // Gamepad hot-plug: announce so a player who plugs a pad in
  // mid-session knows it works (the pad is polled every step).
  window.addEventListener('gamepadconnected', () => {
    try {
      const label = gamepadLabel();
      announce(label ? `Gamepad connected: ${label}. Left stick flies, A fires.` : 'Gamepad connected. Left stick flies, A fires.');
    } catch (err) { /* ignore */ }
  });
  window.addEventListener('gamepaddisconnected', () => {
    announce('Gamepad disconnected. Keyboard and mouse still work.');
  });

  // --- debug / harness hooks ----------------------------------------------------------------
  window.__neonVault = {
    version: 'neon-vault-1.0.0',
    repo: 'best-arcade-game-20261201-2000',
    get screen() { return screen; },
    get mode() { return mode; },
    get best() { return best; },
    get muted() { return muted; },
    get shot() { return isShot ? shotName : null; },
    get seed() { return seed; },
    get debug() { return debug; },
    get session() { return { ...sessionStats }; },
    get version() { return GAME_VERSION; },
    /** One-line session report (console / harness / tests). */
    report() {
      return `Neon Vault Arcade v${GAME_VERSION} — screen ${screen}, mode ${mode}, ` +
        `best ${formatScore(best)}, session runs ${sessionStats.runs}, ` +
        `session score ${formatScore(sessionStats.totalScore)}, ` +
        `session best ${formatScore(sessionStats.bestRun)}.`;
    },
    world,
    input,
    audio,
    renderer,
    startRun,
    setScreen,
    toggleMute,
    tips: TIPS,
  };
  window.__neonVaultBooted = true;

  // --- init -----------------------------------------------------------------------------------
  world.reset(null);
  world.state.screen = SCREEN_TITLE;
  world.state.scores = scores;
  world.state.debug = debug;
  if (debug) {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('debug') === '1') world.state.debug = true;
    } catch (err) { /* ignore */ }
  }
  screen = SCREEN_TITLE;
  announceScreen();

  if (isShot) {
    await stageShot(shotName);
    // Paint twice synchronously so the first rAF already has a staged
    // frame; the loop's own paints counter then declares readiness.
    try {
      renderer.draw(world.state, screen, best, STEP);
      renderer.draw(world.state, screen, best, STEP);
      paints += 2;
    } catch (err) {
      /* the loop will paint anyway */
    }
    window.__world = world.state;
    window.__shotReady = true;
    shotReady = true;
  }

  startTime = performance.now();
  void startTime;
  lastTime = 0;
  accumulator = 0;
  rafId = requestAnimationFrame(frame);
  return { canvas, world, input, audio, renderer };
}

// Boot now. The module is loaded at the end of <body>, so the DOM is
// ready. Any boot failure is surfaced on window for the harness and
// the index.html fallback timer shows the help text instead of a
// black cabinet.
boot().catch((err) => {
  try {
    window.__neonVaultError = String(err && err.message || err);
    const f = document.getElementById('fallback');
    if (f) f.style.display = 'block';
  } catch (ignored) { /* nothing left to do */ }
});
