// ============================================================================
// NEON VAULT ARCADE — world.js (Builder B slice)
// The simulation core. Owns the state object Builder A renders, the fixed
// step, and every system that touches more than one module: movement,
// firing, bullets, collisions, combo, coins, relic hooks, damage, death,
// wave/boss events and the attract-mode idle.
//   createWorld(random) -> { state, reset(mode), step(dt, input, attract),
//                            startMode(mode) }
//   step() returns a bitmask: EVENT_HIT | EVENT_OVER | EVENT_WAVE | EVENT_BOSS
// State fields are the exact contract Builder A depends on; extra fields
// (shopOpen, flags, relicsOwned, ...) are additive and documented below.
// No network, no external assets. Imports are relative under game/.
// ============================================================================

import { FIELD, STEP, LIVES, SCREEN_TITLE, SCREEN_MODESELECT, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_OVER, SCREEN_HELP, SCREEN_SHOP } from './config.js';
import { updateEnemies, sweepEnemies, splitEnemy, liveEnemyCount, spawnEnemy, contactDamage } from './enemies.js';
import { updateBosses, sweepBosses, spawnBoss } from './bosses.js';
import { startSurvival, updateSurvival, startChase, updateChase, startBossRush, updateBossRush, onBossKilled, resumeAfterShop, startNextWave } from './modes.js';
import { dropRelic, collectRelic, updateRelicDrops } from './shop.js';
import { getRelic as getRelicDef } from './relics.js';

export const EVENT_HIT = 1;
export const EVENT_OVER = 2;
export const EVENT_WAVE = 4;
export const EVENT_BOSS = 8;

export const TAU = Math.PI * 2;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** Normalize the random source into a bare () => [0,1) function. */
export function normalizeRandom(random) {
  if (typeof random === 'function') return random;
  if (random && typeof random.next === 'function') return () => random.next();
  if (random && typeof random.random === 'function') return () => random.random();
  return Math.random;
}

function rngOf(state) {
  return state._rng || Math.random;
}

// ---------------------------------------------------------------------------
// State factory — every field Builder A reads is created here with the
// exact names from the contract. Additive fields are marked [extra].
// ---------------------------------------------------------------------------
export function createInitialState() {
  return {
    // -- contract fields (Builder A reads these by name) --
    screen: SCREEN_TITLE,
    mode: 'survival', // 'survival' | 'chase' | 'boss'
    score: 0,
    lives: LIVES,
    wave: 0,
    coins: 0,
    combo: 0,
    comboTimer: 0,
    player: {
      x: FIELD.width / 2,
      y: FIELD.height - 110,
      vx: 0,
      vy: 0,
      r: 16,
      hp: 3,
      maxHp: 3,
      fireCooldown: 0,
      fireRate: 6,
      damage: 1,
      speed: 380,
      shield: 0,
      multishot: 1,
      magnet: 90,
    },
    enemies: [],
    bullets: [],
    enemyBullets: [],
    coinsArr: [],
    particles: [],
    texts: [],
    bosses: [],
    shake: 0,
    time: 0,
    gameOver: false,
    finalScore: 0,
    waveClear: false,
    bossActive: false,
    chaseTimer: 0,
    sweeperX: -9999,
    kills: 0,
    shotsFired: 0,
    shotsHit: 0,
    // -- extra fields (gameplay systems) --
    shopOpen: false, // [extra] true while the shop pauses the world
    prevScreen: SCREEN_TITLE, // [extra] screen to restore after the shop
    shopError: null, // [extra] last shop failure reason
    shopMessage: null, // [extra] last shop success message
    spawnQueue: [], // [extra] survival spawn queue (type ids)
    spawnTimer: 0, // [extra]
    spawnInterval: 1.15, // [extra]
    waveDef: null, // [extra] current wave def from levels.json
    waveClearPending: 0, // [extra] next wave number, started on shop close
    relicsOwned: [], // [extra] relic ids held this run
    relicDrops: [], // [extra] relic pickup entities on the field
    upgrades: {}, // [extra] upgrade id -> level
    flags: {}, // [extra] relic/upgrade flags (novaBomb, slowBullets, ...)
    drones: 0, // [extra] orbiting drone count (Swarm Protocol)
    droneTimers: [], // [extra] per-drone fire timers
    dronePos: [], // [extra] computed drone positions for the renderer
    invulnTimer: 0, // [extra] post-hit invulnerability clock
    bossIndex: 0, // [extra] current boss in boss rush (0..2)
    bossIntermissionPending: null, // [extra] next boss index after shop
    intermissionTimer: 0, // [extra]
    bossRushVictory: false, // [extra]
    chaseLevel: 1, // [extra] chase difficulty 1..5
    chaseDef: null, // [extra]
    chaseTimeLeft: 0, // [extra]
    chaseComplete: false, // [extra]
    orbRespawnTimer: 0, // [extra]
    trickleTimer: 0, // [extra]
    attractTimer: 0, // [extra] ambient spawn clock in attract mode
    grazes: 0, // [extra] near-miss graze count
    hitStop: 0, // [extra] hit-stop timer (main loop scales dt while > 0)
    banners: [], // [extra] center-screen announcement queue
    stats: createStats(), // [extra] run stats for the game-over screen
    damageNumbers: [], // [extra] floating damage numbers for the renderer
    scoreMul: 1, // [extra] wave mutator score multiplier
    coinDropMul: 1, // [extra] wave mutator coin-drop multiplier
    waveMutator: null, // [extra] active wave mutator (levels.json)
    shopVisitCount: 0, // [extra] how many times the shop has opened
    shopFeatured: null, // [extra] featured upgrade id (25% off this visit)
    feed: [], // [extra] combat event feed for the HUD ticker
    firsts: {}, // [extra] one-time first-achievement timestamps
    runLog: [], // [extra] append-only log of major run events
    afterimages: [], // [extra] invulnerability afterimage ghosts
    dashCooldown: 0, // [extra] dash cooldown clock
    dashTimer: 0, // [extra] active dash duration remaining
    dashDirX: 0, // [extra] dash direction x
    dashDirY: -1, // [extra] dash direction y
    hintsShown: {}, // [extra] tutorial hints already shown this run
    scoreBySource: {}, // [extra] score ledger by source for the breakdown
    waveTime: 0, // [extra] seconds elapsed in the current wave
    _rng: Math.random, // [extra] normalized random function (set by createWorld)
    _wasShopOpen: false, // [extra] shop transition detector for step()
    _shopOpened: false, // [extra] sticky shop-opened flag (see openShop)
    _tookHitThisWave: false, // [extra] director input: hit taken this wave
  };
}

export function createWorld(random) {
  const randFn = normalizeRandom(random);
  const state = createInitialState();
  state._rng = randFn;

  // -- reset(mode): fresh run state; mode selects the starting screen flow --
  function reset(mode) {
    const keepRng = state._rng;
    const fresh = createInitialState();
    fresh._rng = keepRng;
    // Copy every field onto the live state object so Builder A's reference
    // to `state` never goes stale.
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, fresh);
    if (mode) state.mode = mode;
    state.screen = SCREEN_PLAY;
    return state;
  }

  // -- startMode(mode): reset, then hand off to the mode's starter --
  function startMode(mode) {
    reset(mode);
    state.screen = SCREEN_PLAY;
    if (mode === 'chase') startChase(state);
    else if (mode === 'boss') startBossRush(state);
    else startSurvival(state);
    return state;
  }

  return {
    state,
    reset,
    startMode,
    step(dt, input, attract) {
      return stepWorld(state, dt, input, attract);
    },
  };
}

// ---------------------------------------------------------------------------
// stepWorld(state, dt, input, attract) — one simulation step.
// input: Builder A's input object { direction(), firing, aim }.
//   direction() -> { x, y } (normalized stick, may be 0,0)
//   firing      -> boolean, hold to fire
//   aim         -> optional { x, y } target point; defaults to straight up
// attract: when true the world idles (ambient drift, no player death).
// Returns an event bitmask (EVENT_HIT | EVENT_OVER | EVENT_WAVE | EVENT_BOSS).
// ---------------------------------------------------------------------------
export function stepWorld(state, dt, input, attract) {
  dt = Math.min(Math.max(dt || STEP, 0), 0.05);
  let events = 0;
  state.time += dt;

  // Shop just closed? The renderer calls closeShop(); the world notices the
  // transition here and resumes the run (next wave / next boss). The sticky
  // _shopOpened flag (set by openShop) covers a shop that opened and closed
  // between two steps — per-step sampling alone missed that case and the
  // run stalled in a cleared wave forever. Coordinator note (integration).
  if ((state._wasShopOpen || state._shopOpened) && !state.shopOpen) {
    resumeAfterShop(state);
    state._shopOpened = false;
  }
  state._wasShopOpen = !!state.shopOpen;

  if (attract) {
    updateAttract(state, dt);
    updateParticles(state, dt);
    updateTexts(state, dt);
    return 0;
  }

  // Paused, shop open, or already over: only ambient effects tick.
  if (state.screen === SCREEN_PAUSED || state.shopOpen) {
    updateParticles(state, dt);
    updateTexts(state, dt);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 26);
    return 0;
  }
  if (state.gameOver) {
    updateParticles(state, dt);
    updateTexts(state, dt);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 26);
    return 0;
  }
  if (state.screen !== SCREEN_PLAY) {
    // Title / mode-select / help: idle the ambient layer only.
    updateParticles(state, dt);
    updateTexts(state, dt);
    return 0;
  }

  // -- timers --
  if (state.invulnTimer > 0) state.invulnTimer -= dt;
  state.waveTime = (state.waveTime || 0) + dt;
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 0;
  }
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 26);

  // Hit-stop: big moments briefly slow the simulation itself.
  dt = dt * tickHitStop(state, dt);
  // Adrenaline: at 1 hull the world runs 12% slower for the player.
  dt = dt * adrenalineFactor(state);

  // -- player --
  tryDash(state, input);
  updatePlayer(state, dt, input);
  checkTutorialHints(state);

  // -- mode logic (spawning, chase clock, boss intermissions) --
  if (state.mode === 'survival') {
    if (updateSurvival(state, dt) === 'wave-clear') events |= EVENT_WAVE;
  } else if (state.mode === 'chase') {
    const r = updateChase(state, dt);
    if (r === 'time-up' || r === 'sweeper-death') events |= EVENT_OVER;
  } else if (state.mode === 'boss') {
    updateBossRush(state, dt);
  }

  // -- actors --
  updateEnemies(state, dt);
  updateBosses(state, dt);
  updateDrones(state, dt);
  updateBullets(state, dt);
  updateEnemyBullets(state, dt);
  checkGraze(state);
  updateCoins(state, dt);
  updateRelicDrops(state, dt);
  updateParticles(state, dt);
  updateTexts(state, dt);
  updateDamageNumbers(state, dt);
  updateAfterimages(state, dt);

  // -- collisions (may set gameOver, award events) --
  events |= collideBulletsWithEnemies(state);
  events |= collideBulletsWithBosses(state);
  events |= collidePlayer(state);
  events |= collideCoins(state);
  events |= collideRelics(state);

  // -- sweep dead/gone actors --
  sweepEnemies(state);
  sweepBosses(state);
  if (state.bosses.length === 0 && state.bossActive && state.mode !== 'boss') {
    state.bossActive = false;
  }

  // -- streaks, banners, stats --
  checkStreakMilestones(state);
  tickBanners(state, dt);
  syncStats(state);

  if (state.gameOver) {
    state.finalScore = state.score;
    events |= EVENT_OVER;
  }
  return events;
}

// ---------------------------------------------------------------------------
// Attract mode — the title-screen demo: ambient drifters wander down the
// grid, the ship bobs gently, nothing can die. No score, no collisions.
// ---------------------------------------------------------------------------
function updateAttract(state, dt) {
  state.attractTimer -= dt;
  const p = state.player;
  p.x = FIELD.width / 2 + Math.sin(state.time * 0.5) * 130;
  p.y = FIELD.height - 110 + Math.sin(state.time * 0.9) * 8;
  if (state.attractTimer <= 0 && liveEnemyCount(state) < 7) {
    state.attractTimer = 1.4;
    const typeId = rngOf(state)() < 0.7 ? 'drifter' : 'weaver';
    const e = spawnEnemy(state._rng, typeId, 60 + rngOf(state)() * (FIELD.width - 120), -30, {
      elite: false,
    });
    state.enemies.push(e);
  }
  updateEnemies(state, dt);
  updateAttractPilot(state, dt);
  updateBullets(state, dt);
  sweepEnemies(state);
}

// ---------------------------------------------------------------------------
// Player movement + firing. direction() supplies a normalized stick;
// firing is a held boolean; aim (optional) points the guns, default up.
// ---------------------------------------------------------------------------
function readDirection(input) {
  if (!input) return { x: 0, y: 0 };
  if (typeof input.direction === 'function') {
    const d = input.direction() || {};
    return { x: d.x || 0, y: d.y || 0 };
  }
  return { x: input.dx || input.x || 0, y: input.dy || input.y || 0 };
}

function updatePlayer(state, dt, input) {
  const p = state.player;
  if ((state.dashTimer || 0) > 0) {
    // Dashing: the dash drives movement (see updateDash); guns still fire.
    updateDash(state, dt);
  } else {
    if (state.dashCooldown > 0) state.dashCooldown -= dt;
    const dir = readDirection(input);
    const len = Math.hypot(dir.x, dir.y);
    const nx = len > 0.001 ? dir.x / len : 0;
    const ny = len > 0.001 ? dir.y / len : 0;
    // Snappy arcade feel: direct velocity, slight smoothing on release.
    const targetVx = nx * p.speed;
    const targetVy = ny * p.speed;
    const k = Math.min(1, dt * 18);
    p.vx += (targetVx - p.vx) * k;
    p.vy += (targetVy - p.vy) * k;
    p.x = clamp(p.x + p.vx * dt, p.r, FIELD.width - p.r);
    p.y = clamp(p.y + p.vy * dt, p.r, FIELD.height - p.r);
    // Engine trail particles while moving.
    if (len > 0.2 && rngOf(state)() < 0.55) {
      state.particles.push({
        x: p.x + (rngOf(state)() - 0.5) * 10,
        y: p.y + p.r * 0.9,
        vx: (rngOf(state)() - 0.5) * 30,
        vy: 120 + rngOf(state)() * 60,
        r: 2 + rngOf(state)() * 2,
        color: '#4de8ff',
        t: 0,
        life: 0.35,
      });
    }
  }
  // Firing.
  p.fireCooldown -= dt;
  const firing = !!(input && input.firing);
  if (firing && p.fireCooldown <= 0) {
    fireGuns(state, input);
  }
}

function aimAngle(state, input) {
  if (input && input.aim && typeof input.aim.x === 'number' && typeof input.aim.y === 'number') {
    return Math.atan2(input.aim.y - state.player.y, input.aim.x - state.player.x);
  }
  if (input && typeof input.aimX === 'number' && typeof input.aimY === 'number') {
    return Math.atan2(input.aimY - state.player.y, input.aimX - state.player.x);
  }
  return -Math.PI / 2; // straight up
}

function fireGuns(state, input) {
  const p = state.player;
  const rate = Math.max(1, p.fireRate || 6);
  p.fireCooldown = 1 / rate;
  const angle = aimAngle(state, input);
  const n = Math.max(1, p.multishot || 1);
  const spread = 0.11; // radians between adjacent barrels
  const speed = 760;
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * spread;
    const a = angle + off;
    state.bullets.push({
      x: p.x + Math.cos(a) * (p.r + 6),
      y: p.y + Math.sin(a) * (p.r + 6),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      r: 4,
      damage: p.damage || 1,
      pierceLeft: (state.flags && state.flags.pierce) || 0,
      hitIds: [],
      color: '#7dff9e',
      t: 0,
    });
    state.shotsFired += 1;
  }
  // Muzzle flash.
  state.particles.push({
    x: p.x + Math.cos(angle) * (p.r + 8),
    y: p.y + Math.sin(angle) * (p.r + 8),
    vx: 0, vy: 0, r: 6, color: '#b8ffce', t: 0, life: 0.08,
  });
}

// ---------------------------------------------------------------------------
// Drones (Swarm Protocol relic): orbit the player and auto-fire at the
// nearest enemy. Positions are stored in state.dronePos for the renderer.
// ---------------------------------------------------------------------------
function updateDrones(state, dt) {
  const count = state.drones || 0;
  state.dronePos = [];
  if (count <= 0) return;
  const p = state.player;
  while (state.droneTimers.length < count) state.droneTimers.push(0);
  for (let i = 0; i < count; i++) {
    const a = state.time * 1.9 + (i / count) * TAU;
    const dx = p.x + Math.cos(a) * 48;
    const dy = p.y + Math.sin(a) * 48;
    state.dronePos.push({ x: dx, y: dy, angle: a });
    state.droneTimers[i] -= dt;
    if (state.droneTimers[i] > 0) continue;
    // Find the nearest live enemy or boss within range.
    let best = null;
    let bestD = 520 * 520;
    for (const e of state.enemies) {
      if (!e || e.gone) continue;
      const d = dist2(dx, dy, e.x, e.y);
      if (d < bestD) { bestD = d; best = e; }
    }
    for (const b of state.bosses) {
      if (!b || b.gone) continue;
      const d = dist2(dx, dy, b.x, b.y);
      if (d < bestD) { bestD = d; best = b; }
    }
    if (!best) continue;
    state.droneTimers[i] = 0.55;
    const ang = Math.atan2(best.y - dy, best.x - dx);
    state.bullets.push({
      x: dx, y: dy,
      vx: Math.cos(ang) * 640,
      vy: Math.sin(ang) * 640,
      r: 3,
      damage: Math.max(1, Math.round((p.damage || 1) * 0.6)),
      pierceLeft: 0,
      hitIds: [],
      color: '#c1ff3d',
      t: 0,
      drone: true,
    });
  }
}

// ---------------------------------------------------------------------------
// Projectile / pickup / ambient updates.
// ---------------------------------------------------------------------------
function updateBullets(state, dt) {
  const list = state.bullets;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    b.t += dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < -20 || b.x > FIELD.width + 20 || b.y < -20 || b.y > FIELD.height + 20 || b.t > 3) {
      list.splice(i, 1);
    }
  }
}

function updateEnemyBullets(state, dt) {
  // Time Dilation relic slows all enemy bullets in flight.
  const slow = (state.flags && state.flags.slowBullets) || 1;
  const list = state.enemyBullets;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    b.t += dt;
    b.x += b.vx * slow * dt;
    b.y += b.vy * slow * dt;
    if (b.x < -30 || b.x > FIELD.width + 30 || b.y < -30 || b.y > FIELD.height + 30 || b.t > 9) {
      list.splice(i, 1);
    }
  }
}

function updateCoins(state, dt) {
  const p = state.player;
  const list = state.coinsArr;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    c.t = (c.t || 0) + dt;
    if (c.kind === 'orb') {
      // Orbs hover and bob; the magnet still tugs them in.
      c.y += Math.sin(c.t * 2.2 + (c.bobPhase || 0)) * 6 * dt;
      const d = Math.sqrt(dist2(c.x, c.y, p.x, p.y));
      if (d < (p.magnet || 90) * 1.4) {
        const pull = 420 * (1 - d / ((p.magnet || 90) * 1.4 + 1));
        c.x += ((p.x - c.x) / Math.max(1, d)) * pull * dt;
        c.y += ((p.y - c.y) / Math.max(1, d)) * pull * dt;
      }
      continue;
    }
    // Normal coins drift down, accelerating toward the player in magnet range.
    const d = Math.sqrt(dist2(c.x, c.y, p.x, p.y));
    const magnetR = p.magnet || 90;
    if (d < magnetR) {
      const pull = 560 * (1 - d / (magnetR + 1)) + 120;
      c.x += ((p.x - c.x) / Math.max(1, d)) * pull * dt;
      c.y += ((p.y - c.y) / Math.max(1, d)) * pull * dt;
    } else {
      c.y += (c.vy || 60) * dt;
      c.x += (c.vx || 0) * dt;
      c.vx = (c.vx || 0) * (1 - dt * 0.8);
    }
    if (c.y > FIELD.height + 30) list.splice(i, 1);
  }
}

function updateParticles(state, dt) {
  const list = state.particles;
  for (let i = list.length - 1; i >= 0; i--) {
    const pt = list[i];
    pt.t += dt;
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= (1 - dt * 1.6);
    pt.vy *= (1 - dt * 1.6);
    if (pt.life <= 0) list.splice(i, 1);
  }
}

function updateTexts(state, dt) {
  const list = state.texts;
  for (let i = list.length - 1; i >= 0; i--) {
    const t = list[i];
    t.t += dt;
    t.life -= dt;
    t.y += t.vy * dt;
    if (t.life <= 0) list.splice(i, 1);
  }
}

// ---------------------------------------------------------------------------
// Scoring / fx helpers shared by the collision handlers.
// ---------------------------------------------------------------------------
export function addScore(state, base, source) {
  const comboMul = 1 + (state.combo || 0) * 0.1;
  const flagMul = (state.flags && state.flags.scoreMul) || 1;
  const waveMul = state.scoreMul || 1;
  const gained = Math.round(base * comboMul * flagMul * waveMul);
  state.score += gained;
  // Score-by-source ledger for the results breakdown.
  state.scoreBySource = state.scoreBySource || {};
  const key = source || 'other';
  state.scoreBySource[key] = (state.scoreBySource[key] || 0) + gained;
  return gained;
}

/** Score breakdown by source for the results screen. */
export function scoreBreakdown(state) {
  const src = state.scoreBySource || {};
  const entries = Object.entries(src).map(([source, points]) => ({ source, points }));
  entries.sort((a, b) => b.points - a.points);
  return {
    total: state.score,
    entries,
    topSource: entries.length > 0 ? entries[0].source : null,
  };
}

export function addText(state, x, y, text, color, life) {
  state.texts.push({ x, y, vy: -46, text, color: color || '#ffffff', t: 0, life: life || 1.1 });
}

export function explode(state, x, y, color, n, speed) {
  const count = n || 22;
  const sp = speed || 260;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + rngOf(state)() * 0.5;
    const v = sp * (0.4 + rngOf(state)() * 0.8);
    state.particles.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      r: 2 + rngOf(state)() * 3.5,
      color: color || '#ffffff',
      t: 0,
      life: 0.5 + rngOf(state)() * 0.5,
    });
  }
}

export function dropCoins(state, x, y, count) {
  const coinMul = (state.player.coinMul || 1) * ((state.flags && state.flags.coinMul) || 1);
  for (let i = 0; i < count; i++) {
    const a = rngOf(state)() * TAU;
    state.coinsArr.push({
      x: clamp(x + Math.cos(a) * 12, 16, FIELD.width - 16),
      y: clamp(y + Math.sin(a) * 12, 16, FIELD.height - 16),
      vx: Math.cos(a) * 70,
      vy: 40 + rngOf(state)() * 50,
      r: 9,
      value: Math.round(1 * coinMul),
      kind: 'coin',
      color: '#ffd23e',
      t: 0,
    });
  }
}

/** Run every owned relic's onKill hook (vampiric hull, ghost phase, ...). */
function runRelicOnKill(state, enemy) {
  for (const rid of state.relicsOwned || []) {
    const r = getRelicDef(rid);
    if (r && r.onKill) r.onKill(state, enemy);
  }
}

// ---------------------------------------------------------------------------
// Collisions.
// ---------------------------------------------------------------------------
function collideBulletsWithEnemies(state) {
  let events = 0;
  const bullets = state.bullets;
  for (let bi = bullets.length - 1; bi >= 0; bi--) {
    const b = bullets[bi];
    let consumed = false;
    for (const e of state.enemies) {
      if (!e || e.gone) continue;
      if (b.hitIds && b.hitIds.includes(e)) continue;
      const rr = b.r + e.r;
      if (dist2(b.x, b.y, e.x, e.y) > rr * rr) continue;
      // Hit!
      b.hitIds = b.hitIds || [];
      b.hitIds.push(e);
      state.shotsHit += 1;
      e.hp -= b.damage;
      e.flash = 0.12;
      if (state.stats) state.stats.damageDealt += b.damage;
      spawnDamageNumber(state, b.x, b.y - e.r - 4, b.damage);
      explode(state, b.x, b.y, '#b8ffce', 3, 120);
      if (e.hp <= 0) {
        killEnemy(state, e);
      }
      if ((b.pierceLeft || 0) > 0) {
        b.pierceLeft -= 1;
      } else {
        consumed = true;
      }
      break; // one enemy per bullet per step
    }
    if (consumed) bullets.splice(bi, 1);
  }
  return events;
}

function collideBulletsWithBosses(state) {
  let events = 0;
  const bullets = state.bullets;
  for (let bi = bullets.length - 1; bi >= 0; bi--) {
    const b = bullets[bi];
    let consumed = false;
    for (const boss of state.bosses) {
      if (!boss || boss.gone || boss.entering) continue;
      if (b.hitIds && b.hitIds.includes(boss)) continue;
      const rr = b.r + boss.r;
      if (dist2(b.x, b.y, boss.x, boss.y) > rr * rr) continue;
      b.hitIds = b.hitIds || [];
      b.hitIds.push(boss);
      state.shotsHit += 1;
      boss.hp -= b.damage;
      boss.flash = 0.1;
      if (state.stats) state.stats.damageDealt += b.damage;
      spawnDamageNumber(state, b.x, b.y - boss.r - 4, b.damage);
      explode(state, b.x, b.y, boss.color, 3, 120);
      if (boss.hp <= 0) {
        killBoss(state, boss);
        events |= EVENT_BOSS;
      }
      if ((b.pierceLeft || 0) > 0) {
        b.pierceLeft -= 1;
      } else {
        consumed = true;
      }
      break;
    }
    if (consumed) bullets.splice(bi, 1);
  }
  return events;
}

/** Player vs enemies, enemy bullets, and (in boss mode) the boss body. */
function collidePlayer(state) {
  let events = 0;
  const p = state.player;
  if (state.invulnTimer > 0) return 0;
  // Enemy bodies.
  for (const e of state.enemies) {
    if (!e || e.gone) continue;
    const rr = p.r + e.r - 2;
    if (dist2(p.x, p.y, e.x, e.y) > rr * rr) continue;
    // Ram: the enemy takes 2 damage too (kamikaze trade). Contact damage
    // comes from the enemy table (dashers hurt more mid-lunge).
    e.hp -= 2;
    e.flash = 0.12;
    if (e.hp <= 0) killEnemy(state, e);
    if (damagePlayer(state, contactDamage(e))) events |= EVENT_HIT;
    break;
  }
  if (state.invulnTimer > 0) return events;
  // Enemy bullets.
  for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
    const b = state.enemyBullets[i];
    const rr = p.r + b.r - 2;
    if (dist2(p.x, p.y, b.x, b.y) > rr * rr) continue;
    state.enemyBullets.splice(i, 1);
    if (damagePlayer(state, b.damage || 1)) events |= EVENT_HIT;
    break;
  }
  if (state.invulnTimer > 0) return events;
  // Boss bodies.
  for (const boss of state.bosses) {
    if (!boss || boss.gone || boss.entering) continue;
    const rr = p.r + boss.r - 4;
    if (dist2(p.x, p.y, boss.x, boss.y) > rr * rr) continue;
    if (damagePlayer(state, 1)) events |= EVENT_HIT;
    break;
  }
  return events;
}

function collideCoins(state) {
  const p = state.player;
  let events = 0;
  const list = state.coinsArr;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    const rr = p.r + c.r + 6;
    if (dist2(p.x, p.y, c.x, c.y) > rr * rr) continue;
    list.splice(i, 1);
    if (c.kind === 'orb') {
      addScore(state, c.value || 250, 'orb');
      if (state.stats) state.stats.orbsCollected += 1;
      addText(state, c.x, c.y - 10, `+${c.value || 250}`, c.color || '#ffd23e', 1.0);
      explode(state, c.x, c.y, c.color || '#ffd23e', 10, 180);
    } else {
      const coinMul = (p.coinMul || 1) * ((state.flags && state.flags.coinMul) || 1);
      const value = Math.round((c.value || 1) * coinMul);
      state.coins += value;
      addScore(state, 10, 'coin');
      explode(state, c.x, c.y, '#ffd23e', 5, 120);
    }
  }
  return events;
}

function collideRelics(state) {
  const p = state.player;
  const drops = state.relicDrops || [];
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    const rr = p.r + d.r + 8;
    if (dist2(p.x, p.y, d.x, d.y) > rr * rr) continue;
    drops.splice(i, 1);
    const ownedBefore = (state.relicsOwned || []).length;
    collectRelic(state, d);
    if ((state.relicsOwned || []).length > ownedBefore) {
      noteFirst(state, 'relic');
      pushFeed(state, `RELIC FOUND: ${d.name || d.relicId}`, 'relic');
      logRunEvent(state, 'relic', d.relicId);
    }
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Deaths: enemy kills, boss kills, player damage, game over.
// ---------------------------------------------------------------------------
function killEnemy(state, e) {
  if (e.gone) return;
  e.gone = true;
  state.kills += 1;
  state.combo += 1;
  state.comboTimer = 3.0;
  addScore(state, e.score || 50, 'kill');
  addText(state, e.x, e.y, `+${Math.round((e.score || 50) * (1 + state.combo * 0.1))}`, '#ffffff', 0.9);
  explode(state, e.x, e.y, e.elite ? '#ffd23e' : '#ff5d8f', e.elite ? 34 : 22, 280);
  // Coin drops: 35% chance of 1-2 coins (Gold Rush mutator doubles it).
  if (rngOf(state)() < 0.35) {
    const baseCount = 1 + (rngOf(state)() < 0.4 ? 1 : 0);
    dropCoins(state, e.x, e.y, Math.round(baseCount * (state.coinDropMul || 1)));
  }
  // Splitter bursts into two minis.
  if (e.type === 'splitter') {
    const minis = splitEnemy(state, e);
    for (const m of minis) state.enemies.push(m);
    addText(state, e.x, e.y + 16, 'SPLIT!', '#b98cff', 0.9);
  }
  // Elite relic drop: 25%.
  if (e.elite && rngOf(state)() < 0.25) {
    const pickup = dropRelic(state, e.x, e.y, false);
    if (pickup) addText(state, e.x, e.y - 18, 'RELIC DROP!', '#ffd23e', 1.4);
  }
  if (e.elite) {
    noteFirst(state, 'eliteKill');
    pushFeed(state, `ELITE ${e.type.toUpperCase()} DOWN`, 'elite');
    logRunEvent(state, 'elite-kill', e.type);
  }
  // Relic on-kill hooks (vampiric hull, ghost phase, void siphon).
  runRelicOnKill(state, e);
}

function killBoss(state, boss) {
  if (boss.gone) return;
  boss.gone = true;
  state.bossActive = state.bosses.some((b) => b && !b.gone);
  explode(state, boss.x, boss.y, boss.color, 70, 420);
  explode(state, boss.x, boss.y, '#ffffff', 30, 300);
  state.shake = 18;
  applyHitStop(state, 0.35);
  if (state.stats) state.stats.bossesKilled += 1;
  // Bosses always drop a relic (100%).
  dropRelic(state, boss.x, boss.y + 40, true);
  // Coin shower.
  dropCoins(state, boss.x, boss.y, 8);
  noteFirst(state, 'bossKill');
  pushFeed(state, `${boss.name} DOWN`, 'boss');
  logRunEvent(state, 'boss-kill', boss.id);
  // Mode-level consequences (intermission / victory / score).
  if (state.mode === 'boss') {
    onBossKilled(state, boss);
  } else {
    addScore(state, boss.score || 2500, 'boss');
    addText(state, boss.x, boss.y - boss.r - 10, `${boss.name} DOWN`, boss.color, 2.0);
  }
}

/**
 * damagePlayer(state, amount) -> bool (true if a hit actually landed).
 * Shield absorbs one hit; otherwise hull loses `amount`. Losing the last
 * hull point costs a life; losing the last life checks Phoenix Feather,
 * then ends the run. Nova Bomb fires when hull drops to <=25%.
 */
export function damagePlayer(state, amount) {
  const p = state.player;
  if (state.invulnTimer > 0 || state.gameOver) return false;
  if (p.shield > 0) {
    p.shield -= 1;
    state.invulnTimer = 1.0;
    state.shake = Math.max(state.shake, 8);
    explode(state, p.x, p.y, '#7aa8ff', 12, 200);
    addText(state, p.x, p.y - 26, 'SHIELD DOWN', '#7aa8ff', 1.0);
    return true;
  }
  p.hp -= amount || 1;
  state.invulnTimer = 1.5;
  state.shake = 14;
  state.combo = 0;
  state.comboTimer = 0;
  state._tookHitThisWave = true;
  if (state.stats) state.stats.damageTaken += amount || 1;
  explode(state, p.x, p.y, '#ff5d8f', 16, 240);
  // Nova Bomb: hull at/below 25% with an armed bomb clears the screen.
  if (p.hp > 0 && p.hp <= Math.ceil(p.maxHp * 0.25) && state.flags.novaBomb && state.flags.novaArmed) {
    state.flags.novaArmed = false;
    triggerNovaBomb(state);
  }
  if (p.hp <= 0) {
    state.lives -= 1;
    state.enemyBullets.length = 0; // mercy clear on life loss
    if (state.lives <= 0) {
      // Phoenix Feather: once per run, survive with 1 life, half hull.
      if (state.flags.phoenix && !state.flags.phoenixUsed) {
        state.flags.phoenixUsed = true;
        state.lives = 1;
        p.hp = Math.max(1, Math.ceil(p.maxHp / 2));
        state.invulnTimer = 3.0;
        state.shake = 16;
        explode(state, p.x, p.y, '#ffd23e', 40, 320);
        addText(state, FIELD.width / 2, 320, 'PHOENIX REBIRTH', '#ffd23e', 2.2);
        return true;
      }
      p.hp = 0;
      state.gameOver = true;
      state.finalScore = state.score;
      explode(state, p.x, p.y, '#ff5d8f', 60, 420);
      return true;
    }
    // New life, full hull, brief safety. Mercy ring clears the neighborhood.
    p.hp = p.maxHp;
    state.invulnTimer = 2.0;
    clearMercyRing(state);
    addText(state, FIELD.width / 2, 320, `HULL LOST — ${state.lives} ${state.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`, '#ff5d8f', 1.8);
  }
  return true;
}

function triggerNovaBomb(state) {
  addText(state, FIELD.width / 2, 300, 'NOVA BOMB!', '#ffd23e', 1.8);
  explode(state, state.player.x, state.player.y, '#ffd23e', 60, 520);
  state.shake = 20;
  // Wipe enemies (no drops, no combo — it is an escape, not a harvest)
  // and clear every enemy bullet on the field.
  for (const e of state.enemies) {
    if (!e || e.gone) continue;
    e.gone = true;
    explode(state, e.x, e.y, '#ffd23e', 8, 200);
  }
  state.enemyBullets.length = 0;
  for (const b of state.bosses) {
    if (!b || b.gone) continue;
    b.hp -= 30; // the nova bites bosses too
    b.flash = 0.2;
  }
}

// ============================================================================
// EXTENDED SYSTEMS — graze, streaks, run stats, hit-stop, director, summary.
// These live below the core loop so the step() flow above stays readable.
// ============================================================================

/**
 * Graze: an enemy bullet that passes within grazeRadius of the player
 * without hitting grants +5 score and nudges the combo timer. Each bullet
 * can graze only once (b.grazed). Called from updateEnemyBullets' orbit:
 * world.js runs it inside stepWorld via checkGraze() after movement.
 */
export const GRAZE_RADIUS = 30;
export const GRAZE_SCORE = 5;

export function checkGraze(state) {
  const p = state.player;
  if (state.gameOver || state.invulnTimer > 0) return 0;
  let grazed = 0;
  for (const b of state.enemyBullets) {
    if (b.grazed) continue;
    const rr = GRAZE_RADIUS + b.r;
    const d2 = dist2(p.x, p.y, b.x, b.y);
    const hitR = p.r + b.r - 2;
    if (d2 < rr * rr && d2 > hitR * hitR) {
      b.grazed = true;
      grazed++;
      state.grazes = (state.grazes || 0) + 1;
      if (state.grazes === 1) noteFirst(state, 'graze');
      addScore(state, GRAZE_SCORE, 'graze');
      // A graze refreshes a little combo time — daring play is rewarded.
      state.comboTimer = Math.max(state.comboTimer, 1.2);
      if (state.grazes % 10 === 0) {
        addText(state, p.x, p.y - 30, `GRAZE x${state.grazes}`, '#4de8ff', 1.0);
      }
      state.particles.push({
        x: b.x, y: b.y, vx: 0, vy: 0, r: 3,
        color: '#4de8ff', t: 0, life: 0.25,
      });
    }
  }
  return grazed;
}

/**
 * Kill-streak announcements. Every 10 kills the streak banner fires;
 * combo milestones (x10/x20/x30) fire their own callouts. Best combo is
 * tracked in state.stats.bestCombo.
 */
export const STREAK_MILESTONES = [10, 25, 50, 75, 100, 150, 200, 300, 500];
export const COMBO_MILESTONES = [5, 10, 15, 20, 30, 40, 50];

export function checkStreakMilestones(state) {
  const announced = state._streakAnnounced || (state._streakAnnounced = new Set());
  for (const m of STREAK_MILESTONES) {
    if (state.kills >= m && !announced.has(`k${m}`)) {
      announced.add(`k${m}`);
      addText(state, FIELD.width / 2, 200, `${m} KILLS — THE VAULT NOTICES`, '#ffd23e', 2.0);
      state.coins += Math.floor(m / 10);
      state.shake = Math.max(state.shake, 6);
      if (m === 50) noteFirst(state, 'streak50');
      pushFeed(state, `${m} KILLS`, 'streak');
      return `kills-${m}`;
    }
  }
  const comboAnnounced = state._comboAnnounced || (state._comboAnnounced = new Set());
  for (const m of COMBO_MILESTONES) {
    if (state.combo >= m && !comboAnnounced.has(`c${m}`)) {
      comboAnnounced.add(`c${m}`);
      addText(state, FIELD.width / 2, 230, `COMBO x${m}`, '#ff9d2e', 1.6);
      addScore(state, m * 10, 'combo');
      if (m === 20) noteFirst(state, 'combo20');
      return `combo-${m}`;
    }
  }
  return null;
}

/**
 * Run stats. Kept in state.stats so Builder A's game-over screen can show
 * accuracy, best combo, grazes, damage dealt/taken and time per mode.
 * Call recordShotFired/recordShotHit from the firing/collision code paths
 * (world.js already bumps shotsFired/shotsHit; these derive from them).
 */
export function createStats() {
  return {
    shotsFired: 0,
    shotsHit: 0,
    damageDealt: 0,
    damageTaken: 0,
    bestCombo: 0,
    grazes: 0,
    kills: 0,
    coinsEarned: 0,
    relicsFound: 0,
    wavesCleared: 0,
    bossesKilled: 0,
    orbsCollected: 0,
    timePlayed: 0,
    deaths: 0,
  };
}

export function syncStats(state) {
  state.stats = state.stats || createStats();
  const st = state.stats;
  st.shotsFired = state.shotsFired;
  st.shotsHit = state.shotsHit;
  st.bestCombo = Math.max(st.bestCombo, state.combo);
  st.grazes = state.grazes || 0;
  st.kills = state.kills;
  st.coinsEarned = Math.max(st.coinsEarned, state.coins);
  st.relicsFound = (state.relicsOwned || []).length;
  st.timePlayed = state.time;
  return st;
}

export function accuracy(state) {
  if (!state.shotsFired) return 0;
  return Math.round((state.shotsHit / state.shotsFired) * 1000) / 10;
}

/**
 * Hit-stop: a brief timescale dip (a few frames of near-freeze) after big
 * moments — boss kills, wave clears, life loss. The renderer/main loop
 * reads state.hitStop and scales dt by 0.25 while it is > 0.
 */
export function applyHitStop(state, seconds) {
  state.hitStop = Math.max(state.hitStop || 0, seconds);
}

export function tickHitStop(state, dt) {
  if (!state.hitStop) return 1;
  state.hitStop = Math.max(0, state.hitStop - dt);
  return state.hitStop > 0 ? 0.25 : 1;
}

/**
 * Low-hull danger flag for the renderer (vignette pulse, heartbeat).
 * True when hull is at 1, or when lives are at 1 and hull is at/below half.
 */
export function isDanger(state) {
  const p = state.player;
  if (p.hp <= 1) return true;
  if (state.lives <= 1 && p.hp <= Math.ceil(p.maxHp / 2)) return true;
  return false;
}

/**
 * runSummary(state) — the end-of-run report for the game-over screen:
 * score, mode, wave reached, accuracy, best combo, grazes, kills, coins,
 * relics, bosses, orbs, time, and a rank letter. Rank thresholds are
 * tuned so a decent survival run lands B, a great one lands S.
 */
export function runSummary(state) {
  syncStats(state);
  const st = state.stats;
  const acc = accuracy(state);
  let rank = 'D';
  let points = 0;
  points += Math.min(40, Math.floor(state.score / 250));
  points += Math.min(20, Math.floor(state.kills / 5));
  points += Math.min(15, Math.floor(st.bestCombo / 2));
  points += Math.min(10, Math.floor(acc / 10));
  points += Math.min(10, (state.relicsOwned || []).length * 2);
  points += Math.min(5, st.bossesKilled * 5);
  if (points >= 95) rank = 'S';
  else if (points >= 80) rank = 'A';
  else if (points >= 65) rank = 'B';
  else if (points >= 45) rank = 'C';
  return {
    score: state.score,
    finalScore: state.finalScore || state.score,
    mode: state.mode,
    wave: state.wave,
    livesLeft: state.lives,
    kills: state.kills,
    accuracy: acc,
    bestCombo: st.bestCombo,
    grazes: st.grazes,
    coins: state.coins,
    relics: (state.relicsOwned || []).slice(),
    relicCount: (state.relicsOwned || []).length,
    bossesKilled: st.bossesKilled,
    orbsCollected: st.orbsCollected,
    wavesCleared: st.wavesCleared,
    timePlayed: Math.round(state.time * 10) / 10,
    victory: !!state.bossRushVictory || !!state.chaseComplete,
    rank,
    rankPoints: points,
  };
}

/**
 * Difficulty director (survival): watches the player's recent performance
 * and nudges the spawn interval. Dying a lot slows the spawns slightly;
 * clearing waves without taking a hit speeds them up. The nudge is small
 * (±18%) so the wave table stays the authority.
 */
export function directorInterval(state, baseInterval) {
  const d = state._director || (state._director = { hitsTaken: 0, cleanWaves: 0, factor: 1 });
  // Recency: factor decays back toward 1 over time.
  d.factor += (1 - d.factor) * 0.02;
  return Math.max(0.22, baseInterval * d.factor);
}

export function directorNoteHit(state) {
  const d = state._director || (state._director = { hitsTaken: 0, cleanWaves: 0, factor: 1 });
  d.hitsTaken += 1;
  d.factor = Math.min(1.18, d.factor + 0.06);
}

export function directorNoteCleanWave(state) {
  const d = state._director || (state._director = { hitsTaken: 0, cleanWaves: 0, factor: 1 });
  d.cleanWaves += 1;
  d.factor = Math.max(0.82, d.factor - 0.04);
}

/**
 * Wave banner queue: big center-screen announcements that the renderer
 * draws in order (wave number, boss intros, streaks). state.banners is a
 * plain array of { text, color, life } the renderer drains.
 */
export function pushBanner(state, text, color, life) {
  state.banners = state.banners || [];
  state.banners.push({ text, color: color || '#ffffff', t: 0, life: life || 1.8 });
  if (state.banners.length > 4) state.banners.shift();
}

export function tickBanners(state, dt) {
  const list = state.banners || [];
  for (let i = list.length - 1; i >= 0; i--) {
    list[i].t += dt;
    list[i].life -= dt;
    if (list[i].life <= 0) list.splice(i, 1);
  }
}

/** Milestone callouts keyed by wave number (survival flavor). */
export const WAVE_CALLOUTS = {
  5: 'THE VAULT WARMS UP',
  10: 'DOUBLE DIGITS — ARMOR INBOUND',
  15: 'HALFWAY TO THE DEEP END',
  20: 'THE GRID IS HUNGRY NOW',
  25: 'QUARTER CENTURY OF WAVES',
  30: 'FINAL WAVE — EVERYTHING AT ONCE',
};

export function waveCallout(wave) {
  return WAVE_CALLOUTS[wave] || null;
}

// ---------------------------------------------------------------------------
// DAMAGE NUMBERS — floating "-1" style hit feedback. The renderer draws
// state.damageNumbers as small rising text; the world owns their lifetime.
// Kept short-lived and capped so a maxed fire rate cannot flood the array.
// ---------------------------------------------------------------------------
export const DAMAGE_NUMBER_LIFE = 0.7;
export const DAMAGE_NUMBER_CAP = 60;

export function spawnDamageNumber(state, x, y, damage) {
  const list = state.damageNumbers || (state.damageNumbers = []);
  if (list.length >= DAMAGE_NUMBER_CAP) list.shift();
  list.push({
    x: x + (rngOf(state)() - 0.5) * 14,
    y,
    vy: -70,
    text: `-${Math.round(damage * 10) / 10}`,
    color: '#ffffff',
    t: 0,
    life: DAMAGE_NUMBER_LIFE,
    crit: damage >= 3,
  });
}

export function updateDamageNumbers(state, dt) {
  const list = state.damageNumbers || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    d.t += dt;
    d.life -= dt;
    d.y += d.vy * dt;
    if (d.life <= 0) list.splice(i, 1);
  }
}

/**
 * Pause helpers for Builder A's main loop: pause() freezes the world by
 * switching the screen (step() already early-returns on SCREEN_PAUSED);
 * resume() restores play. The world itself never touches input here.
 */
export function pauseGame(state) {
  if (state.screen !== SCREEN_PLAY) return false;
  state.prevScreen = SCREEN_PLAY;
  state.screen = SCREEN_PAUSED;
  return true;
}

export function resumeGame(state) {
  if (state.screen !== SCREEN_PAUSED) return false;
  state.screen = SCREEN_PLAY;
  return true;
}

export function isPaused(state) {
  return state.screen === SCREEN_PAUSED;
}

// ============================================================================
// ATTRACT AUTOPILOT + COMBAT EVENT FEED
// The title screen runs a real demo: the ship auto-pilots (moves toward
// open space, fires at the nearest enemy) so the attract loop shows the
// game instead of a screensaver. The feed logs notable events for the HUD.
// ============================================================================

/**
 * updateAttractPilot(state, dt) — drives the demo ship: drift toward the
 * nearest enemy's column, keep out of the bottom corners, and fire.
 * Bullets in attract mode are visual only (they cannot kill: the pilot's
 * fire rate is low and enemies are ambient). Called from updateAttract.
 */
export function updateAttractPilot(state, dt) {
  const p = state.player;
  // Find the nearest live enemy.
  let best = null;
  let bestD = Infinity;
  for (const e of state.enemies) {
    if (!e || e.gone) continue;
    const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y) * 0.4;
    if (d < bestD) { bestD = d; best = e; }
  }
  if (best) {
    // Drift under the target, easing toward its column.
    const wantX = best.x;
    p.x += (wantX - p.x) * Math.min(1, dt * 1.6);
    p.y += ((FIELD.height - 130) - p.y) * Math.min(1, dt * 1.2);
    p.fireCooldown -= dt;
    if (p.fireCooldown <= 0) {
      p.fireCooldown = 1 / 5;
      state.bullets.push({
        x: p.x, y: p.y - p.r - 6,
        vx: 0, vy: -760, r: 4,
        damage: 1, pierceLeft: 0, hitIds: [], color: '#7dff9e', t: 0,
      });
    }
    // Attract bullets DO damage ambient enemies (it is a demo, after all),
    // but kills here award no score and drop no coins.
    for (let bi = state.bullets.length - 1; bi >= 0; bi--) {
      const b = state.bullets[bi];
      for (const e of state.enemies) {
        if (!e || e.gone) continue;
        const rr = b.r + e.r;
        if (dist2(b.x, b.y, e.x, e.y) > rr * rr) continue;
        e.hp -= b.damage;
        e.flash = 0.12;
        if (e.hp <= 0) {
          e.gone = true;
          explode(state, e.x, e.y, '#ff5d8f', 18, 240);
        }
        state.bullets.splice(bi, 1);
        break;
      }
    }
  } else {
    // No targets: gentle patrol across the grid.
    p.x = FIELD.width / 2 + Math.sin(state.time * 0.4) * 260;
    p.y = FIELD.height - 110 + Math.sin(state.time * 0.9) * 8;
  }
}

/**
 * Combat event feed: a rolling log of notable moments for the HUD ticker
 * (elite killed, relic found, wave cleared, boss down, set completed).
 * state.feed holds at most FEED_CAP entries: { t, text, kind }.
 */
export const FEED_CAP = 8;

export function pushFeed(state, text, kind) {
  state.feed = state.feed || [];
  state.feed.push({ t: state.time, text, kind: kind || 'info' });
  if (state.feed.length > FEED_CAP) state.feed.shift();
}

export function feedEntries(state) {
  return (state.feed || []).slice();
}

/**
 * Firsts tracker: one-time callouts for a run's first elite kill, first
 * relic, first graze, first boss kill, first 100-kill streak. Fires the
 * callout text once and records the first in state.firsts.
 */
export const FIRSTS = {
  eliteKill: { text: 'FIRST ELITE DOWN — THE VAULT NOTICES YOU', color: '#ffd23e' },
  relic: { text: 'FIRST RELIC — THE VAULT GIVES BACK', color: '#ffd23e' },
  graze: { text: 'FIRST GRAZE — DANGER PAYS', color: '#4de8ff' },
  bossKill: { text: 'FIRST WARDEN DOWN', color: '#ffd23e' },
  streak50: { text: '50 KILLS — THE GRID IS YOURS', color: '#ff9d2e' },
  combo20: { text: 'COMBO x20 — UNTOUCHABLE', color: '#ff9d2e' },
  orb10: { text: '10 ORBS — THE WALL IS JEALOUS', color: '#ffd23e' },
};

export function noteFirst(state, key) {
  state.firsts = state.firsts || {};
  if (state.firsts[key]) return false;
  state.firsts[key] = state.time;
  const def = FIRSTS[key];
  if (def) {
    addText(state, FIELD.width / 2, 180, def.text, def.color, 2.0);
    pushFeed(state, def.text, 'first');
  }
  return true;
}

/** Run history: append-only log of major run events with timestamps. */
export function logRunEvent(state, event, detail) {
  state.runLog = state.runLog || [];
  state.runLog.push({ t: Math.round(state.time * 10) / 10, event, detail: detail || '' });
  if (state.runLog.length > 200) state.runLog.shift();
}

// ============================================================================
// ADRENALINE, MERCY RING, AFTERIMAGES, KEYMAP — feel systems + input map.
// ============================================================================

/**
 * Adrenaline: at 1 hull the world runs 12% slower for the player — the
 * classic last-stand focus. Applied in stepWorld's dt scaling alongside
 * hit-stop. Returns the timescale factor (1 when not active).
 */
export function adrenalineFactor(state) {
  const p = state.player;
  if (!p || state.gameOver) return 1;
  if (p.hp <= 1 && state.lives <= 2) return 0.88;
  return 1;
}

/**
 * Mercy ring: when the player loses a life, enemies within 220px are
 * cleared with explosions so the respawn is not an instant re-death.
 * Called from damagePlayer's life-loss branch via clearMercyRing().
 */
export function clearMercyRing(state) {
  const p = state.player;
  let cleared = 0;
  for (const e of state.enemies) {
    if (!e || e.gone) continue;
    const rr = 220;
    if (dist2(p.x, p.y, e.x, e.y) < rr * rr) {
      e.gone = true;
      explode(state, e.x, e.y, '#7aa8ff', 10, 200);
      cleared++;
    }
  }
  state.enemyBullets.length = 0;
  return cleared;
}

/**
 * Afterimages: while invulnerable the ship leaves fading ghosts — the
 * renderer draws state.afterimages as translucent ship silhouettes.
 * Updated in stepWorld; capped so the array cannot grow unbounded.
 */
export const AFTERIMAGE_CAP = 12;

export function updateAfterimages(state, dt) {
  const list = state.afterimages || (state.afterimages = []);
  if (state.invulnTimer > 0) {
    const p = state.player;
    list.push({ x: p.x, y: p.y, t: 0, life: 0.35, alpha: 0.5 });
    if (list.length > AFTERIMAGE_CAP) list.shift();
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i];
    a.t += dt;
    a.life -= dt;
    a.alpha = Math.max(0, a.life / 0.35) * 0.5;
    if (a.life <= 0) list.splice(i, 1);
  }
}

/**
 * KEYMAP — the control scheme Builder A's input module implements.
 * Kept here (gameplay side) so help screens and the input module agree.
 */
export const KEYMAP = {
  move: {
    keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'],
    desc: 'Move the Volt Runner (arrows or WASD).',
  },
  fire: {
    keys: ['Space', 'KeyZ', 'KeyJ'],
    desc: 'Hold to fire. Release to stop.',
  },
  aim: {
    keys: ['Mouse'],
    desc: 'Optional: aim with the mouse. Without it, guns fire straight up.',
  },
  pause: {
    keys: ['KeyP', 'Escape'],
    desc: 'Pause / resume.',
  },
  shop: {
    keys: ['KeyB', 'Enter'],
    desc: 'Open the shop when it is available (between waves).',
  },
  help: {
    keys: ['KeyH'],
    desc: 'Toggle the help screen.',
  },
  mute: {
    keys: ['KeyM'],
    desc: 'Mute / unmute synthesized audio.',
  },
};

export function describeControls() {
  return Object.entries(KEYMAP).map(([action, def]) => ({
    action,
    keys: def.keys.join(' / '),
    desc: def.desc,
  }));
}

/**
 * Wave-clear breakdown: the itemized payout the results ticker shows
 * (base bonus, coin payout, combo contribution, mutator multiplier).
 */
export function waveClearBreakdown(state, def) {
  const coinMul = (state.player.coinMul || 1) * ((state.flags && state.flags.coinMul) || 1);
  return {
    wave: state.wave,
    scoreBonus: def.scoreBonus,
    scoreWithCombo: Math.round(def.scoreBonus * (1 + (state.combo || 0) * 0.1)),
    scoreWithMutator: Math.round(def.scoreBonus * (state.scoreMul || 1)),
    coinsBase: def.coinBonus,
    coinsWithMul: Math.round(def.coinBonus * coinMul),
    mutator: state.waveMutator ? state.waveMutator.name : null,
    cleanWave: !state._tookHitThisWave,
  };
}

// ============================================================================
// DASH + TUTORIAL HINTS — a dodge dash (Shift / double-tap direction) and
// contextual first-run hints that teach the game as it happens.
// ============================================================================

/**
 * Dash: a short burst of speed in the movement direction (or straight up
 * when standing still) with brief invulnerability during the burst.
 * Cooldown 2.5s. Triggered by input.dash (Builder A's input sets it on
 * Shift or a double-tap). Returns true when a dash actually fired.
 */
export const DASH_COOLDOWN = 2.5;
export const DASH_DURATION = 0.18;
export const DASH_SPEED = 980;

export function tryDash(state, input) {
  const p = state.player;
  if (!input || !input.dash) return false;
  if ((state.dashCooldown || 0) > 0 || (state.dashTimer || 0) > 0) return false;
  if (state.gameOver || state.shopOpen) return false;
  const dir = readDirection(input);
  let dx = dir.x;
  let dy = dir.y;
  if (Math.hypot(dx, dy) < 0.1) {
    dx = 0;
    dy = -1; // standing still: dash straight up, away from the fray
  }
  const len = Math.hypot(dx, dy);
  state.dashDirX = dx / len;
  state.dashDirY = dy / len;
  state.dashTimer = DASH_DURATION;
  state.dashCooldown = DASH_COOLDOWN;
  state.invulnTimer = Math.max(state.invulnTimer, DASH_DURATION + 0.06);
  // Dash ghosts + a small burst of particles.
  for (let i = 0; i < 8; i++) {
    state.particles.push({
      x: p.x - state.dashDirX * i * 6,
      y: p.y - state.dashDirY * i * 6,
      vx: -state.dashDirX * 60,
      vy: -state.dashDirY * 60,
      r: 3,
      color: '#4de8ff',
      t: 0,
      life: 0.3,
    });
  }
  return true;
}

export function updateDash(state, dt) {
  if (state.dashCooldown > 0) state.dashCooldown -= dt;
  if (state.dashTimer > 0) {
    state.dashTimer -= dt;
    const p = state.player;
    p.vx = (state.dashDirX || 0) * DASH_SPEED;
    p.vy = (state.dashDirY || -1) * DASH_SPEED;
    p.x = clamp(p.x + p.vx * dt, p.r, FIELD.width - p.r);
    p.y = clamp(p.y + p.vy * dt, p.r, FIELD.height - p.r);
  }
}

/**
 * TUTORIAL HINTS — contextual one-time hints. Each hint has a `when`
 * predicate (checked every step) and fires once per run, as floating
 * text near the player. The hints teach movement, firing, dash, shop,
 * relics and the sweeper in the order a new pilot meets them.
 */
export const TUTORIAL_HINTS = [
  {
    id: 'move',
    text: 'MOVE: ARROWS / WASD — HOLD SPACE TO FIRE',
    when: (s) => s.time > 1.0 && s.wave >= 1,
  },
  {
    id: 'dash',
    text: 'DASH: SHIFT — A BURST OF SPEED, BRIEFLY UNTOUCHABLE',
    when: (s) => s.time > 8 && s.enemies.length >= 3,
  },
  {
    id: 'combo',
    text: 'CHAIN KILLS TO BUILD COMBO — SCORE x(1 + COMBO x 0.1)',
    when: (s) => s.combo >= 3,
  },
  {
    id: 'coins',
    text: 'COINS BUY UPGRADES IN THE SHOP BETWEEN WAVES',
    when: (s) => s.coins >= 20,
  },
  {
    id: 'elite',
    text: 'GOLD CROWN = ELITE. 3x SCORE, 25% RELIC DROP',
    when: (s) => s.enemies.some((e) => e && e.elite),
  },
  {
    id: 'low-hull',
    text: 'HULL LOW — DASH THROUGH THE GAPS, NOT THROUGH BULLETS',
    when: (s) => s.player.hp <= 1 && s.lives <= 2,
  },
  {
    id: 'graze',
    text: 'GRAZE: NEAR MISSES PAY +5. DARING PAYS.',
    when: (s) => (s.grazes || 0) >= 1,
  },
  {
    id: 'boss',
    text: 'BOSS INBOUND — WATCH THE TELLS, NOT THE BULLETS',
    when: (s) => s.bossActive,
  },
  {
    id: 'sweeper',
    text: 'THE WALL IS COMING — NEVER FLY LEFT OF AN ORB YOU WANT',
    when: (s) => s.mode === 'chase' && s.sweeperX > -40,
  },
  {
    id: 'relic',
    text: 'RELIC ON THE FIELD — GRAB IT BEFORE IT EXPIRES (14s)',
    when: (s) => (s.relicDrops || []).length > 0,
  },
];

export function checkTutorialHints(state) {
  state.hintsShown = state.hintsShown || {};
  for (const hint of TUTORIAL_HINTS) {
    if (state.hintsShown[hint.id]) continue;
    let ok = false;
    try {
      ok = hint.when(state);
    } catch (err) {
      ok = false;
    }
    if (ok) {
      state.hintsShown[hint.id] = true;
      addText(state, FIELD.width / 2, 120, hint.text, '#9be7ff', 2.4);
      pushFeed(state, hint.text, 'hint');
    }
  }
}

// ============================================================================
// RUN SNAPSHOT / RESTORE + REPORT CARD — save a run mid-flight and print
// the post-run card. Snapshots are plain JSON-safe data (no functions),
// so Builder A can persist them to localStorage and resume later.
// ============================================================================

/**
 * stateSnapshot(state) — a JSON-safe snapshot of everything needed to
 * resume a run: mode, wave, score, coins, lives, player stats, upgrades,
 * relics, flags, timers. Volatile arrays (bullets, particles) are NOT
 * saved — a resumed run restarts the current wave cleanly.
 */
export function stateSnapshot(state) {
  return {
    version: 1,
    mode: state.mode,
    wave: state.wave,
    score: state.score,
    coins: state.coins,
    lives: state.lives,
    combo: state.combo,
    kills: state.kills,
    time: Math.round(state.time * 100) / 100,
    chaseLevel: state.chaseLevel,
    chaseTimer: state.chaseTimer,
    bossIndex: state.bossIndex,
    player: { ...state.player },
    upgrades: { ...(state.upgrades || {}) },
    relicsOwned: [...(state.relicsOwned || [])],
    flags: { ...(state.flags || {}) },
    drones: state.drones || 0,
    stats: state.stats ? { ...state.stats } : null,
  };
}

/**
 * restoreSnapshot(state, snap) — load a snapshot back into a live state.
 * Returns true on success, false when the snapshot is not a run snapshot.
 */
export function restoreSnapshot(state, snap) {
  if (!snap || snap.version !== 1 || !snap.player) return false;
  state.mode = snap.mode || 'survival';
  state.wave = snap.wave || 0;
  state.score = snap.score || 0;
  state.coins = snap.coins || 0;
  state.lives = snap.lives ?? LIVES;
  state.combo = snap.combo || 0;
  state.kills = snap.kills || 0;
  state.time = snap.time || 0;
  state.chaseLevel = snap.chaseLevel || 1;
  state.chaseTimer = snap.chaseTimer || 0;
  state.bossIndex = snap.bossIndex || 0;
  Object.assign(state.player, snap.player);
  state.upgrades = { ...(snap.upgrades || {}) };
  state.relicsOwned = [...(snap.relicsOwned || [])];
  state.flags = { ...(snap.flags || {}) };
  state.drones = snap.drones || 0;
  if (snap.stats) state.stats = { ...snap.stats };
  // A resumed run restarts the current wave cleanly (no mid-wave state).
  state.enemies = [];
  state.bullets = [];
  state.enemyBullets = [];
  state.coinsArr = [];
  state.bosses = [];
  state.bossActive = false;
  state.gameOver = false;
  state.shopOpen = false;
  state.screen = SCREEN_PLAY;
  if (state.mode === 'survival') {
    // startNextWave increments the wave, so step back one first.
    state.wave = Math.max(0, (snap.wave || 1) - 1);
    startNextWave(state);
  } else if (state.mode === 'chase') startChase(state, state.chaseLevel);
  else if (state.mode === 'boss') spawnBoss(state, state.bossIndex);
  return true;
}

/**
 * buildReportCard(state) — the post-run card as shareable text lines
 * (for the results screen and for copy-paste bragging rights).
 */
export function buildReportCard(state) {
  const s = runSummary(state);
  const lines = [
    '— NEON VAULT ARCADE — RUN REPORT —',
    `MODE: ${s.mode.toUpperCase()}   RANK: ${s.rank} (${s.rankPoints} pts)`,
    `SCORE: ${s.finalScore}   WAVE: ${s.wave}   KILLS: ${s.kills}`,
    `ACCURACY: ${s.accuracy}%   BEST COMBO: x${s.bestCombo}   GRAZES: ${s.grazes}`,
    `COINS: ${s.coins}   RELICS: ${s.relicCount}   BOSSES: ${s.bossesKilled}`,
    `ORBS: ${s.orbsCollected}   TIME: ${s.timePlayed}s   ${s.victory ? 'VICTORY' : 'RUN OVER'}`,
  ];
  if (s.relics.length > 0) lines.push(`RELICS: ${s.relics.join(', ')}`);
  return lines;
}

// ============================================================================
// COMBO GRADES + SESSION BESTS — combo rank names and best-run tracking.
// ============================================================================

/** Combo grade names: what the HUD calls your combo at each tier. */
export const COMBO_GRADES = [
  { min: 0, name: 'Warming Up', color: '#9be7ff' },
  { min: 5, name: 'Hot', color: '#7dff9e' },
  { min: 10, name: 'Blazing', color: '#ffd23e' },
  { min: 20, name: 'Untouchable', color: '#ff9d2e' },
  { min: 30, name: 'Vault-Breaker', color: '#ff5d8f' },
  { min: 50, name: 'Legendary', color: '#c07bff' },
];

export function comboGrade(combo) {
  let grade = COMBO_GRADES[0];
  for (const g of COMBO_GRADES) {
    if (combo >= g.min) grade = g;
  }
  return grade;
}

/**
 * Session bests: compare a finished run against the stored bests object
 * (Builder A persists it) and return which records the run broke.
 * bests shape: { score, wave, kills, bestCombo, orbs, bossesKilled, time }.
 */
export function checkBests(state, bests) {
  const s = runSummary(state);
  const broken = [];
  const b = bests || {};
  const compare = (key, value, label) => {
    if (value > (b[key] || 0)) {
      broken.push({ key, label, old: b[key] || 0, value });
      b[key] = value;
    }
  };
  compare('score', s.finalScore, 'Best score');
  compare('wave', s.wave, 'Deepest wave');
  compare('kills', s.kills, 'Most kills');
  compare('bestCombo', s.bestCombo, 'Best combo');
  compare('orbs', s.orbsCollected, 'Most orbs');
  compare('bossesKilled', s.bossesKilled, 'Most bosses killed');
  compare('time', s.timePlayed, 'Longest run');
  return { broken, bests: b };
}

export function emptyBests() {
  return { score: 0, wave: 0, kills: 0, bestCombo: 0, orbs: 0, bossesKilled: 0, time: 0 };
}

// ============================================================================
// STATE VALIDATION + DIAGNOSTICS — integrity checks for the coordinator's
// integration testing. validateState returns a list of issues (empty =
// healthy); inspectState returns a compact diagnostic snapshot.
// ============================================================================

/**
 * validateState(state) — check the world for impossible values: NaN
 * positions, negative HP, out-of-range timers, arrays that are not
 * arrays, and shop/flag contradictions. Returns an array of issue
 * strings (empty when healthy).
 */
export function validateState(state) {
  const issues = [];
  const p = state.player;
  if (!p) return ['no-player'];
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) issues.push('player-position-nan');
  if (p.x < -p.r || p.x > FIELD.width + p.r) issues.push('player-x-out-of-bounds');
  if (p.y < -p.r || p.y > FIELD.height + p.r) issues.push('player-y-out-of-bounds');
  if (p.hp < 0 || p.hp > p.maxHp + 2) issues.push('player-hp-out-of-range');
  if (p.fireRate <= 0) issues.push('player-fire-rate-nonpositive');
  if (p.damage <= 0) issues.push('player-damage-nonpositive');
  if (state.lives < 0) issues.push('negative-lives');
  if (state.score < 0) issues.push('negative-score');
  if (state.coins < 0) issues.push('negative-coins');
  if (state.combo < 0) issues.push('negative-combo');
  if (!Array.isArray(state.enemies)) issues.push('enemies-not-array');
  if (!Array.isArray(state.bullets)) issues.push('bullets-not-array');
  if (!Array.isArray(state.enemyBullets)) issues.push('enemy-bullets-not-array');
  if (!Array.isArray(state.bosses)) issues.push('bosses-not-array');
  if (state.bossActive && state.bosses.length === 0) issues.push('boss-active-with-no-bosses');
  if (state.shopOpen && state.screen !== SCREEN_SHOP) issues.push('shop-open-wrong-screen');
  if (!state.shopOpen && state.screen === SCREEN_SHOP) issues.push('shop-screen-without-shop-open');
  for (const e of state.enemies) {
    if (!e) { issues.push('null-enemy'); continue; }
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) issues.push(`enemy-${e.type}-position-nan`);
    if (e.hp < 0) issues.push(`enemy-${e.type}-negative-hp`);
  }
  for (const b of state.bosses) {
    if (!b) { issues.push('null-boss'); continue; }
    if (b.hp < 0) issues.push(`boss-${b.id}-negative-hp`);
    if (b.hp > b.maxHp) issues.push(`boss-${b.id}-hp-above-max`);
  }
  return issues;
}

/** Compact diagnostic snapshot for the coordinator's integration logs. */
export function inspectState(state) {
  return {
    screen: state.screen,
    mode: state.mode,
    time: Math.round(state.time * 100) / 100,
    score: state.score,
    lives: state.lives,
    wave: state.wave,
    coins: state.coins,
    combo: state.combo,
    kills: state.kills,
    player: {
      x: Math.round(state.player.x),
      y: Math.round(state.player.y),
      hp: state.player.hp,
      maxHp: state.player.maxHp,
      shield: state.player.shield,
      fireRate: Math.round(state.player.fireRate * 100) / 100,
      damage: state.player.damage,
      multishot: state.player.multishot,
    },
    counts: {
      enemies: liveEnemyCount(state),
      bullets: state.bullets.length,
      enemyBullets: state.enemyBullets.length,
      coins: state.coinsArr.length,
      bosses: state.bosses.length,
      particles: state.particles.length,
      texts: state.texts.length,
      relicDrops: (state.relicDrops || []).length,
    },
    timers: {
      chaseTimer: Math.round((state.chaseTimer || 0) * 100) / 100,
      invuln: Math.round((state.invulnTimer || 0) * 100) / 100,
      comboTimer: Math.round((state.comboTimer || 0) * 100) / 100,
      dashCooldown: Math.round((state.dashCooldown || 0) * 100) / 100,
      hitStop: Math.round((state.hitStop || 0) * 100) / 100,
    },
    flags: Object.keys(state.flags || {}),
    relics: [...(state.relicsOwned || [])],
    upgrades: { ...(state.upgrades || {}) },
    shopOpen: !!state.shopOpen,
    gameOver: !!state.gameOver,
    issues: validateState(state),
  };
}

// ============================================================================
// RUN NARRATOR — one-paragraph natural-language summary of a run, built
// from the summary + score breakdown. For the results screen's flavor line.
// ============================================================================

/** Describe a finished run in one paragraph (results-screen flavor). */
export function describeRun(state) {
  const s = runSummary(state);
  const bd = scoreBreakdown(state);
  const modeName = s.mode === 'survival' ? 'Wave Survival' : s.mode === 'chase' ? 'Time-Attack Chase' : 'Boss Rush';
  const parts = [];
  parts.push(`A ${modeName} run that ended ${s.victory ? 'in victory' : 'at wave ' + s.wave} with ${s.finalScore} points and an ${s.rank} rank.`);
  parts.push(`${s.kills} enemies destroyed at ${s.accuracy}% accuracy, best combo x${s.bestCombo}, ${s.grazes} grazes.`);
  if (bd.topSource) parts.push(`Most points came from ${bd.topSource}.`);
  if (s.relicCount > 0) parts.push(`${s.relicCount} relic${s.relicCount > 1 ? 's' : ''} found: ${s.relics.join(', ')}.`);
  if (s.bossesKilled > 0) parts.push(`${s.bossesKilled} warden${s.bossesKilled > 1 ? 's' : ''} defeated.`);
  if (s.orbsCollected > 0) parts.push(`${s.orbsCollected} orbs collected before the wall caught up.`);
  parts.push(`The run lasted ${s.timePlayed}s and earned ${s.coins} coins.`);
  return parts.join(' ');
}

/** Short headline for a run (results screen title). */
export function runHeadline(state) {
  const s = runSummary(state);
  if (s.victory) return 'VAULT CLEARED — LEGENDARY RUN';
  if (s.rank === 'S') return 'S-RANK — THE VAULT NOTICES YOU';
  if (s.rank === 'A') return 'A-RANK — A PILOT TO WATCH';
  if (s.rank === 'B') return 'B-RANK — SOLID FLYING';
  if (s.rank === 'C') return 'C-RANK — THE GRID WAS KINDER THAN USUAL';
  return 'D-RANK — THE VAULT IS PATIENT. TRY AGAIN.';
}
