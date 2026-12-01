/**
 * Neon Vault Arcade — config.js (Builder A, core engine slice)
 *
 * Single source of truth for every number the rest of the engine reads.
 * Nothing in here touches the DOM, the network, or localStorage; it is
 * pure data plus a few tiny pure helpers, so it is safe to import from
 * any module (render, world, audio, screens, shop) without side effects.
 *
 * Balance notes (how the numbers below were chosen):
 *  - FIELD is 1280x720, the classic 16:9 arcade field. The canvas backing
 *    store is exactly this size; CSS scales it, input rescales pointers.
 *  - STEP is a fixed 1/60s tick. All movement is authored in units/sec
 *    and multiplied by dt, so the game plays identically at 60Hz and at
 *    144Hz (the loop accumulates real time and steps in fixed slices).
 *
 * Note: the daily-seed helpers at the bottom import hashSeed from
 * random.js. That is a one-way dependency (random.js imports nothing
 * from config.js), so no import cycle exists.
 *  - LIVES = 3 is the arcade standard: generous enough to learn the
 *    patterns, strict enough that a run feels like a run.
 *  - COMBO_WINDOW_SECONDS = 4: kills chain while the player keeps
 *    scoring; the meter drains visibly so the pressure is legible.
 *  - COIN_VALUE = 25: coins are the meta currency (upgrades + shop).
 *    A survival wave pays roughly 150-300 coins, so the first upgrade
 *    (250) lands after about one good wave — fast first reward, then
 *    a slower climb.
 */

import { hashSeed } from './random.js';

// ---------------------------------------------------------------------------
// Field, timing, lives, persistence keys
// ---------------------------------------------------------------------------

/** Logical playfield size in pixels. Never change at runtime. */
export const FIELD = Object.freeze({ width: 1280, height: 720 });

/** Fixed simulation step (seconds). main.js accumulates real time. */
export const STEP = 1 / 60;

/** Maximum real seconds consumed by one rendered frame (spiral guard). */
export const MAX_FRAME = 0.25;

/** Lives (ships) per run. */
export const LIVES = 3;

/** localStorage key for the single best score across all modes. */
export const BEST_KEY = 'neon-vault-best';

/** localStorage key for the per-mode top-10 score tables. */
export const SCORES_KEY = 'neon-vault-scores';

/** localStorage key for the mute preference (persisted across runs). */
export const MUTE_KEY = 'neon-vault-muted';

/** localStorage key for owned/purchased upgrades (the meta progression). */
export const UPGRADES_KEY = 'neon-vault-upgrades';

/** localStorage key for total coins banked across runs (the vault). */
export const VAULT_KEY = 'neon-vault-coins';

/** localStorage key for the last mode played (title screen preselect). */
export const LAST_MODE_KEY = 'neon-vault-last-mode';

/** localStorage key for relics found (persistent collection log). */
export const RELICS_KEY = 'neon-vault-relics';

// ---------------------------------------------------------------------------
// Palette — one neon family, used by canvas art, HUD and overlays alike.
// Every colour is named by role so a re-skin is a one-file change.
// ---------------------------------------------------------------------------

export const COLORS = Object.freeze({
  // Backdrop
  bgTop: '#070a1e',
  bgMid: '#04050d',
  bgBottom: '#02030a',
  gridMinor: 'rgba(46, 80, 180, 0.13)',
  gridMajor: 'rgba(64, 110, 235, 0.22)',
  gridGlow: 'rgba(34, 230, 255, 0.35)',
  starDim: '#8fa8d8',
  starBright: '#eaf6ff',
  nebulaCyan: 'rgba(34, 230, 255, 0.05)',
  nebulaMagenta: 'rgba(255, 43, 214, 0.05)',
  nebulaViolet: 'rgba(139, 92, 246, 0.06)',

  // Player / friendly
  player: '#22e6ff',
  playerCore: '#eafcff',
  playerTrail: 'rgba(34, 230, 255, 0.55)',
  playerShield: 'rgba(120, 240, 255, 0.75)',
  bullet: '#aef7ff',
  bulletCore: '#ffffff',
  bulletGlow: 'rgba(34, 230, 255, 0.8)',

  // Enemies — one hue per family so the player can read threats at a glance
  enemyDrone: '#ff5d7a',     // chaser: fast, fragile, pink-red
  enemyWeaver: '#ff9f1c',    // sine-wave mover, orange
  enemyTank: '#c084fc',      // slow, armoured, violet
  enemySniper: '#f472b6',    // long-range, magenta-pink
  enemySweeper: '#fb7185',   // chase-mode wall, rose
  enemyMine: '#facc15',      // drifting mine, yellow
  boss: '#ff2bd6',           // boss magenta
  bossCore: '#ffd6f6',
  bossEye: '#ffffff',

  // Pickups / economy
  coin: '#ffc233',
  coinCore: '#fff3c4',
  coinGlow: 'rgba(255, 194, 51, 0.65)',
  gem: '#4ade80',
  heart: '#ff4d6d',
  powerup: '#7dd3fc',
  relic: '#e879f9',

  // UI
  text: '#d9f6ff',
  textDim: '#8fa3cc',
  textFaint: '#5b6b94',
  hudPanel: 'rgba(6, 12, 32, 0.72)',
  hudBorder: 'rgba(94, 234, 255, 0.35)',
  score: '#ffffff',
  scoreGlow: 'rgba(34, 230, 255, 0.85)',
  combo: '#ffcf3f',
  comboHot: '#ff5d7a',
  danger: '#ff3355',
  dangerGlow: 'rgba(255, 51, 85, 0.8)',
  ok: '#4ade80',
  warn: '#fbbf24',
  accent: '#22e6ff',
  accent2: '#ff2bd6',
  accent3: '#8b5cf6',
  overlayDim: 'rgba(2, 4, 12, 0.78)',
  overlayPanel: 'rgba(10, 16, 40, 0.92)',
  overlayBorder: 'rgba(34, 230, 255, 0.45)',
  button: '#101a44',
  buttonHover: '#1b2a66',
  buttonBorder: 'rgba(34, 230, 255, 0.6)',
  buttonText: '#d9f6ff',
  selected: '#22e6ff',
  locked: '#3a4568',

  // Particles
  sparkWhite: '#ffffff',
  sparkCyan: '#67e8f9',
  sparkMagenta: '#f0abfc',
  sparkAmber: '#fde68a',
  smoke: 'rgba(148, 163, 184, 0.5)',
});

// ---------------------------------------------------------------------------
// Screens — the state machine in main.js switches on these exact values.
// Keep the string values stable: screenshots (?shot=) and the overlay
// module (screens.js) both compare against them.
// ---------------------------------------------------------------------------

export const SCREEN_TITLE = 'title';
export const SCREEN_MODESELECT = 'mode-select';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_HELP = 'help';
export const SCREEN_SHOP = 'shop';

/** Screens that render the live playfield underneath the overlay. */
export const OVERLAY_SCREENS = Object.freeze([
  SCREEN_PAUSED, SCREEN_HELP, SCREEN_SHOP, SCREEN_OVER,
]);

/** Screens that count as "in a run" for pause / music purposes. */
export const RUN_SCREENS = Object.freeze([SCREEN_PLAY, SCREEN_PAUSED]);

// ---------------------------------------------------------------------------
// Player base stats — upgrades (UPGRADES) add to these, never replace them.
// ---------------------------------------------------------------------------

export const PLAYER = Object.freeze({
  radius: 16,
  speed: 340,            // px per second at full tilt
  accel: 2600,           // px/s^2 while a direction is held
  drag: 6.5,             // exponential velocity damping per second
  fireCooldown: 0.16,    // seconds between shots (base)
  bulletSpeed: 720,
  bulletRadius: 5,
  bulletDamage: 1,
  maxHp: 3,              // hits absorbed before losing a life (with shield math)
  invulnSeconds: 2.0,    // spawn / post-hit grace period
  magnetRadius: 90,      // coins drift toward the ship inside this radius
  coinValueMul: 1,
  startX: 640,
  startY: 560,
  /** Thruster flame length at full speed, px. */
  thrustLen: 26,
  /** Respawn position after losing a life (bottom centre, safe lane). */
  respawnX: 640,
  respawnY: 600,
});

/** How many seconds of grace the player gets when a wave starts. */
export const WAVE_INTRO_SECONDS = 1.2;

// ---------------------------------------------------------------------------
// Combo + economy
// ---------------------------------------------------------------------------

/** Seconds a combo survives without a scoring kill. */
export const COMBO_WINDOW_SECONDS = 4;

/** Score value of one coin pickup (before combo multiplier). */
export const COIN_VALUE = 25;

/** Combo multiplier caps at x8; each chain step adds +0.5x. */
export const COMBO_MAX_MULT = 8;
export const COMBO_STEP_MULT = 0.5;

/** Score awarded per enemy family (before combo multiplier). */
export const KILL_SCORE = Object.freeze({
  drone: 100,
  weaver: 150,
  tank: 300,
  sniper: 250,
  mine: 80,
  sweeper: 50,
  boss: 5000,
  bossMinion: 120,
});

/** Coins dropped per enemy family (before magnet / value upgrades). */
export const KILL_COINS = Object.freeze({
  drone: 2,
  weaver: 2,
  tank: 5,
  sniper: 3,
  mine: 1,
  sweeper: 0,
  boss: 40,
  bossMinion: 1,
});

/** Wave-clear bonus: base + per-wave scaling. */
export const WAVE_CLEAR_BONUS = 500;
export const WAVE_CLEAR_PER_WAVE = 100;

/** Boss-rush: score bonus per boss defeated, scaled by boss index. */
export const BOSS_KILL_BONUS = 2500;

// ---------------------------------------------------------------------------
// Modes — one definition per mode. The mode-select screen, the HUD, the
// music sequencer and the world spawner all read from here, so adding a
// mode is a data change plus a spawner branch, not a UI rewrite.
// ---------------------------------------------------------------------------

export const MODES = Object.freeze({
  survival: Object.freeze({
    id: 'survival',
    key: '1',
    name: 'WAVE SURVIVAL',
    short: 'SURVIVAL',
    tagline: 'Hold the line. Clear every wave.',
    description:
      'Endless waves of drones, weavers and tanks. Clear a wave to bank ' +
      'a bonus and face a harder one. Three ships. No timer. How deep can you go?',
    controls: 'Arrows / WASD — fly   •   Space — fire   •   P — pause',
    hint: 'Chain kills inside 4s to raise your combo multiplier.',
    color: '#22e6ff',
    colorDim: 'rgba(34, 230, 255, 0.55)',
    music: 'survival',
    /** Enemies per wave: base + slope * wave. */
    waveBase: 6,
    waveSlope: 2,
    waveCap: 34,
    spawnInterval: 0.9,
    spawnIntervalMin: 0.32,
    bossEvery: 5,          // a boss anchors every 5th wave
    scoreKey: 'survival',
  }),
  chase: Object.freeze({
    id: 'chase',
    key: '2',
    name: 'TIME-ATTACK CHASE',
    short: 'CHASE',
    tagline: 'Outrun the wall. Grab the clock.',
    description:
      'A 90-second sprint. A sweeper wall eats the arena from the left ' +
      'while coins and clock pickups spawn ahead. Grab time, dodge mines, ' +
      'and bank every coin before the buzzer.',
    controls: 'Arrows / WASD — fly   •   Space — fire   •   Grab clocks for +5s',
    hint: 'Coins are worth double in Chase — but the wall never slows down.',
    color: '#ffc233',
    colorDim: 'rgba(255, 194, 51, 0.55)',
    music: 'chase',
    durationSeconds: 90,
    clockBonusSeconds: 5,
    coinScoreMul: 2,
    sweeperStartX: -80,
    sweeperSpeed: 26,      // px/s, +2 per 10s survived
    sweeperAccel: 2,
    scoreKey: 'chase',
  }),
  boss: Object.freeze({
    id: 'boss',
    key: '3',
    name: 'BOSS RUSH',
    short: 'BOSS RUSH',
    tagline: 'Three vault guardians. No filler.',
    description:
      'Back-to-back guardian fights: HEXA the Weaver, BULWARK the Tank ' +
      'and NOVA the Storm. Each boss has its own bullet patterns and a ' +
      'minion stream. Beat all three to crack the vault.',
    controls: 'Arrows / WASD — fly   •   Space — fire   •   Watch the telegraphs',
    hint: 'Bosses telegraph every heavy attack — move on the flash, not the shot.',
    color: '#ff2bd6',
    colorDim: 'rgba(255, 43, 214, 0.55)',
    music: 'boss',
    bossCount: 3,
    healBetweenBosses: 1,  // +1 hp (up to max) between guardians
    scoreKey: 'boss',
  }),
});

/** Ordered mode list for the mode-select screen and keyboard 1/2/3. */
export const MODE_ORDER = Object.freeze(['survival', 'chase', 'boss']);

/** Default mode when nothing was played before. */
export const DEFAULT_MODE = 'survival';

/** Look a mode up by id, falling back to survival for bad input. */
export function modeById(id) {
  return MODES[id] || MODES[DEFAULT_MODE];
}

/** Look a mode up by its select-screen number key ('1' | '2' | '3'). */
export function modeByKey(key) {
  for (const id of MODE_ORDER) {
    if (MODES[id].key === key) return MODES[id];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Enemy families — the spawner (world.js) reads these tables; the renderer
// draws each family by its `shape`. Tuning lives here, not in spawn code.
// ---------------------------------------------------------------------------

export const ENEMY_TYPES = Object.freeze({
  drone: Object.freeze({
    id: 'drone', shape: 'dart', radius: 15, hp: 1, speed: 150,
    score: 100, coins: 2, fireCooldown: 0, bulletSpeed: 0,
    color: COLORS.enemyDrone,
    blurb: 'Fast chaser. Fragile. Comes straight at you.',
  }),
  weaver: Object.freeze({
    id: 'weaver', shape: 'tri', radius: 17, hp: 2, speed: 120,
    score: 150, coins: 2, fireCooldown: 2.4, bulletSpeed: 260,
    color: COLORS.enemyWeaver,
    blurb: 'Sine-wave drifter. Fires aimed shots while it weaves.',
  }),
  tank: Object.freeze({
    id: 'tank', shape: 'hex', radius: 26, hp: 6, speed: 55,
    score: 300, coins: 5, fireCooldown: 3.2, bulletSpeed: 220,
    color: COLORS.enemyTank,
    blurb: 'Slow armoured hexagon. Soaks fire, drops the most coins.',
  }),
  sniper: Object.freeze({
    id: 'sniper', shape: 'diamond', radius: 15, hp: 2, speed: 95,
    score: 250, coins: 3, fireCooldown: 2.8, bulletSpeed: 420,
    color: COLORS.enemySniper,
    blurb: 'Keeps its distance and fires fast aimed bolts. Telegraphs first.',
  }),
  mine: Object.freeze({
    id: 'mine', shape: 'mine', radius: 13, hp: 1, speed: 40,
    score: 80, coins: 1, fireCooldown: 0, bulletSpeed: 0,
    color: COLORS.enemyMine,
    blurb: 'Drifting mine. Shoot it from range — never ram it.',
  }),
  sweeper: Object.freeze({
    id: 'sweeper', shape: 'wall', radius: 22, hp: 999, speed: 0,
    score: 50, coins: 0, fireCooldown: 0, bulletSpeed: 0,
    color: COLORS.enemySweeper,
    blurb: 'The chase-mode wall. Indestructible. Do not touch it.',
  }),
  bossMinion: Object.freeze({
    id: 'bossMinion', shape: 'dart', radius: 12, hp: 1, speed: 190,
    score: 120, coins: 1, fireCooldown: 0, bulletSpeed: 0,
    color: COLORS.enemyDrone,
    blurb: 'Boss-spawned dart. Fast, fragile, endless while the boss lives.',
  }),
});

/**
 * Wave composition for survival mode. Each entry is a weight table the
 * spawner samples from; weights shift toward tougher families as the
 * wave number climbs. `boss: true` marks a boss-anchored wave.
 */
export function waveComposition(wave) {
  const t = Math.min(1, (wave - 1) / 10); // 0 at wave 1, 1 by wave 11
  const comp = { drone: 10, weaver: 2 + Math.round(6 * t), tank: Math.round(4 * t) };
  if (wave >= 3) comp.sniper = Math.round(4 * t);
  if (wave >= 2) comp.mine = Math.round(3 * t);
  if (wave % MODES.survival.bossEvery === 0) comp.boss = true;
  return comp;
}

/** How many enemies a survival wave spawns (before the boss, if any). */
export function waveEnemyCount(wave) {
  const m = MODES.survival;
  return Math.min(m.waveCap, m.waveBase + m.waveSlope * (wave - 1));
}

/** Spawn interval for a survival wave (seconds between spawns). */
export function waveSpawnInterval(wave) {
  const m = MODES.survival;
  return Math.max(m.spawnIntervalMin, m.spawnInterval - 0.05 * (wave - 1));
}

// ---------------------------------------------------------------------------
// Bosses — three guardians for Boss Rush (and every 5th survival wave).
// `patterns` are the attack names world.js cycles through; the renderer
// draws each boss by `shape` + `color` and sizes the HP bar from hp.
// ---------------------------------------------------------------------------

export const BOSSES = Object.freeze([
  Object.freeze({
    id: 'hexa', index: 0, name: 'HEXA', title: 'The Weaver',
    shape: 'hexa', radius: 58, hp: 120, speed: 70,
    color: '#ff2bd6', core: '#ffd6f6',
    patterns: ['ring', 'aimedFan', 'minions'],
    patternTime: 3.4,
    blurb: 'A spinning hex-core that fires rings of bolts and sheds darts.',
    intro: 'HEXA — THE WEAVER — has opened the vault door.',
  }),
  Object.freeze({
    id: 'bulwark', index: 1, name: 'BULWARK', title: 'The Tank',
    shape: 'bulwark', radius: 72, hp: 200, speed: 42,
    color: '#c084fc', core: '#ede9fe',
    patterns: ['spiral', 'charge', 'minions'],
    patternTime: 4.0,
    blurb: 'A slow armoured wall that spirals bullets and charges the player.',
    intro: 'BULWARK — THE TANK — is blocking the vault corridor.',
  }),
  Object.freeze({
    id: 'nova', index: 2, name: 'NOVA', title: 'The Storm',
    shape: 'nova', radius: 64, hp: 160, speed: 110,
    color: '#22e6ff', core: '#eafcff',
    patterns: ['spiral', 'ring', 'aimedFan', 'charge'],
    patternTime: 2.8,
    blurb: 'A storm-core that teleports, spirals and never sits still.',
    intro: 'NOVA — THE STORM — is the last guardian of the vault.',
  }),
]);

export function bossByIndex(i) {
  return BOSSES[Math.max(0, Math.min(BOSSES.length - 1, i | 0))];
}

// ---------------------------------------------------------------------------
// Power-ups, relics and coins — drops, shop stock and the vault economy.
// ---------------------------------------------------------------------------

export const POWERUPS = Object.freeze({
  shield: Object.freeze({
    id: 'shield', name: 'AEGIS SHIELD', color: '#7dd3fc', duration: 8,
    blurb: 'Blocks one hit. Lasts 8s or until it absorbs a blow.',
  }),
  rapid: Object.freeze({
    id: 'rapid', name: 'RAPID FIRE', color: '#fbbf24', duration: 10,
    blurb: 'Fire rate doubled for 10 seconds.',
  }),
  spread: Object.freeze({
    id: 'spread', name: 'TRIPLE SPREAD', color: '#f472b6', duration: 10,
    blurb: 'Three-way shots for 10 seconds.',
  }),
  magnet: Object.freeze({
    id: 'magnet', name: 'COIN MAGNET', color: '#4ade80', duration: 12,
    blurb: 'Coins fly to you from across the arena for 12 seconds.',
  }),
  heart: Object.freeze({
    id: 'heart', name: 'HULL PATCH', color: '#ff4d6d', duration: 0,
    blurb: 'Restores 1 hull point immediately (up to max).',
  }),
  clock: Object.freeze({
    id: 'clock', name: 'TIME CELL', color: '#e879f9', duration: 0,
    blurb: 'Chase mode only: +5 seconds on the clock.',
  }),
});

/** Drop chance (0..1) that a killed enemy leaves a power-up behind. */
export const POWERUP_DROP_CHANCE = 0.08;

/** Weighted power-up drop table (weights, not percents). */
export const POWERUP_TABLE = Object.freeze([
  ['shield', 3], ['rapid', 3], ['spread', 3], ['magnet', 2], ['heart', 2],
]);

export const RELICS = Object.freeze([
  Object.freeze({ id: 'volt-core', name: 'VOLT CORE', color: '#22e6ff',
    blurb: '+10% bullet speed, forever. Found in the vault depths.' }),
  Object.freeze({ id: 'star-chart', name: 'STAR CHART', color: '#ffc233',
    blurb: '+5% coin value, forever. The vault remembers its friends.' }),
  Object.freeze({ id: 'iron-plating', name: 'IRON PLATING', color: '#c084fc',
    blurb: '+1 max hull, forever. Bolted on between runs.' }),
  Object.freeze({ id: 'lucky-chip', name: 'LUCKY CHIP', color: '#4ade80',
    blurb: '+5% power-up drop chance, forever. It hums when you win.' }),
  Object.freeze({ id: 'echo-lens', name: 'ECHO LENS', color: '#ff2bd6',
    blurb: 'Combo window +1s, forever. Time stretches a little thinner.' }),
]);

/** Relic drop chance per boss kill (0..1). One relic per boss, in order. */
export const RELIC_DROP_CHANCE = 0.5;

// ---------------------------------------------------------------------------
// Upgrades — the shop (screens.js) sells these for banked coins. Costs
// rise per level; `apply` is documented here, implemented in world.js so
// the shop and the run share one source of truth for what a level does.
// ---------------------------------------------------------------------------

export const UPGRADES = Object.freeze([
  Object.freeze({
    id: 'fire-rate', name: 'OVERDRIVE TRIGGER', icon: 'F', maxLevel: 5,
    costs: [250, 500, 900, 1500, 2400],
    blurb: 'Fire cooldown −8% per level. Hold the trigger, own the sky.',
    effect: 'fireCooldown × 0.92 per level',
  }),
  Object.freeze({
    id: 'hull', name: 'REINFORCED HULL', icon: 'H', maxLevel: 3,
    costs: [400, 900, 1800],
    blurb: '+1 max hull per level. More room for mistakes.',
    effect: 'maxHp +1 per level',
  }),
  Object.freeze({
    id: 'magnet', name: 'TRACTOR ARRAY', icon: 'M', maxLevel: 4,
    costs: [200, 450, 800, 1300],
    blurb: 'Coin magnet radius +60px per level. Coins come to you.',
    effect: 'magnetRadius +60 per level',
  }),
  Object.freeze({
    id: 'coin-value', name: 'GILDED ROUNDS', icon: 'C', maxLevel: 4,
    costs: [300, 650, 1100, 1800],
    blurb: 'Coins worth +15% per level. The vault pays better.',
    effect: 'coin value × 1.15 per level',
  }),
  Object.freeze({
    id: 'combo', name: 'FLOW STATE', icon: 'X', maxLevel: 3,
    costs: [350, 750, 1400],
    blurb: 'Combo window +0.75s per level. Keep the chain alive longer.',
    effect: 'combo window +0.75s per level',
  }),
  Object.freeze({
    id: 'shield-start', name: 'AEGIS START', icon: 'S', maxLevel: 2,
    costs: [600, 1400],
    blurb: 'Begin every run with a shield (level 2: shield + rapid fire).',
    effect: 'start-of-run shield',
  }),
]);

export function upgradeById(id) {
  return UPGRADES.find((u) => u.id === id) || null;
}

/** Cost of the NEXT level of an upgrade, or null when maxed. */
export function upgradeCost(id, level) {
  const u = upgradeById(id);
  if (!u) return null;
  if (level >= u.maxLevel) return null;
  return u.costs[level] || null;
}

// ---------------------------------------------------------------------------
// HUD layout — pixel positions inside the 1280x720 field. The renderer
// reads these so the score, lives, wave and combo bar never drift apart.
// ---------------------------------------------------------------------------

export const HUD = Object.freeze({
  scoreX: 640, scoreY: 44, scoreSize: 34,
  scoreLabelY: 18, scoreLabelSize: 11,
  livesX: 24, livesY: 26, livesSize: 15, livesGap: 26,
  livesLabel: 'SHIPS',
  waveX: 1256, waveY: 30, waveSize: 20,
  waveLabelY: 52, waveLabelSize: 11,
  modeX: 24, modeY: 700, modeSize: 13,
  coinsX: 1256, coinsY: 700, coinsSize: 15,
  comboX: 640, comboY: 66, comboW: 220, comboH: 8,
  comboLabelY: 88, comboLabelSize: 11,
  bossBarX: 340, bossBarY: 92, bossBarW: 600, bossBarH: 12,
  bossNameY: 84, bossNameSize: 13,
  timerX: 640, timerY: 96, timerSize: 26,
  margin: 24,
  safeTop: 110,   // gameplay keeps clear of the HUD band
  safeBottom: 40,
});

// ---------------------------------------------------------------------------
// Difficulty scaling — pure functions of wave / elapsed time so the world
// step stays a thin reader of these tables.
// ---------------------------------------------------------------------------

/** Enemy hp multiplier for a survival wave (tanks scale hardest). */
export function waveHpMul(wave) {
  return 1 + 0.12 * (wave - 1);
}

/** Enemy speed multiplier for a survival wave (caps so it stays fair). */
export function waveSpeedMul(wave) {
  return Math.min(1.6, 1 + 0.03 * (wave - 1));
}

/** Chase-mode sweeper speed at `elapsed` seconds into the run. */
export function sweeperSpeedAt(elapsed) {
  const m = MODES.chase;
  return m.sweeperSpeed + m.sweeperAccel * Math.floor(elapsed / 10);
}

/** Score multiplier from the current combo chain (1.0 .. COMBO_MAX_MULT). */
export function comboMultiplier(chain) {
  if (chain <= 1) return 1;
  return Math.min(COMBO_MAX_MULT, 1 + (chain - 1) * COMBO_STEP_MULT);
}

// ---------------------------------------------------------------------------
// Shot staging (?shot=start|play|boss|end&seed=N) — used by main.js and
// shots.js so screenshots are deterministic renders of the real game.
// ---------------------------------------------------------------------------

export const SHOT_NAMES = Object.freeze(['start', 'play', 'boss', 'end']);
export const SHOT_QUERIES = Object.freeze({
  start: '?shot=start&seed=1',
  play: '?shot=play&seed=1',
  boss: '?shot=boss&seed=1',
  end: '?shot=end&seed=1',
});

/** Default seed when ?seed= is absent or invalid. */
export const DEFAULT_SEED = 1;

/** How many frames main.js paints before declaring a shot ready. */
export const SHOT_READY_PAINTS = 2;

/** Simulated play time (seconds) the play shot advances before capture. */
export const SHOT_PLAY_SECONDS = 6;

/** Simulated play time (seconds) the boss shot advances before capture. */
export const SHOT_BOSS_SECONDS = 4;

/** Simulated play time (seconds) the end shot advances before capture. */
export const SHOT_END_SECONDS = 12;

// ---------------------------------------------------------------------------
// Misc tuning the world step reads
// ---------------------------------------------------------------------------

/** Seconds a floating score text lives before fading. */
export const TEXT_LIFETIME = 0.9;

/** Particles spawned per explosion, by size class. */
export const PARTICLES = Object.freeze({ small: 10, medium: 18, large: 30, boss: 60 });

/** Screen-shake magnitude (px) for hit / explosion / boss events. */
export const SHAKE = Object.freeze({ hit: 4, explosion: 9, bossHit: 3, bossDie: 16, waveClear: 5 });

/** How long (seconds) the boss warning banner flashes before the fight. */
export const BOSS_WARNING_SECONDS = 2.2;

/** Grace: enemies never spawn inside this radius of the player. */
export const SPAWN_SAFE_RADIUS = 180;

/** Player bullets despawn past the field edge by this margin. */
export const DESPAWN_MARGIN = 60;

// ---------------------------------------------------------------------------
// Tips — rotating advice shown on the title screen and the game-over
// screen. Written as plain strings so the overlay can pick by index.
// ---------------------------------------------------------------------------

export const TIPS = Object.freeze([
  'Chain kills inside 4 seconds to raise your combo multiplier — up to x8.',
  'Tanks drop the most coins. Focus them first when the wave gets thick.',
  'A shield blocks exactly one hit. Grab it before a boss, not after.',
  'Coins fly to you inside your magnet radius. Tractor Array makes it huge.',
  'The sweeper wall in Chase mode never slows down. Grab clocks, not risks.',
  'Bosses telegraph every heavy attack with a contracting ring. Move on the ring.',
  'Mines drift. Shoot them from range — ramming one costs a whole ship.',
  'Your combo bar drains in real time. One kill resets the clock.',
  'Snipers keep their distance and fire fast bolts. Close the gap or break line.',
  'Bank coins between runs in the vault shop — upgrades persist forever.',
  'The first upgrade costs 250 coins: about one good survival wave.',
  'Hold fire. Autofire is free, and your bullets never run out.',
  'Weavers sine-wave across the field. Lead your shots where they will be.',
  'A boss below 30% health enrages — faster patterns, hotter bullets.',
  'Press M any time to mute. The music remembers your choice next run.',
]);

// ---------------------------------------------------------------------------
// Achievements — checked by main.js after each run; stored as relic-like
// string ids in localStorage (see storage.js readRelics/addRelic for
// the collection pattern). `test` is documented here; the check itself
// lives in main.js so achievements can read the full run summary.
// ---------------------------------------------------------------------------

export const ACHIEVEMENTS = Object.freeze([
  Object.freeze({ id: 'first-blood', name: 'FIRST BLOOD', blurb: 'Score your first kill.', test: 'kills>=1' }),
  Object.freeze({ id: 'wave-5', name: 'WAVE FIVE', blurb: 'Clear wave 5 in Survival.', test: 'survivalWave>=5' }),
  Object.freeze({ id: 'wave-10', name: 'DOUBLE DIGITS', blurb: 'Clear wave 10 in Survival.', test: 'survivalWave>=10' }),
  Object.freeze({ id: 'wave-20', name: 'TWENTY DEEP', blurb: 'Clear wave 20 in Survival.', test: 'survivalWave>=20' }),
  Object.freeze({ id: 'wave-30', name: 'THIRTY STRONG', blurb: 'Clear wave 30 in Survival.', test: 'survivalWave>=30' }),
  Object.freeze({ id: 'combo-20', name: 'FLOW STATE', blurb: 'Reach a x20 combo multiplier.', test: 'maxCombo>=20' }),
  Object.freeze({ id: 'score-250k', name: 'QUARTER MILLION', blurb: 'Score 250,000 in a single run.', test: 'score>=250000' }),
  Object.freeze({ id: 'combo-8', name: 'MAXIMUM FLOW', blurb: 'Reach a x8 combo multiplier.', test: 'maxCombo>=8' }),
  Object.freeze({ id: 'coin-1000', name: 'COIN MAGNET', blurb: 'Bank 1,000 coins in one run.', test: 'runCoins>=1000' }),
  Object.freeze({ id: 'boss-1', name: 'GUARDIAN DOWN', blurb: 'Defeat HEXA, the first guardian.', test: 'bossesDown>=1' }),
  Object.freeze({ id: 'boss-3', name: 'VAULT CRACKED', blurb: 'Defeat all three guardians in Boss Rush.', test: 'bossesDown>=3' }),
  Object.freeze({ id: 'chase-60', name: 'MINUTE MAN', blurb: 'Survive 60 seconds in Chase mode.', test: 'chaseTime>=60' }),
  Object.freeze({ id: 'score-100k', name: 'SIX FIGURES', blurb: 'Score 100,000 in a single run.', test: 'score>=100000' }),
  Object.freeze({ id: 'no-hit-wave', name: 'UNTOUCHABLE', blurb: 'Clear a wave without taking a hit.', test: 'flawlessWave' }),
]);

// ---------------------------------------------------------------------------
// Scoring reference — how points add up, for the help screen.
// ---------------------------------------------------------------------------

export const SCORING_ROWS = Object.freeze([
  Object.freeze({ what: 'Drone kill', points: '100' }),
  Object.freeze({ what: 'Weaver kill', points: '150' }),
  Object.freeze({ what: 'Sniper kill', points: '250' }),
  Object.freeze({ what: 'Tank kill', points: '300' }),
  Object.freeze({ what: 'Mine kill', points: '80' }),
  Object.freeze({ what: 'Boss minion kill', points: '120' }),
  Object.freeze({ what: 'Boss kill', points: '5,000 + 2,500 bonus' }),
  Object.freeze({ what: 'Coin pickup', points: '25 (x2 in Chase)' }),
  Object.freeze({ what: 'Wave clear bonus', points: '500 + 100 per wave' }),
  Object.freeze({ what: 'Combo multiplier', points: 'x1.0 – x8.0 on kills' }),
]);

// ---------------------------------------------------------------------------
// Mode intro lines — spoken (as banner text) when a run starts.
// ---------------------------------------------------------------------------

export const MODE_INTROS = Object.freeze({
  survival: Object.freeze({ title: 'WAVE 1', sub: 'Hold the line. Clear every wave.' }),
  chase: Object.freeze({ title: '90 SECONDS', sub: 'Outrun the wall. Grab the clock.' }),
  boss: Object.freeze({ title: 'HEXA AWAKENS', sub: 'Three guardians stand between you and the vault.' }),
});

// ---------------------------------------------------------------------------
// Wave schedule — explicit survival compositions for waves 1-20.
// waveComposition() (above) interpolates for any wave; this table is the
// hand-tuned spine it is checked against, and the help screen quotes it.
// Each entry: { drone, weaver, tank, sniper, mine, boss } counts.
// Beyond wave 20 the generator extrapolates: +2 drones, +1 weaver per
// wave, a tank every other wave, boss every 5th — the table documents it.
// ---------------------------------------------------------------------------

export const WAVE_SCHEDULE = Object.freeze([
  Object.freeze({ wave: 1, drone: 6, weaver: 0, tank: 0, sniper: 0, mine: 0, boss: false, note: 'Learn to fly. Drones only, slow spawns.' }),
  Object.freeze({ wave: 2, drone: 8, weaver: 2, tank: 0, sniper: 0, mine: 2, boss: false, note: 'Weavers arrive, sine-wave drift. Mines drift in.' }),
  Object.freeze({ wave: 3, drone: 9, weaver: 3, tank: 1, sniper: 2, mine: 2, boss: false, note: 'First tank, first snipers. Focus the tank.' }),
  Object.freeze({ wave: 4, drone: 10, weaver: 4, tank: 1, sniper: 2, mine: 3, boss: false, note: 'Pressure rises. Save a shield for the boss wave.' }),
  Object.freeze({ wave: 5, drone: 8, weaver: 4, tank: 2, sniper: 3, mine: 3, boss: true, note: 'HEXA — the first guardian. Rings of bolts, darts.' }),
  Object.freeze({ wave: 6, drone: 12, weaver: 5, tank: 2, sniper: 3, mine: 3, boss: false, note: 'Post-boss breather — still no free lunch.' }),
  Object.freeze({ wave: 7, drone: 13, weaver: 6, tank: 2, sniper: 4, mine: 4, boss: false, note: 'Snipers pair up. Break line or close fast.' }),
  Object.freeze({ wave: 8, drone: 14, weaver: 6, tank: 3, sniper: 4, mine: 4, boss: false, note: 'Tanks anchor the field. Kite them, do not tank them.' }),
  Object.freeze({ wave: 9, drone: 15, weaver: 7, tank: 3, sniper: 5, mine: 5, boss: false, note: 'The calm before BULWARK. Bank coins, buy upgrades.' }),
  Object.freeze({ wave: 10, drone: 10, weaver: 6, tank: 4, sniper: 4, mine: 4, boss: true, note: 'BULWARK — the tank guardian. Spiral fire, charges.' }),
  Object.freeze({ wave: 11, drone: 16, weaver: 8, tank: 3, sniper: 5, mine: 5, boss: false, note: 'Double digits. Spawn interval tightens.' }),
  Object.freeze({ wave: 12, drone: 17, weaver: 8, tank: 4, sniper: 6, mine: 5, boss: false, note: 'Minefields get dense. Shoot from range.' }),
  Object.freeze({ wave: 13, drone: 18, weaver: 9, tank: 4, sniper: 6, mine: 6, boss: false, note: 'Weaver packs. Lead your shots.' }),
  Object.freeze({ wave: 14, drone: 19, weaver: 9, tank: 5, sniper: 6, mine: 6, boss: false, note: 'Everything at once. Prioritise: sniper, tank, drone.' }),
  Object.freeze({ wave: 15, drone: 12, weaver: 8, tank: 5, sniper: 5, mine: 5, boss: true, note: 'NOVA — the storm guardian. Teleports, spirals, never still.' }),
  Object.freeze({ wave: 16, drone: 20, weaver: 10, tank: 5, sniper: 7, mine: 6, boss: false, note: 'Past the guardians, the vault pushes back harder.' }),
  Object.freeze({ wave: 17, drone: 21, weaver: 10, tank: 6, sniper: 7, mine: 7, boss: false, note: 'Endurance test. Combos pay for mistakes now.' }),
  Object.freeze({ wave: 18, drone: 22, weaver: 11, tank: 6, sniper: 8, mine: 7, boss: false, note: 'Spawn interval at its floor. Breathe between waves.' }),
  Object.freeze({ wave: 19, drone: 23, weaver: 11, tank: 6, sniper: 8, mine: 8, boss: false, note: 'One wave from the cycle repeating. Hold the line.' }),
  Object.freeze({ wave: 20, drone: 14, weaver: 10, tank: 7, sniper: 6, mine: 6, boss: true, note: 'HEXA returns, angrier. The vault cycle begins again.' }),
]);

/** Look up a wave's hand-tuned composition (null beyond wave 20). */
export function waveSchedule(wave) {
  return WAVE_SCHEDULE.find((w) => w.wave === wave) || null;
}

/** Total enemies in a scheduled wave (boss excluded — it is extra). */
export function waveScheduleCount(wave) {
  const s = waveSchedule(wave);
  if (!s) return waveEnemyCount(wave);
  return s.drone + s.weaver + s.tank + s.sniper + s.mine;
}

// ---------------------------------------------------------------------------
// Difficulty presets — the settings screen can offer these later; today
// the game ships on STANDARD and the table documents the levers.
// ---------------------------------------------------------------------------

export const DIFFICULTY = Object.freeze({
  standard: Object.freeze({
    id: 'standard', name: 'STANDARD', enemyHpMul: 1, enemySpeedMul: 1,
    playerDamageMul: 1, coinMul: 1, blurb: 'The intended game. Three ships, fair odds.',
  }),
  rookie: Object.freeze({
    id: 'rookie', name: 'ROOKIE', enemyHpMul: 0.8, enemySpeedMul: 0.85,
    playerDamageMul: 1.25, coinMul: 1, blurb: 'Gentler enemies, tougher ship. Learn the ropes.',
  }),
  veteran: Object.freeze({
    id: 'veteran', name: 'VETERAN', enemyHpMul: 1.3, enemySpeedMul: 1.15,
    playerDamageMul: 0.85, coinMul: 1.25, blurb: 'Meaner vault, richer payout. For repeat runners.',
  }),
});

// ---------------------------------------------------------------------------
// Chase-mode pickup tables — what spawns ahead of the player while the
// wall advances. Weights shift as the run goes on: clocks get rarer
// (the tension is the point), mines get denser.
// ---------------------------------------------------------------------------

export const CHASE_PICKUPS = Object.freeze({
  /** Spawn weights for a pickup slot (early run, < 30s elapsed). */
  early: Object.freeze([
    ['coin', 10], ['coinLine', 4], ['clock', 3], ['mine', 2], ['heart', 1],
  ]),
  /** Spawn weights mid-run (30–60s elapsed). */
  mid: Object.freeze([
    ['coin', 9], ['coinLine', 4], ['clock', 2], ['mine', 4], ['heart', 1],
  ]),
  /** Spawn weights late (60s+ elapsed — the wall is close). */
  late: Object.freeze([
    ['coin', 8], ['coinLine', 3], ['clock', 1], ['mine', 6], ['heart', 1],
  ]),
});

/** Which chase pickup table applies at `elapsed` seconds. */
export function chasePickupTable(elapsed) {
  if (elapsed < 30) return CHASE_PICKUPS.early;
  if (elapsed < 60) return CHASE_PICKUPS.mid;
  return CHASE_PICKUPS.late;
}

/** Coins in a chase coin-line pickup (a short arc of coins). */
export const CHASE_COIN_LINE = 5;

// ---------------------------------------------------------------------------
// Economy notes — the numbers the shop and the vault are tuned around.
// A survival wave pays ~150–300 coins; chase pays ~200–400 (double
// score, same coins); a boss pays 40 coins + a relic roll. The first
// upgrade (250) lands after one good wave; a full build costs ~15,000
// banked coins, i.e. a committed week of runs — the vault is a slow
// burn by design, not a pay-to-win shortcut (there is no payment).
// ---------------------------------------------------------------------------

export const ECONOMY = Object.freeze({
  coinsPerWave: [150, 300],
  coinsPerChaseRun: [200, 400],
  coinsPerBoss: 40,
  firstUpgradeCost: 250,
  fullBuildCost: 15000,
  relicValueNote: 'Relics are permanent, free, and drop only from bosses.',
});

// ---------------------------------------------------------------------------
// Off-screen indicator tuning (render.js reads these).
// ---------------------------------------------------------------------------

export const INDICATORS = Object.freeze({
  margin: 26,
  topClearance: 90, // keep clear of the HUD band
  pulseSpeed: 8,
  size: 14,
});

// ---------------------------------------------------------------------------
// Credits + version — shown on the title overlay (screens.js) and in
// the dossier. All art, music and code are original to this entry;
// no third-party assets are used anywhere in the game.
// ---------------------------------------------------------------------------

export const GAME_VERSION = '1.0.0';
export const GAME_TITLE = 'Neon Vault Arcade';
export const GAME_TAGLINE = 'One ship. One vault. Endless neon.';

export const CREDITS = Object.freeze([
  Object.freeze({ role: 'Game design', name: 'Neon Vault Arcade team' }),
  Object.freeze({ role: 'Core engine', name: 'Builder A — config, input, audio, render, storage, boot' }),
  Object.freeze({ role: 'World simulation', name: 'Builder B — spawns, waves, bosses, collisions' }),
  Object.freeze({ role: 'Screens & shots', name: 'Builder C — overlays, shop, help, staging' }),
  Object.freeze({ role: 'Music', name: 'Original WebAudio sequencer patterns (A minor / D minor / E phrygian)' }),
  Object.freeze({ role: 'Art', name: 'All visuals drawn in canvas code — no image assets' }),
]);

// ---------------------------------------------------------------------------
// Daily seed — the same calendar day always yields the same seed, so a
// "daily run" is comparable between players. Seed = hash of the date
// string; the world uses it exactly like any other seed.
// ---------------------------------------------------------------------------

/** Seed string for a given date (YYYY-MM-DD, defaults to today). */
export function dailySeedString(dateISO) {
  const d = dateISO || new Date().toISOString().slice(0, 10);
  return 'neon-vault-daily-' + d;
}

/** Numeric daily seed for a given date. */
export function dailySeed(dateISO) {
  return hashSeed(dailySeedString(dateISO));
}

// ---------------------------------------------------------------------------
// Mode-select card copy — the exact strings the mode cards show.
// (Kept in config so the overlay and the help screen agree.)
// ---------------------------------------------------------------------------

export const MODE_CARD_COPY = Object.freeze({
  survival: Object.freeze({
    headline: 'ENDLESS WAVES',
    bullets: ['Clear every wave', 'Boss every 5 waves', 'Three ships, no timer'],
  }),
  chase: Object.freeze({
    headline: '90-SECOND SPRINT',
    bullets: ['Outrun the sweeper wall', 'Clocks add +5 seconds', 'Coins score double'],
  }),
  boss: Object.freeze({
    headline: 'THREE GUARDIANS',
    bullets: ['HEXA, BULWARK, NOVA', 'No filler — boss after boss', 'Relic roll per guardian'],
  }),
});

// ---------------------------------------------------------------------------
// Victory + pause copy — the exact words the overlays show when a run
// ends in triumph (all three guardians down) or pauses mid-flight.
// ---------------------------------------------------------------------------

export const VICTORY_COPY = Object.freeze({
  title: 'VAULT CRACKED',
  sub: 'All three guardians down. The vault is yours, Runner.',
  body: 'HEXA, BULWARK and NOVA are scrap. The neon vault opens for you — ' +
    'and only for you. Bank the coins, buy the upgrades, and come back ' +
    'for a faster clear.',
});

export const PAUSE_COPY = Object.freeze({
  title: 'PAUSED',
  lines: Object.freeze([
    'P / Esc — resume',
    'H — help',
    'S — vault shop',
    'R — restart this mode',
    'Q — quit to title (forfeits the run)',
    'M — mute',
  ]),
});

export const BOSS_INTRO_COPY = Object.freeze({
  hexa: Object.freeze({
    title: 'HEXA — THE WEAVER',
    sub: 'Rings of bolts. Darts in the dark. Keep moving.',
  }),
  bulwark: Object.freeze({
    title: 'BULWARK — THE TANK',
    sub: 'Spiral fire and a charging wall. Do not stand still.',
  }),
  nova: Object.freeze({
    title: 'NOVA — THE STORM',
    sub: 'It teleports. It spirals. It never sits still.',
  }),
});

// ---------------------------------------------------------------------------
// Save migration — if a future version changes a record's shape, the
// migration table below upgrades old saves in place. Version 1 is the
// launch shape; the function is a no-op today and exists so the first
// real migration has a home (and a test path) instead of an ad-hoc fix.
// ---------------------------------------------------------------------------

export const SAVE_VERSION = 1;

/** Migrate a parsed save-data object to the current shape (in place). */
export function migrateSaveData(data) {
  if (!data || typeof data !== 'object') return data;
  if (data.version == null) data.version = 0;
  if (data.version === 0) {
    // v0 → v1: scores were a flat array; split them per mode.
    if (Array.isArray(data.scores)) {
      const flat = data.scores;
      data.scores = { survival: flat, chase: [], boss: [], total: flat };
    }
    data.version = 1;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Bestiary — one entry per enemy family and boss, for the help screen.
// `tactics` is the one line a new player actually needs.
// ---------------------------------------------------------------------------

export const BESTIARY = Object.freeze([
  Object.freeze({ id: 'drone', name: 'DRONE', color: '#ff5d7a', hp: 1, score: 100,
    behaviour: 'Flies straight at you. Fast, fragile, always in groups.',
    tactics: 'One bullet each. Do not let them herd you into a corner.' }),
  Object.freeze({ id: 'weaver', name: 'WEAVER', color: '#ff9f1c', hp: 2, score: 150,
    behaviour: 'Sine-wave drift while firing aimed shots.',
    tactics: 'Lead your shots where it will be, not where it is.' }),
  Object.freeze({ id: 'tank', name: 'TANK', color: '#c084fc', hp: 6, score: 300,
    behaviour: 'Slow armoured hexagon. Soaks fire, drops the most coins.',
    tactics: 'Focus it first when the wave gets thick — it pays 5 coins.' }),
  Object.freeze({ id: 'sniper', name: 'SNIPER', color: '#f472b6', hp: 2, score: 250,
    behaviour: 'Keeps its distance and fires fast aimed bolts.',
    tactics: 'Close the gap quickly or break line behind the grid.' }),
  Object.freeze({ id: 'mine', name: 'MINE', color: '#facc15', hp: 1, score: 80,
    behaviour: 'Drifts slowly. Explodes on contact.',
    tactics: 'Shoot from range. Never ram one — it costs a whole ship.' }),
  Object.freeze({ id: 'sweeper', name: 'SWEEPER WALL', color: '#fb7185', hp: '∞', score: 0,
    behaviour: 'The chase-mode wall. Indestructible, always advancing.',
    tactics: 'Keep right, grab clocks, and never look back.' }),
  Object.freeze({ id: 'hexa', name: 'HEXA — THE WEAVER', color: '#ff2bd6', hp: 120, score: 5000,
    behaviour: 'Spinning hex-core. Ring bursts, aimed fans, dart sheds.',
    tactics: 'Orbit at mid-range; dive in only between rings.' }),
  Object.freeze({ id: 'bulwark', name: 'BULWARK — THE TANK', color: '#c084fc', hp: 200, score: 5000,
    behaviour: 'Armoured octagon. Spiral fire and a telegraphed charge.',
    tactics: 'Sidestep the charge on the ring flash, then punish.' }),
  Object.freeze({ id: 'nova', name: 'NOVA — THE STORM', color: '#22e6ff', hp: 160, score: 5000,
    behaviour: 'Storm star. Teleports, spirals, never sits still.',
    tactics: 'Watch the telegraph ring — the next burst starts there.' }),
]);

// ---------------------------------------------------------------------------
// Milestones — thresholds main.js watches during a run and celebrates
// with a banner line + a sound. `kind` selects the check: 'combo' reads
// the chain length, 'score' the run score, 'wave' the wave number.
// ---------------------------------------------------------------------------

export const MILESTONES = Object.freeze([
  Object.freeze({ kind: 'combo', at: 4, text: 'COMBO x4 — FLOWING', sound: 'combo' }),
  Object.freeze({ kind: 'combo', at: 8, text: 'COMBO x8 — MAXIMUM FLOW', sound: 'combo' }),
  Object.freeze({ kind: 'score', at: 10000, text: '10,000 POINTS', sound: 'fanfare' }),
  Object.freeze({ kind: 'score', at: 50000, text: '50,000 POINTS', sound: 'fanfare' }),
  Object.freeze({ kind: 'score', at: 100000, text: '100,000 POINTS — SIX FIGURES', sound: 'fanfare' }),
  Object.freeze({ kind: 'wave', at: 5, text: 'WAVE 5 — HALFWAY TO DOUBLE DIGITS', sound: 'waveClear' }),
  Object.freeze({ kind: 'wave', at: 10, text: 'WAVE 10 — DOUBLE DIGITS', sound: 'waveClear' }),
]);
