// ============================================================================
// NEON VAULT ARCADE — modes.js (Builder B slice)
// The three game modes. Each mode has a start(state) that resets its timers
// and sets state.mode, and an update(state, dt) called from world.js step().
//   Survival  — escalating waves from levels.json; wave clear -> shop.
//   Chase     — 90-second orb hunt with an advancing sweeper wall.
//   Boss Rush — bosses 0..2 in order, intermission heal + shop between.
// Wave tables live in levels.json; this file turns them into spawn queues.
// No network, no external assets.
// ============================================================================

import { FIELD } from './config.js';
import LEVELS from './levels.json' with { type: 'json' };
import { spawnEnemy, liveEnemyCount } from './enemies.js';
import { spawnBoss, activeBoss } from './bosses.js';
import { openShop } from './shop.js';
import { getRelic } from './relics.js';

export { LEVELS };

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function rnd(state) {
  const r = state._rng;
  return typeof r === 'function' ? r() : Math.random();
}

function addText(state, x, y, text, color, life) {
  if (!state.texts) state.texts = [];
  state.texts.push({ x, y, vy: -42, text, color: color || '#ffffff', t: 0, life: life || 1.6 });
}

function addScore(state, base, source) {
  const comboMul = 1 + (state.combo || 0) * 0.1;
  const flagMul = (state.flags && state.flags.scoreMul) || 1;
  const waveMul = state.scoreMul || 1;
  const gained = Math.round(base * comboMul * flagMul * waveMul);
  state.score += gained;
  state.scoreBySource = state.scoreBySource || {};
  const key = source || 'other';
  state.scoreBySource[key] = (state.scoreBySource[key] || 0) + gained;
  return gained;
}

/** Wave mutator for a wave number, or null (levels.json mutators.list). */
export function getMutator(wave) {
  const list = (LEVELS.mutators && LEVELS.mutators.list) || [];
  return list.find((m) => m.wave === wave) || null;
}

export function mutatorNames() {
  const list = (LEVELS.mutators && LEVELS.mutators.list) || [];
  return list.map((m) => ({ wave: m.wave, id: m.id, name: m.name }));
}

// ---------------------------------------------------------------------------
// SURVIVAL
// Wave defs come from levels.json. Waves past 45 use the endless rule:
// wave 45 mix, +3 count, +0.05 hpMul, +0.01 speedMul (cap 2.20),
// +0.01 eliteChance (cap 0.35) per wave past 45.
// ---------------------------------------------------------------------------
export function getWaveDef(wave) {
  const table = LEVELS.survival.waves;
  const found = table.find((w) => w.wave === wave);
  if (found) return found;
  // Endless scaling past wave 45.
  const base = table[table.length - 1];
  const extra = wave - 45;
  const end = LEVELS.survival.endless;
  const mix = {};
  for (const [k, v] of Object.entries(base.mix)) mix[k] = v;
  return {
    wave,
    count: base.count + extra * end.countStep,
    mix,
    hpMul: base.hpMul + extra * end.hpStep,
    speedMul: Math.min(end.speedCap, base.speedMul + extra * end.speedStep),
    eliteChance: Math.min(end.eliteCap, base.eliteChance + extra * end.eliteStep),
    coinBonus: base.coinBonus + extra * 2,
    scoreBonus: base.scoreBonus + extra * 100,
    miniBoss: extra % 5 === 0 ? 'tanker' : undefined,
    miniBossCount: extra % 5 === 0 ? 2 : 0,
  };
}

/** Expand a wave def into an ordered spawn queue of type ids. */
export function buildWaveQueue(def) {
  const queue = [];
  // Drifters and weavers first (readable opening), heavies last.
  const order = ['drifter', 'weaver', 'dasher', 'splitter', 'shooter', 'seeker', 'kamikaze', 'tanker'];
  for (const typeId of order) {
    const n = (def.mix && def.mix[typeId]) || 0;
    for (let i = 0; i < n; i++) queue.push(typeId);
  }
  // Mini-boss tankers go at the end so the player sees them coming.
  if (def.miniBoss) {
    for (let i = 0; i < (def.miniBossCount || 1); i++) queue.push(def.miniBoss);
  }
  // Shuffle within the queue lightly (keep the first 3 as openers).
  const openers = queue.slice(0, 3);
  const rest = queue.slice(3);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = rest[i];
    rest[i] = rest[j];
    rest[j] = tmp;
  }
  return openers.concat(rest);
}

export function startSurvival(state) {
  state.mode = 'survival';
  state.wave = 0;
  state.waveClear = false;
  state.bossActive = false;
  state.chaseTimer = 0;
  state.sweeperX = -9999;
  state.spawnQueue = [];
  state.spawnTimer = 0;
  state.spawnInterval = LEVELS.survival.spawnIntervalStart;
  state.waveDef = null;
  startNextWave(state);
  return state;
}

/** Begin the next wave: build the queue, announce it, reset the clock. */
export function startNextWave(state) {
  state.wave += 1;
  state.waveClear = false;
  state._tookHitThisWave = false;
  state.waveTime = 0;
  let def = getWaveDef(state.wave);
  // Wave mutator (levels.json mutators.list): one special rule per wave.
  const mut = getMutator(state.wave);
  state.waveMutator = mut || null;
  state.scoreMul = (mut && mut.scoreMul) || 1;
  state.coinDropMul = (mut && mut.coinDropMul) || 1;
  if (mut) {
    def = {
      ...def,
      hpMul: def.hpMul * (mut.hpMul || 1),
      speedMul: def.speedMul * (mut.speedMul || 1),
    };
  }
  state.waveDef = def;
  state.spawnQueue = buildWaveQueue(def);
  if (mut) {
    for (let i = 0; i < (mut.extraDrifters || 0); i++) state.spawnQueue.push('drifter');
    for (let i = 0; i < (mut.extraWeavers || 0); i++) state.spawnQueue.push('weaver');
  }
  state.spawnTimer = 0.8; // breather before the first spawn
  const baseInterval = Math.max(
    LEVELS.survival.spawnIntervalMin,
    LEVELS.survival.spawnIntervalStart * Math.pow(LEVELS.survival.spawnIntervalScalePerWave, state.wave - 1),
  );
  // Director nudge (see world.js): recent hits slow spawns, clean waves speed them.
  const factor = (state._director && state._director.factor) || 1;
  state.spawnInterval = Math.max(0.22, baseInterval * factor);
  addText(state, FIELD.width / 2, 260, `WAVE ${state.wave}`, '#4de8ff', 1.8);
  if (mut) addText(state, FIELD.width / 2, 292, `MUTATOR: ${mut.name} — ${mut.desc}`, '#ff9d2e', 2.0);
  if (def.finale) addText(state, FIELD.width / 2, 300, 'FINAL WAVE — HOLD THE LINE', '#ff2e63', 2.2);
  else if (def.miniBoss) addText(state, FIELD.width / 2, 300, 'HEAVY ARMOR INBOUND', '#ffb02e', 1.8);
  return def;
}

export function updateSurvival(state, dt) {
  const def = state.waveDef || getWaveDef(state.wave || 1);
  // Spawn from the queue while the arena has room.
  if (state.spawnQueue && state.spawnQueue.length > 0) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && liveEnemyCount(state) < LEVELS.survival.maxConcurrent) {
      state.spawnTimer = state.spawnInterval;
      const typeId = state.spawnQueue.shift();
      const x = 40 + rnd(state) * (FIELD.width - 80);
      const e = spawnEnemy(state._rng || Math.random, typeId, x, -30, {
        hpMul: def.hpMul,
        speedMul: def.speedMul,
        eliteChance: def.eliteChance,
      });
      state.enemies.push(e);
    }
  }
  // Wave clear: queue empty AND arena empty AND not already flagged.
  if (
    (!state.spawnQueue || state.spawnQueue.length === 0) &&
    liveEnemyCount(state) === 0 &&
    !state.waveClear &&
    !state.gameOver
  ) {
    state.waveClear = true;
    const coinMul = (state.player.coinMul || 1) * ((state.flags && state.flags.coinMul) || 1);
    const coins = Math.round(def.coinBonus * coinMul);
    state.coins += coins;
    addScore(state, def.scoreBonus, 'wave');
    if (state.stats) state.stats.wavesCleared += 1;
    // Director bookkeeping: a hit-free wave speeds the next one up.
    const d = state._director || (state._director = { hitsTaken: 0, cleanWaves: 0, factor: 1 });
    if (state._tookHitThisWave) {
      d.hitsTaken += 1;
      d.factor = Math.min(1.18, d.factor + 0.06);
    } else {
      d.cleanWaves += 1;
      d.factor = Math.max(0.82, d.factor - 0.04);
    }
    addText(state, FIELD.width / 2, 300, `WAVE ${state.wave} CLEAR  +${def.scoreBonus} PTS  +${coins} COINS`, '#7dff9e', 2.0);
    // Nova Bomb re-arms every wave; Aegis restores a shield via its hook.
    if (state.flags) state.flags.novaArmed = !!state.flags.novaBomb;
    for (const rid of state.relicsOwned || []) {
      const r = getRelic(rid);
      if (r && r.onWaveClear) r.onWaveClear(state);
    }
    // Shop opens between waves (world pauses while shopOpen).
    openShop(state);
    state.waveClearPending = state.wave + 1; // next wave starts on shop close
    return 'wave-clear';
  }
  return null;
}

/** Called by world.js when the shop closes after a survival wave clear. */
export function resumeAfterShop(state) {
  if (state.mode === 'survival' && state.waveClearPending) {
    state.waveClearPending = 0;
    startNextWave(state);
  } else if (state.mode === 'boss' && state.bossIntermissionPending !== undefined && state.bossIntermissionPending !== null) {
    const next = state.bossIntermissionPending;
    state.bossIntermissionPending = null;
    spawnBoss(state, next);
  }
}

// ---------------------------------------------------------------------------
// CHASE (TIME-ATTACK)
// 90 seconds. Orbs worth big score respawn around the arena; a sweeper wall
// advances from the left and destroys the player on touch. Surviving the
// full 90s ends the run with the score banked. Chase level comes from
// state.chaseLevel (1-8, default 1); orbs live in state.coinsArr with
// kind 'orb' so the world's coin logic (magnet, pickup) handles them.
// ---------------------------------------------------------------------------
export function getChaseDef(level) {
  const defs = LEVELS.chase.levels;
  const found = defs.find((d) => d.level === level);
  return found || defs[defs.length - 1];
}

export function startChase(state, level) {
  state.mode = 'chase';
  state.chaseLevel = clamp(level || state.chaseLevel || 1, 1, 8);
  state.chaseDef = getChaseDef(state.chaseLevel);
  state.chaseTimer = LEVELS.chase.duration;
  state.chaseTimeLeft = LEVELS.chase.duration;
  state.sweeperX = state.chaseDef.sweeperStartX;
  state.wave = state.chaseLevel;
  state.waveClear = false;
  state.bossActive = false;
  state.spawnQueue = [];
  state.orbRespawnTimer = 0;
  state.trickleTimer = 3.5;
  // Clear the arena, then seed the orbs.
  state.enemies.length = 0;
  state.coinsArr.length = 0;
  for (let i = 0; i < state.chaseDef.orbCount; i++) spawnOrb(state);
  addText(state, FIELD.width / 2, 260, 'CHASE — GRAB THE ORBS, OUTRUN THE WALL', '#ffd23e', 2.0);
  addText(state, FIELD.width / 2, 300, '90 SECONDS. THE SWEEPER DOES NOT FORGIVE.', '#ff2e63', 2.0);
  return state;
}

/** Spawn one orb at a random spot clear of the player and the sweeper. */
export function spawnOrb(state) {
  const def = state.chaseDef || getChaseDef(1);
  const colors = LEVELS.chase.orb.colors;
  let x = 0;
  let y = 0;
  for (let tries = 0; tries < 12; tries++) {
    x = 120 + rnd(state) * (FIELD.width - 240);
    y = 90 + rnd(state) * (FIELD.height - 220);
    const dp = Math.hypot(x - state.player.x, y - state.player.y);
    if (dp > 130 && x > state.sweeperX + 140) break;
  }
  const orb = {
    x, y,
    vx: 0, vy: 0,
    r: LEVELS.chase.orb.radius,
    value: def.orbValue,
    kind: 'orb',
    color: colors[Math.floor(rnd(state) * colors.length)],
    t: rnd(state) * 10,
    bobPhase: rnd(state) * Math.PI * 2,
  };
  state.coinsArr.push(orb);
  return orb;
}

export function updateChase(state, dt) {
  const def = state.chaseDef || getChaseDef(state.chaseLevel || 1);
  // Clock.
  state.chaseTimer -= dt;
  state.chaseTimeLeft = Math.max(0, state.chaseTimer);
  // Sweeper advances from the left; faster in later levels.
  state.sweeperX += def.sweeperSpeed * dt;
  checkWallWarnings(state);
  // Sweeper touch = instant destruction (ignores shield; the wall is the wall).
  const p = state.player;
  if (p && state.invulnTimer <= 0 && p.x - p.r < state.sweeperX + LEVELS.chase.sweeper.width) {
    state.lives = 0;
    state.gameOver = true;
    state.finalScore = state.score;
    addText(state, FIELD.width / 2, 340, LEVELS.chase.sweeper.killMessage, '#ff2e63', 2.4);
    return 'sweeper-death';
  }
  // Orb bobbing + respawn: keep the arena stocked at orbCount.
  let orbs = 0;
  for (const c of state.coinsArr) if (c.kind === 'orb') orbs++;
  if (orbs < def.orbCount) {
    state.orbRespawnTimer -= dt;
    if (state.orbRespawnTimer <= 0) {
      state.orbRespawnTimer = def.orbRespawnDelay;
      spawnOrb(state);
    }
  }
  // Higher levels trickle in drifters/weavers as harassment.
  if (def.enemyTrickle > 0) {
    state.trickleTimer -= dt;
    if (state.trickleTimer <= 0) {
      state.trickleTimer = 4.5;
      const typeId = rnd(state) < 0.6 ? 'drifter' : 'weaver';
      const e = spawnEnemy(state._rng || Math.random, typeId, 60 + rnd(state) * (FIELD.width - 120), -30, {
        hpMul: 1, speedMul: 1 + (def.level - 1) * 0.08, eliteChance: 0,
      });
      state.enemies.push(e);
    }
  }
  // Time up: the run ends with the score banked.
  if (state.chaseTimer <= 0 && !state.gameOver) {
    state.chaseTimer = 0;
    state.gameOver = true;
    state.finalScore = state.score;
    state.chaseComplete = true;
    addText(state, FIELD.width / 2, 300, 'TIME! CHASE COMPLETE', '#7dff9e', 2.2);
    return 'time-up';
  }
  return null;
}

// ---------------------------------------------------------------------------
// BOSS RUSH
// Bosses 0..2 in fixed order (levels.json bossRush.order). Between bosses:
// intermission heal + coin/score bonus + shop. Killing boss 2 ends the run
// in victory with a triumph bonus. world.js calls updateBossRush every
// step and reports boss deaths to onBossKilled().
// ---------------------------------------------------------------------------
export function startBossRush(state) {
  state.mode = 'boss';
  state.bossIndex = 0;
  state.bossRushStep = 0; // 0 = fighting boss 0, 1 = intermission, 2 = boss 1...
  state.bossIntermissionPending = null;
  state.wave = 1;
  state.waveClear = false;
  state.chaseTimer = 0;
  state.sweeperX = -9999;
  state.spawnQueue = [];
  state.enemies.length = 0;
  state.coinsArr.length = 0;
  spawnBoss(state, 0);
  return state;
}

export function updateBossRush(state, dt) {
  // Nothing to do while a boss is alive; world.js drives boss updates.
  // This hook exists so the mode can own intermission timing if a boss
  // was killed and the shop was skipped (defensive path).
  if (state.bossActive) return null;
  if (state.bossIntermissionPending !== null && state.bossIntermissionPending !== undefined) {
    // The shop was closed without resumeAfterShop (e.g. renderer bypass):
    // spawn the next boss directly after a short beat.
    state.intermissionTimer = (state.intermissionTimer || 0) - dt;
    if (state.intermissionTimer <= 0) {
      const next = state.bossIntermissionPending;
      state.bossIntermissionPending = null;
      spawnBoss(state, next);
      return 'boss-spawned';
    }
  }
  return null;
}

/**
 * onBossKilled(state, boss) — called by world.js the moment a boss's hp
 * hits 0. Awards score + coin shower, runs the intermission (heal, bonus,
 * shop) or the victory sequence after the final boss. Returns a tag the
 * world turns into an EVENT_BOSS return value.
 */
export function onBossKilled(state, boss) {
  const rush = LEVELS.bossRush;
  const idx = boss.index !== undefined ? boss.index : state.bossIndex;
  addScore(state, rush.bossScoreValue, 'boss');
  const coinMul = (state.player.coinMul || 1) * ((state.flags && state.flags.coinMul) || 1);
  state.coins += Math.round(rush.bossCoinDrop * coinMul);
  state.kills += 1;
  addText(state, FIELD.width / 2, 300, `${boss.name} DOWN  +${rush.bossScoreValue} PTS`, '#ffd23e', 2.2);
  // Bosses always drop a relic (100%).
  // (world.js calls dropRelic itself right after this; kept here as the rule.)
  if (idx >= rush.order.length - 1) {
    // Victory: final boss down.
    state.coins += rush.victory.coinBonus;
    addScore(state, rush.victory.scoreBonus, 'boss');
    addText(state, FIELD.width / 2, 340, rush.victory.text, '#7dff9e', 2.6);
    state.gameOver = true;
    state.finalScore = state.score;
    state.bossRushVictory = true;
    return 'boss-rush-victory';
  }
  // Intermission before the next boss.
  const inter = rush.intermission[idx] || rush.intermission[0];
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + inter.heal);
  state.coins += inter.coinBonus;
  addScore(state, inter.scoreBonus, 'boss');
  addText(state, FIELD.width / 2, 340, inter.text, '#7aa8ff', 2.4);
  state.bossIndex = idx + 1;
  state.wave = idx + 2;
  if (inter.shopOpens) {
    state.bossIntermissionPending = idx + 1;
    openShop(state);
  } else {
    state.bossIntermissionPending = idx + 1;
    state.intermissionTimer = 2.0;
  }
  return 'boss-killed';
}

/** Boss-rush progress for the HUD: "BOSS 2 / 3 — HEXA-QUEEN". */
export function bossRushProgress(state) {
  const order = LEVELS.bossRush.order;
  const idx = clamp(state.bossIndex || 0, 0, order.length - 1);
  const boss = activeBoss(state);
  return {
    index: idx,
    total: order.length,
    name: boss ? boss.name : (LEVELS.bossRush.bosses[idx] || {}).name || '',
    hp: boss ? boss.hp : 0,
    maxHp: boss ? boss.maxHp : 1,
  };
}

// ============================================================================
// MODE REFERENCE — metadata, tips, par scores, orb patterns, rush scripts.
// This is the data the mode-select and help screens read. The live logic
// is in the start/update functions above.
// ============================================================================

/**
 * MODE_INFO — one entry per mode: the pitch, the objective, the rules in
 * plain language, and the par scores the results screen grades against.
 */
export const MODE_INFO = {
  survival: {
    id: 'survival',
    name: 'WAVE SURVIVAL',
    tagline: 'How long can you hold the grid?',
    desc: 'Endless waves from the Vault’s roster. Each wave clears into the shop; each shop visit spends the coins the wave paid you. The waves do not stop. You do — eventually. The question is how many waves you take with you.',
    objective: 'Survive as many waves as you can. Clear a wave to open the shop.',
    rules: [
      'Waves spawn from the levels.json table (1-30, then endless scaling).',
      'Clearing a wave pays coins + score and opens the shop.',
      'Elites (gold crown) have 2.5x HP, pay 3x score, and drop relics 25% of the time.',
      'Splitters burst into two minis on death. Tankers are the mini-bosses of waves 10/15/20/25/30.',
      'Combo multiplies score: +10% per combo stack, 3s window.',
    ],
    tips: [
      'Buy Rapid Fire first — it scales every other upgrade you own.',
      'Kill shooters before tankers. A shooter left alive is a metronome of damage.',
      'A clean wave (no hits taken) speeds the next wave up slightly — the director rewards confidence.',
      'Save a nova for wave 10. The tanker wall arrives all at once.',
    ],
    parScores: { d: 1000, c: 5000, b: 12000, a: 25000, s: 50000 },
    parWaves: { d: 3, c: 6, b: 10, a: 15, s: 25 },
    color: '#4de8ff',
  },
  chase: {
    id: 'chase',
    name: 'TIME-ATTACK CHASE',
    tagline: 'Ninety seconds. One wall. Grab everything.',
    desc: 'A 90-second sprint. Golden orbs worth 250+ points respawn around the arena while a sweeper wall advances from the left and swallows anything it touches — including you. Higher chase levels mean more orbs, a faster wall, and harassment drifters.',
    objective: 'Collect as many orbs as you can in 90 seconds. Do not touch the wall.',
    rules: [
      'The timer is 90 seconds at every level; the wall is what changes.',
      'Orbs are worth 250-350 points (by level) and respawn after a short delay.',
      'The sweeper destroys the player on touch — it ignores shield.',
      'Higher levels trickle in drifters and weavers as harassment.',
      'Surviving the full 90 seconds banks your score and ends the run in victory.',
    ],
    tips: [
      'Plan a route: grab the far orbs first, while the wall is still slow.',
      'Your magnet pulls orbs from 1.4x range — buy Magnet Coil before a chase run.',
      'Never fly left of an orb you want. The wall does not wait.',
      'A graze is worth 5 points, but a wall touch is worth a run. Keep your distance.',
    ],
    parScores: { d: 1500, c: 4000, b: 8000, a: 14000, s: 22000 },
    parOrbs: { d: 6, c: 14, b: 26, a: 40, s: 60 },
    color: '#ffd23e',
  },
  boss: {
    id: 'boss',
    name: 'BOSS RUSH',
    tagline: 'Three wardens. One pilot. No excuses.',
    desc: 'The Vault’s three wardens in fixed order: MAGNA-COIL, HEXA-QUEEN, VOID-KEEPER. Between bosses you heal, bank coins, and shop. Beat all three and the Vault is yours — 5,000 triumph points and a rank to show for it.',
    objective: 'Defeat all three bosses in order. Intermissions heal you and open the shop.',
    rules: [
      'Bosses enter from the top and are untargetable while entering.',
      'Each boss has 3 phases (66% / 33% HP) and enrages under 25% HP.',
      'Bosses always drop a relic (100%) and shower coins on death.',
      'Intermissions heal +1/+2 hull, pay coins, and open the shop.',
      'Killing the final boss ends the run in victory with a 5,000-point bonus.',
    ],
    tips: [
      'Learn the tells: spirals rotate, rings have gaps, curtains part at the corners.',
      'Save the nova for VOID-KEEPER phase 3 — the event horizon is the hardest pattern in the game.',
      'Boss bullets are slow if you hold Time Dilation. It is the best relic in this mode.',
      'Do not spend everything after boss 1. The Queen hits harder than the Coil.',
    ],
    parScores: { d: 5000, c: 12000, b: 20000, a: 30000, s: 45000 },
    parBosses: { d: 0, c: 1, b: 2, a: 3, s: 3 },
    color: '#b98cff',
  },
};

export function getModeInfo(mode) {
  return MODE_INFO[mode] || MODE_INFO.survival;
}

export function modeTips(mode) {
  return (MODE_INFO[mode] || MODE_INFO.survival).tips;
}

export function parScoreFor(mode, rank) {
  const info = MODE_INFO[mode] || MODE_INFO.survival;
  return info.parScores[rank.toLowerCase()] || 0;
}

/**
 * CHASE_ORB_PATTERNS — named orb layouts the chase starter can deal.
 * 'random' is the default (scatter); the others are deliberate shapes a
 * higher chase level can roll for variety. Patterns are lists of
 * normalized [x, y] positions (0..1 of the field, y kept clear of the
 * sweeper's early path on the left).
 */
export const CHASE_ORB_PATTERNS = {
  scatter: {
    name: 'Scatter',
    desc: 'Orbs dealt at random, clear of the player and the wall.',
    spots: null,
  },
  ring: {
    name: 'Ring',
    desc: 'Orbs on a wide ring around the arena center.',
    spots: [
      [0.5, 0.2], [0.68, 0.32], [0.72, 0.55], [0.6, 0.78],
      [0.4, 0.78], [0.28, 0.55], [0.32, 0.32],
    ],
  },
  zigzag: {
    name: 'Zigzag',
    desc: 'Orbs in a zigzag lane from right to left — a route, not a scatter.',
    spots: [
      [0.85, 0.25], [0.68, 0.45], [0.82, 0.62], [0.6, 0.75],
      [0.72, 0.35], [0.5, 0.55], [0.62, 0.8],
    ],
  },
  corners: {
    name: 'Corners',
    desc: 'Orbs in the far corners — maximum risk, maximum route planning.',
    spots: [
      [0.85, 0.18], [0.85, 0.8], [0.55, 0.15], [0.55, 0.82],
      [0.75, 0.5], [0.35, 0.3], [0.35, 0.7],
    ],
  },
  gauntlet: {
    name: 'Gauntlet',
    desc: 'A straight lane of orbs down the middle — fast, greedy, exposed.',
    spots: [
      [0.55, 0.2], [0.58, 0.35], [0.55, 0.5], [0.6, 0.65], [0.55, 0.8], [0.62, 0.3], [0.5, 0.6],
    ],
  },
};

export function chaseOrbPatternNames() {
  return Object.keys(CHASE_ORB_PATTERNS);
}

/**
 * BOSS_RUSH_SCRIPT — the full intermission script: what the Vault says
 * between bosses, and what the shop stocks for each stop. The live
 * intermission logic is in onBossKilled(); this is the flavor + pacing.
 */
export const BOSS_RUSH_SCRIPT = {
  intro: [
    'THREE WARDENS. ONE PILOT.',
    'THE VAULT IS WATCHING. MAKE IT REGRET THAT.',
  ],
  afterCoil: {
    boss: 'magna-coil',
    lines: [
      'COIL SHATTERED — BREATHE.',
      'THE QUEEN HAS BEEN WAITING. SHE IS NOT PATIENT.',
      'SPEND YOUR COINS. THE NEXT FIGHT IS HARDER.',
    ],
    heal: 1,
    shopOpens: true,
  },
  afterQueen: {
    boss: 'hexa-queen',
    lines: [
      'QUEEN DETHRONED — THE VAULT DOORS ARE OPEN.',
      'ONE MORE. THE HOLE ITSELF IS NEXT.',
      'BUY EVERYTHING. THERE IS NO AFTER AFTER THIS.',
    ],
    heal: 2,
    shopOpens: true,
  },
  victory: {
    lines: [
      'VOID-KEEPER DOWN — VAULT CLEARED!',
      'THE HOLE CLOSES. THE GRID GOES QUIET.',
      'THE VAULT IS YOURS, PILOT.',
    ],
    scoreBonus: 5000,
  },
};

/** Survival director notes: the tuning rationale for the adaptive pacing. */
export const DIRECTOR_NOTES = {
  purpose: 'Keep pressure matched to the pilot: slow down after hits, speed up after clean waves.',
  hitPenalty: 0.06,
  cleanBonus: -0.04,
  factorMin: 0.82,
  factorMax: 1.18,
  decayPerSecond: 0.02,
  note: 'The wave table is always the authority; the director only nudges the spawn interval by up to ±18%.',
};

// ---------------------------------------------------------------------------
// WAVE INTROS + WARDEN DOSSIERS — one flavor line per survival wave and a
// briefing per boss, for the wave banners and the boss-rush dossier screen.
// ---------------------------------------------------------------------------

/** One intro line per survival wave (1-30). Waves past 30 reuse the endless line. */
export const WAVE_INTROS = {
  1: 'THE VAULT OPENS ITS DOORS. DRIFTERS FIRST.',
  2: 'WEAVERS JOIN THE PARADE. LEAD YOUR SHOTS.',
  3: 'THE GRID FILLS IN. KEEP THE COMBO ALIVE.',
  4: 'DASHERS! WATCH THE TELEGRAPH LINE.',
  5: 'FIVE WAVES DOWN. THE VAULT WARMS UP.',
  6: 'SHOOTERS IN THE LANES. KILL THEM FIRST.',
  7: 'THE PRESSURE BUILDS. SPEND YOUR COINS WELL.',
  8: 'SPLITTERS — KILL AT RANGE, NOT POINT-BLANK.',
  9: 'GOLD RUSH WAVE — COINS RAIN DOUBLE.',
  10: 'DOUBLE DIGITS. A TANKER LEADS THE COLUMN.',
  11: 'SEEKERS LOCK ON. OUT-TURN THEM.',
  12: 'SWARM TIDE — EXTRA DRIFTERS, EXTRA POINTS.',
  13: 'THE GRID IS CROWDED. YOUR SPREAD IS NOT.',
  14: 'FOURTEEN WAVES. THE VAULT IS IMPRESSED. IT WILL NOT SAY SO.',
  15: 'HALFWAY TO THE DEEP END. TWO TANKERS.',
  16: 'ARMORED COLUMN — BRING HEAVY ROUNDS.',
  17: 'SEEKERS MULTIPLY. SO SHOULD YOUR FIRE RATE.',
  18: 'SWIFT CURRENT — EVERYTHING MOVES FASTER.',
  19: 'NINETEEN. THE VAULT STOPS PRETENDING TO BE FAIR.',
  20: 'TWENTY WAVES. THE GRID IS HUNGRY NOW.',
  21: 'GOLD RUSH AGAIN — THE VAULT PAYS TRIBUTE.',
  22: 'THE SIEGE DEEPENS. HOLD THE LINE.',
  23: 'TWENTY-THREE. YOUR COMBO IS YOUR CURRENCY.',
  24: 'SWARM TIDE — WEAVERS BY THE DOZEN.',
  25: 'QUARTER CENTURY. THREE TANKERS. NO MERCY.',
  26: 'THE ENDLESS APPROACHES. SO DOES YOUR LEGEND.',
  27: 'ARMORED COLUMN — THE WALL THAT WALKS.',
  28: 'TWENTY-EIGHT. EVERYTHING AT ONCE, ALMOST.',
  29: 'ONE MORE BEFORE THE END. MAKE IT COUNT.',
  30: 'FINAL WAVE — EVERYTHING AT ONCE.',
};

export function waveIntroLine(wave) {
  if (WAVE_INTROS[wave]) return WAVE_INTROS[wave];
  if (wave > 30) return `ENDLESS WAVE ${wave} — THE VAULT NEVER SLEEPS.`;
  return `WAVE ${wave}`;
}

/** Warden dossiers: the briefing shown before each boss in Boss Rush. */
export const WARDEN_DOSSIERS = [
  {
    index: 0,
    id: 'magna-coil',
    name: 'MAGNA-COIL',
    briefing: 'First warden. A magnetic ring that throws spirals and summons drifters. Orbit at mid-range, walk the gaps, and never sit below it during a ring.',
    weakPoint: 'The spiral gaps rotate at a fixed rate — learn the clock, walk the door.',
    recommended: ['rapid-fire', 'thrusters'],
    threat: 2,
  },
  {
    index: 1,
    id: 'hexa-queen',
    name: 'HEXA-QUEEN',
    briefing: 'Second warden. Sixfold bursts in staggered rings, with a court of seekers at her flanks. The diagonals between spokes are always safe — hold one and let her come to you.',
    weakPoint: 'Her bursts are symmetric. The diagonals are safe by design.',
    recommended: ['heavy-rounds', 'shield-plating'],
    threat: 3,
  },
  {
    index: 2,
    id: 'void-keeper',
    name: 'VOID-KEEPER',
    briefing: 'Final warden. The Vault itself. Curtains from the top edge, aimed fans, and an event horizon that drags you in under 25% HP. Bottom corners during curtains, sideways during fans, nova for phase 3.',
    weakPoint: 'Its gravity well only reaches 320px. Outside that, you are free.',
    recommended: ['extra-hull', 'time-dilation'],
    threat: 5,
  },
];

export function wardenDossier(index) {
  return WARDEN_DOSSIERS[index] || null;
}

/** Chase route hints: one hint per chase level, shown on the chase intro. */
export const CHASE_HINTS = {
  1: 'LEVEL 1 — THE WALL IS SLOW. LEARN THE ROUTE.',
  2: 'LEVEL 2 — DRIFTERS DRIFT IN. DO NOT LET THEM HERD YOU LEFT.',
  3: 'LEVEL 3 — THE WALL HURRIES. FAR ORBS FIRST.',
  4: 'LEVEL 4 — WEAVERS JOIN. THE GRID IS CROWDED AND THE WALL IS FAST.',
  5: 'LEVEL 5 — MAXIMUM EVERYTHING. FLY LIKE THE WALL IS ALREADY HERE.',
};

export function chaseHint(level) {
  return CHASE_HINTS[level] || CHASE_HINTS[1];
}

// ---------------------------------------------------------------------------
// ORB ROUTE HINT + WAVE FORECAST — HUD helpers. The orb hint points the
// pilot at the nearest orb (and whether the wall is closer than the orb);
// the forecast previews the next waves so the pilot can shop ahead.
// ---------------------------------------------------------------------------

/**
 * nextOrbHint(state) — the nearest orb, the distance to it, and the
 * distance to the sweeper wall, so the HUD can show "ORB 240px — WALL
 * 180px BEHIND YOU" style guidance. Returns null when no orbs exist.
 */
export function nextOrbHint(state) {
  const p = state.player;
  let best = null;
  let bestD = Infinity;
  for (const c of state.coinsArr) {
    if (c.kind !== 'orb') continue;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < bestD) { bestD = d; best = c; }
  }
  if (!best) return null;
  const wallD = p.x - state.sweeperX;
  return {
    x: best.x,
    y: best.y,
    value: best.value,
    distance: Math.round(bestD),
    angle: Math.atan2(best.y - p.y, best.x - p.x),
    wallDistance: Math.round(wallD),
    wallCloser: wallD < bestD,
  };
}

/**
 * Greedy orb route: nearest-neighbor order through all live orbs, starting
 * at the player. The HUD can draw it as a dotted path; the pilot can
 * ignore it. Returns [{x, y, value}] in visit order.
 */
export function planOrbRoute(state) {
  const orbs = state.coinsArr.filter((c) => c.kind === 'orb');
  const route = [];
  let cx = state.player.x;
  let cy = state.player.y;
  const remaining = orbs.slice();
  while (remaining.length > 0) {
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = Math.hypot(remaining[i].x - cx, remaining[i].y - cy);
      if (d < bestD) { bestD = d; bestI = i; }
    }
    const next = remaining.splice(bestI, 1)[0];
    route.push({ x: next.x, y: next.y, value: next.value, distance: Math.round(bestD) });
    cx = next.x;
    cy = next.y;
  }
  return route;
}

/**
 * waveForecast(state, n) — the next n waves with their headline facts
 * (count, headline type, mutator, mini-boss) so the shop screen can say
 * "next wave: seekers arrive" and the pilot can buy accordingly.
 */
export function waveForecast(state, n) {
  const out = [];
  const count = n || 3;
  for (let i = 1; i <= count; i++) {
    const wave = (state.wave || 0) + i;
    const def = getWaveDef(wave);
    const mut = getMutator(wave);
    // Headline type: the most numerous non-drifter in the mix.
    let headline = 'drifter';
    let best = 0;
    for (const [k, v] of Object.entries(def.mix || {})) {
      if (k !== 'drifter' && v > best) { best = v; headline = k; }
    }
    out.push({
      wave,
      count: def.count,
      headline,
      hpMul: def.hpMul,
      speedMul: def.speedMul,
      eliteChance: def.eliteChance,
      mutator: mut ? mut.name : null,
      miniBoss: def.miniBoss || null,
      intro: waveIntroLine(wave),
    });
  }
  return out;
}

/** Chase level-up: which chase level the pilot should play next (1-8 loop). */
export function nextChaseLevel(state) {
  return ((state.chaseLevel || 1) % 8) + 1;
}

// ---------------------------------------------------------------------------
// WALL WARNINGS + BAND STRATEGY — chase danger thresholds and the
// per-band survival guide.
// ---------------------------------------------------------------------------

/**
 * wallWarnings(state) — chase danger callouts as the sweeper closes in.
 * Thresholds (player x minus sweeperX): 400px "THE WALL APPROACHES",
 * 250px "THE WALL IS CLOSE", 120px "THE WALL IS HERE — FLY RIGHT".
 * Each fires once per run (tracked in state._wallWarnings).
 */
export const WALL_WARNING_THRESHOLDS = [
  { at: 400, text: 'THE WALL APPROACHES — KEEP RIGHT', color: '#ffd23e' },
  { at: 250, text: 'THE WALL IS CLOSE — STOP FLYING LEFT', color: '#ff9d2e' },
  { at: 120, text: 'THE WALL IS HERE — FLY RIGHT NOW', color: '#ff2e63' },
];

export function checkWallWarnings(state) {
  if (state.mode !== 'chase' || state.gameOver) return null;
  state._wallWarnings = state._wallWarnings || new Set();
  const gap = state.player.x - state.sweeperX;
  for (const w of WALL_WARNING_THRESHOLDS) {
    if (gap <= w.at && !state._wallWarnings.has(w.at)) {
      state._wallWarnings.add(w.at);
      addText(state, FIELD.width / 2, 200, w.text, w.color, 1.8);
      return w.text;
    }
  }
  return null;
}

/**
 * BAND_STRATEGY — the survival guide per wave band: what changes, what
 * to buy, what to fear. Shown on the help screen and the wave banner.
 */
export const BAND_STRATEGY = [
  {
    band: '1-5',
    label: 'Learning the Grid',
    whatChanges: 'Drifters and weavers only, then dashers. The game teaches you one enemy at a time.',
    buy: 'Rapid Fire, then Magnet Coil.',
    fear: 'Nothing yet — except getting cocky.',
  },
  {
    band: '6-10',
    label: 'Pressure Rising',
    whatChanges: 'Shooters and splitters arrive; wave 10 brings the first tanker mini-boss.',
    buy: 'Heavy Rounds before wave 10. Shield Plating for the dasher waves.',
    fear: 'Shooters left alive while you fight the wave.',
  },
  {
    band: '11-20',
    label: 'Escalation',
    whatChanges: 'Seekers join; elites get common; tankers stop being rare. Mutators start appearing.',
    buy: 'Split Shot for the crowds, Extra Hull for the mistakes.',
    fear: 'A seeker pack plus a shooter lane. Clear the shooters first.',
  },
  {
    band: '21-30',
    label: 'Siege',
    whatChanges: 'Everything at once, faster, tougher. Wave 30 is the finale: 90 enemies, 4 tankers.',
    buy: 'Everything you have not bought yet. Coin Greed pays for itself here.',
    fear: 'The finale. Save the nova for it.',
  },
  {
    band: '31+',
    label: 'Endless',
    whatChanges: 'Waves keep scaling: +3 count, +0.05 HP, +0.01 speed per wave. The Vault never sleeps.',
    buy: 'Whatever is left. You are playing for the leaderboard now.',
    fear: 'Fatigue. The waves do not get tired. You do.',
  },
];

export function bandStrategy(wave) {
  const band = waveBand(wave);
  return BAND_STRATEGY.find((s) => s.band === band.band) || BAND_STRATEGY[0];
}

// ---------------------------------------------------------------------------
// MODE SELECT COPY — the text on the mode-select screen: the pitch, the
// stakes, and the "best for" line for each mode.
// ---------------------------------------------------------------------------

export const MODE_SELECT_COPY = {
  title: 'CHOOSE YOUR ARENA',
  subtitle: 'Three modes. One progression. Coins, relics and upgrades carry across all of them — spend them where they matter.',
  modes: [
    {
      id: 'survival',
      name: 'WAVE SURVIVAL',
      pitch: 'Endless waves. Shop between them. How long can you hold the grid?',
      bestFor: 'Best for: learning the game, farming coins, chasing wave 30.',
      difficulty: 'Warm-up to siege',
      color: '#4de8ff',
    },
    {
      id: 'chase',
      name: 'TIME-ATTACK CHASE',
      pitch: '90 seconds, golden orbs, and a wall that does not forgive. Grab everything.',
      bestFor: 'Best for: fast runs, high scores, pilots who like a deadline.',
      difficulty: 'Sprint — 90 seconds',
      color: '#ffd23e',
    },
    {
      id: 'boss',
      name: 'BOSS RUSH',
      pitch: 'Three wardens, back to back, with a shop between them. Beat all three and the Vault is yours.',
      bestFor: 'Best for: pilots who want a boss fight, not a grind.',
      difficulty: 'Three bosses, no warm-up',
      color: '#b98cff',
    },
  ],
  footer: 'Upgrades and relics persist across modes within a run. Your best score is saved per mode.',
};

// ---------------------------------------------------------------------------
// CHASE WALL TABLE + MODE RECORDS — the sweeper's pace per level and the
// record table the results screen grades chase runs against.
// ---------------------------------------------------------------------------

/**
 * CHASE_WALL_TABLE — sweeper speed and the time it takes the wall to
 * cross the field at each level (field width 1280px, wall starts at -80).
 * The wall crosses in ~97s at level 1 (slower than the 90s clock — the
 * clock, not the wall, ends most level-1 runs) and ~32s at level 5 (the
 * wall is the real deadline there).
 */
export const CHASE_WALL_TABLE = [
  { level: 1, sweeperSpeed: 14, startX: -80, crossSeconds: 97, note: 'The clock ends the run, not the wall.' },
  { level: 2, sweeperSpeed: 19, startX: -80, crossSeconds: 71, note: 'The wall arrives with 19 seconds to spare.' },
  { level: 3, sweeperSpeed: 25, startX: -70, crossSeconds: 54, note: 'The wall is the deadline now. Plan accordingly.' },
  { level: 4, sweeperSpeed: 32, startX: -60, crossSeconds: 42, note: 'The wall crosses in under half the clock.' },
  { level: 5, sweeperSpeed: 40, startX: -50, crossSeconds: 33, note: 'Maximum everything. The wall is already here.' },
];

export function chaseWallRow(level) {
  return CHASE_WALL_TABLE[level - 1] || CHASE_WALL_TABLE[0];
}

/** Chase records: the par orb counts and scores per level (results screen). */
export const CHASE_RECORDS = [
  { level: 1, parOrbs: 14, parScore: 4000 },
  { level: 2, parOrbs: 18, parScore: 5500 },
  { level: 3, parOrbs: 22, parScore: 7500 },
  { level: 4, parOrbs: 26, parScore: 10000 },
  { level: 5, parOrbs: 30, parScore: 13000 },
];

export function chaseRecord(level) {
  return CHASE_RECORDS[level - 1] || CHASE_RECORDS[0];
}

// ---------------------------------------------------------------------------
// CHASE LEVEL GUIDES — one strategy note per chase level.
// ---------------------------------------------------------------------------

export const CHASE_LEVEL_GUIDES = [
  {
    level: 1,
    name: 'Warm-Up Sprint',
    guide: 'The wall is slower than the clock. Learn the orb spawns, learn the routes, and finish with a comfortable margin. Farm the far orbs first.',
  },
  {
    level: 2,
    name: 'Drifter Traffic',
    guide: 'Drifters trickle in as harassment. They are worth points, but they are also moving walls — do not let one herd you left into the sweeper.',
  },
  {
    level: 3,
    name: 'The Wall Wakes',
    guide: 'The wall crosses in 54 seconds — it is the deadline now. Eight orbs, faster respawns, and no time to admire the scenery.',
  },
  {
    level: 4,
    name: 'Crowded Grid',
    guide: 'Weavers join the trickle and the wall crosses in 42 seconds. Magnet Coil is nearly mandatory; without it you leave orbs behind.',
  },
  {
    level: 5,
    name: 'Maximum Chase',
    guide: 'Ten orbs, 40px/s wall, 33 seconds to cross. This is a route-memorization run: plan the loop, fly it clean, and never look left.',
  },
];

export function chaseLevelGuide(level) {
  return CHASE_LEVEL_GUIDES[level - 1] || CHASE_LEVEL_GUIDES[0];
}

// ---------------------------------------------------------------------------
// MODE DIFFICULTY CURVE — expected score over time, for the results screen's
// "how did I do" comparison. Values are par scores at each minute mark.
// ---------------------------------------------------------------------------

export const MODE_DIFFICULTY_CURVE = {
  survival: [
    { minute: 1, parScore: 1500, parWave: 2, note: 'Two waves in, first upgrade bought.' },
    { minute: 2, parScore: 4000, parWave: 4, note: 'Dashers arrive; the combo starts paying.' },
    { minute: 3, parScore: 8000, parWave: 6, note: 'Shooters in the lanes; shop visits every wave.' },
    { minute: 5, parScore: 16000, parWave: 10, note: 'First tanker mini-boss down.' },
    { minute: 8, parScore: 30000, parWave: 15, note: 'Halfway to the deep end.' },
    { minute: 12, parScore: 50000, parWave: 22, note: 'Siege band. Only the stubborn remain.' },
  ],
  chase: [
    { second: 15, parScore: 1000, parOrbs: 4, note: 'First route done, wall still far.' },
    { second: 30, parScore: 2500, parOrbs: 9, note: 'Halfway through the clock.' },
    { second: 60, parScore: 6000, parOrbs: 20, note: 'A minute in — the wall is close now.' },
    { second: 90, parScore: 10000, parOrbs: 30, note: 'Full time. The wall never touched you.' },
  ],
  boss: [
    { boss: 0, parScore: 5000, parTime: 60, note: 'Coil down in about a minute.' },
    { boss: 1, parScore: 14000, parTime: 150, note: 'Queen down, two minutes in.' },
    { boss: 2, parScore: 30000, parTime: 300, note: 'Keeper down. Vault cleared in five minutes.' },
  ],
};

export function difficultyCurve(mode) {
  return MODE_DIFFICULTY_CURVE[mode] || MODE_DIFFICULTY_CURVE.survival;
}

// ---------------------------------------------------------------------------
// MODE RECORDS — hall-of-fame par table: what a great run looks like in
// each mode, for the results screen's comparison line.
// ---------------------------------------------------------------------------

export const MODE_RECORDS = {
  survival: {
    parWave: 15,
    parScore: 25000,
    parKills: 250,
    note: 'A great survival run clears wave 15 with 25,000 points.',
  },
  chase: {
    parOrbs: 26,
    parScore: 8000,
    note: 'A great chase run collects 26 orbs for 8,000 points.',
  },
  boss: {
    parBosses: 3,
    parScore: 30000,
    parTime: 300,
    note: 'A great boss rush clears all three wardens in five minutes.',
  },
};

export function modeRecord(mode) {
  return MODE_RECORDS[mode] || MODE_RECORDS.survival;
}
