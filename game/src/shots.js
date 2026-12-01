// shots.js — deterministic screenshot scenes for NEON VAULT ARCADE.
//
// Each scene plays the real rules forward from a fresh world, steered by a small
// autopilot, so the captured frame is what a short real game looks like — and the
// same seed always produces the same frame. This mirrors the pattern of the kit
// starter's shots.js (look ahead, keep clear of danger, chase the nearest coin),
// rewritten here for a free-moving ship in a 1280x720 arena instead of a paddle.
//
// Scenes (name -> what the frame shows):
//   'start' — the title screen after 5 seconds of attract mode.
//   'play'  — 26 seconds of Wave Survival, autopilot dodging and chasing coins,
//             keeping its lives. The frame is mid-action: enemies, bullets, coins.
//   'boss'  — Boss Rush, fast-forwarded until the first guardian is at ~50% HP,
//             with its bullet patterns and particles on screen.
//   'end'   — game over: the same survival autopilot with a short look-ahead, so
//             it gets caught out once the waves speed up, as a hurried player is.
//
// The autopilot works in the plane, not on a rail. Each step it scores nine
// candidate moves (eight directions plus holding still) by simulating the ship
// forward over a short horizon and pricing the danger at every sample: predicted
// enemy-bullet positions, predicted enemy positions, the boss, and the arena
// walls. The cheapest safe move wins; among safe moves it leans toward the
// nearest coin. Firing is always on and the aim point tracks the nearest enemy
// or boss, so the frame shows a ship that is actually fighting.
//
// The world API this relies on (owned by Builder A):
//   createWorld(random) -> world
//   world.reset(mode?)            — fresh state (attract/title when no mode)
//   world.startMode(mode)         — begin 'survival' | 'chase' | 'boss'
//   world.step(dt, input, attract) -> EVENT bitmask (EVENT_OVER = 2)
//   world.state                   — { screen, mode, score, lives, wave, coins,
//                                     combo, player{x,y,...}, enemies[], bullets[],
//                                     enemyBullets[], coinsArr[], bosses[],
//                                     gameOver, finalScore, time }
//   input                         — { direction(): {x,y}, firing: boolean,
//                                     aim: {x,y} }
// Unknown fields are tolerated: every accessor below falls back to a sane
// default, so a scene degrades to "a plausible frame" instead of throwing.

import { FIELD, SCREEN_TITLE, SCREEN_PLAY, SCREEN_OVER } from './config.js';
import { EVENT_OVER } from './world.js';
import { closeShop } from './shop.js';

// ---------------------------------------------------------------------------
// Timing constants.
// ---------------------------------------------------------------------------

/** Fixed step the world advances per simulation tick (60 Hz). */
const STEP = 1 / 60;
/** Autopilot re-plan granularity inside the look-ahead. */
const SAMPLE = 1 / 30;
/** Title attract time before the 'start' frame is taken. */
const START_SECONDS = 5;
/** Survival time before the 'play' frame is taken. */
const PLAY_SECONDS = 26;
const PLAY_CAP_SECONDS = 40;
/** Hard cap for the 'end' scene (a bad pilot still dies long before this). */
const END_LIMIT_SECONDS = 600;
/** Hard cap for the 'boss' fast-forward (the first guardian must be at half
 *  health well before this, or something is wrong with the world). */
const BOSS_LIMIT_SECONDS = 240;
/** Target HP fraction for the 'boss' frame. */
const BOSS_TARGET_HP = 0.5;

/**
 * How far ahead, in seconds, the autopilot checks each way it could move.
 * The play/boss pilot looks well ahead and keeps its lives; the end pilot
 * looks only a moment ahead, so it is caught out once the waves speed up.
 */
const HORIZON_PLAY = 0.7;
const HORIZON_BOSS = 0.9;
const HORIZON_END = 0;

// ---------------------------------------------------------------------------
// Arena / ship geometry (fallbacks when the world does not expose them).
// ---------------------------------------------------------------------------

const ARENA_W = (FIELD && FIELD.width) || 1280;
const ARENA_H = (FIELD && FIELD.height) || 720;
/** Fallback ship speed (px/s) if the world does not expose one. */
const SHIP_SPEED = 340;
/** Fallback ship radius (px) for collision pricing. */
const SHIP_RADIUS = 14;
/** Extra clearance the pilot keeps from a threat, in pixels. */
const MARGIN = 12;

// Nine candidate moves: hold still plus the eight compass directions.
const MOVES = [
  { x: 0, y: 0 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
];

// ---------------------------------------------------------------------------
// State accessors — defensive reads over the world state shape.
// ---------------------------------------------------------------------------

function playerOf(state) {
  return (state && state.player) || { x: ARENA_W / 2, y: ARENA_H - 120, vx: 0, vy: 0 };
}

function shipRadius(state) {
  const p = playerOf(state);
  if (typeof p.radius === 'number') return p.radius;
  if (typeof p.r === 'number') return p.r;
  if (typeof p.width === 'number') return p.width / 2;
  return SHIP_RADIUS;
}

function shipSpeed(state) {
  const p = playerOf(state);
  if (typeof p.speed === 'number') return p.speed;
  if (state && typeof state.playerSpeed === 'number') return state.playerSpeed;
  return SHIP_SPEED;
}

function enemyBulletsOf(state) {
  if (!state) return [];
  if (Array.isArray(state.enemyBullets)) return state.enemyBullets;
  if (Array.isArray(state.bullets)) return state.bullets.filter((b) => b && b.hostile);
  return [];
}

function enemiesOf(state) {
  if (!state) return [];
  return Array.isArray(state.enemies) ? state.enemies : [];
}

function bossesOf(state) {
  if (!state) return [];
  return Array.isArray(state.bosses) ? state.bosses : [];
}

function coinsOf(state) {
  if (!state) return [];
  if (Array.isArray(state.coinsArr)) return state.coinsArr;
  if (Array.isArray(state.coins)) return state.coins;
  return [];
}

function entRadius(ent, fallback) {
  if (!ent) return fallback;
  if (typeof ent.radius === 'number') return ent.radius;
  if (typeof ent.r === 'number') return ent.r;
  if (typeof ent.width === 'number') return ent.width / 2;
  return fallback;
}

function entVel(ent) {
  if (!ent) return { x: 0, y: 0 };
  return {
    x: typeof ent.vx === 'number' ? ent.vx : 0,
    y: typeof ent.vy === 'number' ? ent.vy : 0,
  };
}

/** Boss health as a 0..1 fraction, or null when no boss is present. */
function bossHpFraction(boss) {
  if (!boss) return null;
  if (typeof boss.hp === 'number' && typeof boss.maxHp === 'number' && boss.maxHp > 0) {
    return Math.max(0, boss.hp / boss.maxHp);
  }
  if (typeof boss.hp === 'number' && typeof boss.maxHealth === 'number' && boss.maxHealth > 0) {
    return Math.max(0, boss.hp / boss.maxHealth);
  }
  if (typeof boss.health === 'number' && typeof boss.maxHealth === 'number' && boss.maxHealth > 0) {
    return Math.max(0, boss.health / boss.maxHealth);
  }
  return null;
}

function dist(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

// ---------------------------------------------------------------------------
// Danger pricing — how bad is it to be at (x, y) at time t?
// ---------------------------------------------------------------------------

/**
 * Price of standing at (x, y) right now: the sum of every threat that is too
 * close, weighted so a near miss costs far more than a distant one. A collision
 * prices at +10000 (effectively "never do this"), a graze at a few hundred, a
 * comfortable gap at ~0. Walls are priced too, so the pilot does not pin
 * itself in a corner.
 */
function dangerAt(state, x, y, t) {
  const r = shipRadius(state);
  let cost = 0;

  // Walls: keep a soft margin inside the arena so the pilot never hugs an
  // edge it cannot escape from.
  const wall = 36;
  if (x < wall) cost += (wall - x) * 6;
  if (x > ARENA_W - wall) cost += (x - (ARENA_W - wall)) * 6;
  if (y < wall) cost += (wall - y) * 6;
  if (y > ARENA_H - wall) cost += (y - (ARENA_H - wall)) * 6;

  // Enemy bullets (predicted to time t).
  const bullets = enemyBulletsOf(state);
  for (let i = 0; i < bullets.length; i += 1) {
    const b = bullets[i];
    if (!b) continue;
    const v = entVel(b);
    const bx = b.x + v.x * t;
    const by = b.y + v.y * t;
    const br = entRadius(b, 5);
    const d = dist(x, y, bx, by) - (r + br + MARGIN);
    if (d < 0) cost += 10000 - d * 100;
    else if (d < 70) cost += (70 - d) * 14;
  }

  // Enemies (predicted to time t, weighted by size — a hunter costs more
  // than a drone because it steers toward the ship).
  const enemies = enemiesOf(state);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    if (!e || e.dead) continue;
    const v = entVel(e);
    const ex = e.x + v.x * t;
    const ey = e.y + v.y * t;
    const er = entRadius(e, 16);
    const d = dist(x, y, ex, ey) - (r + er + MARGIN);
    const weight = e.kind === 'hunter' || e.type === 'hunter' ? 1.6 : e.kind === 'weaver' || e.type === 'weaver' ? 1.3 : 1;
    if (d < 0) cost += 10000 * weight - d * 100;
    else if (d < 90) cost += (90 - d) * 10 * weight;
  }

  // Bosses: big, dangerous, and worth keeping a respectful distance from.
  const bosses = bossesOf(state);
  for (let i = 0; i < bosses.length; i += 1) {
    const b = bosses[i];
    if (!b || b.dead) continue;
    const v = entVel(b);
    const bx = b.x + v.x * t;
    const by = b.y + v.y * t;
    const br = entRadius(b, 60);
    const d = dist(x, y, bx, by) - (r + br + 24);
    if (d < 0) cost += 20000 - d * 100;
    else if (d < 160) cost += (160 - d) * 8;
  }

  return cost;
}

/**
 * Total price of moving in `move` for `horizon` seconds: the danger sampled
 * along the path, with near-term danger weighted more than far-term danger
 * (a bullet that hits in 0.1s matters more than one that might hit in 0.6s).
 * Infinity is never returned — a collision just prices astronomically — so
 * the pilot always has a "least bad" move even in a bullet hell.
 */
function moveCost(state, move, horizon) {
  const p = playerOf(state);
  const speed = shipSpeed(state);
  const len = Math.hypot(move.x, move.y) || 1;
  const dx = (move.x / len) * speed;
  const dy = (move.y / len) * speed;
  let cost = 0;
  let t = SAMPLE;
  let weight = 1;
  while (t <= horizon + 1e-9) {
    const x = Math.min(ARENA_W - shipRadius(state), Math.max(shipRadius(state), p.x + dx * t));
    const y = Math.min(ARENA_H - shipRadius(state), Math.max(shipRadius(state), p.y + dy * t));
    cost += dangerAt(state, x, y, t) * weight;
    weight *= 0.82;
    t += SAMPLE;
  }
  return cost;
}

/** Nearest coin to the ship, or null when the arena holds no coins. */
function nearestCoin(state) {
  const p = playerOf(state);
  const coins = coinsOf(state);
  let bestCoin = null;
  let bestDist = Infinity;
  for (let i = 0; i < coins.length; i += 1) {
    const c = coins[i];
    if (!c || c.dead || c.collected) continue;
    const d = dist(p.x, p.y, c.x, c.y);
    if (d < bestDist) {
      bestDist = d;
      bestCoin = c;
    }
  }
  return bestCoin;
}

/** Nearest shootable target (boss first, then nearest enemy), or null. */
function nearestTarget(state) {
  const p = playerOf(state);
  const bosses = bossesOf(state);
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < bosses.length; i += 1) {
    const b = bosses[i];
    if (!b || b.dead) continue;
    const d = dist(p.x, p.y, b.x, b.y);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  if (best) return best;
  const enemies = enemiesOf(state);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    if (!e || e.dead) continue;
    const d = dist(p.x, p.y, e.x, e.y);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best;
}

/**
 * Pick the autopilot's move for this step.
 *
 * 1. Price all nine moves over the horizon; keep the cheapest.
 * 2. Among moves whose price is within a small epsilon of the cheapest
 *    (i.e. "equally safe"), prefer the one that ends closest to the nearest
 *    coin — coins are score, time (in Chase) and shop currency.
 * 3. If every move is suicidal (bullet hell with no gap), the cheapest one
 *    is still the best bad option, so return it rather than freezing.
 */
function autopilotMove(state, horizon) {
  const p = playerOf(state);
  const speed = shipSpeed(state);
  const coin = nearestCoin(state);

  let bestMove = MOVES[0];
  let bestCost = Infinity;
  const costs = new Array(MOVES.length);
  for (let i = 0; i < MOVES.length; i += 1) {
    const c = moveCost(state, MOVES[i], horizon);
    costs[i] = c;
    if (c < bestCost) {
      bestCost = c;
      bestMove = MOVES[i];
    }
  }

  // Coin chase: only among moves that are (nearly) as safe as the best.
  if (coin) {
    const epsilon = Math.max(25, bestCost * 0.05);
    let chaseMove = null;
    let chaseDist = Infinity;
    for (let i = 0; i < MOVES.length; i += 1) {
      if (costs[i] > bestCost + epsilon) continue;
      const m = MOVES[i];
      const len = Math.hypot(m.x, m.y) || 1;
      const nx = Math.min(ARENA_W - shipRadius(state), Math.max(shipRadius(state), p.x + (m.x / len) * speed * horizon));
      const ny = Math.min(ARENA_H - shipRadius(state), Math.max(shipRadius(state), p.y + (m.y / len) * speed * horizon));
      const d = dist(nx, ny, coin.x, coin.y);
      if (d < chaseDist) {
        chaseDist = d;
        chaseMove = m;
      }
    }
    if (chaseMove) return chaseMove;
  }

  // No coins (or no safe coin move): drift gently toward the arena centre so
  // the ship does not camp a wall while it waits for the next wave.
  if (!coin && bestCost < 1000) {
    const cx = ARENA_W / 2;
    const cy = ARENA_H * 0.55;
    const dx = cx - p.x;
    const dy = cy - p.y;
    if (Math.hypot(dx, dy) > 60) {
      const len = Math.hypot(dx, dy);
      const want = { x: dx / len, y: dy / len };
      let drift = bestMove;
      let driftCost = bestCost;
      for (let i = 0; i < MOVES.length; i += 1) {
        if (costs[i] > bestCost + 25) continue;
        const m = MOVES[i];
        const dot = m.x * want.x + m.y * want.y;
        const cur = drift.x * want.x + drift.y * want.y;
        if (dot > cur + 0.01) {
          drift = m;
          driftCost = costs[i];
        }
      }
      if (driftCost <= bestCost + 25) return drift;
    }
  }

  return bestMove;
}

/** Build the step input for this tick: chosen move, firing on, aim at target. */
function autopilotInput(state, horizon, firing = true) {
  const move = autopilotMove(state, horizon);
  const target = nearestTarget(state);
  const p = playerOf(state);
  const aim = target ? { x: target.x, y: target.y } : { x: p.x, y: p.y - 200 };
  return {
    direction() {
      return { x: move.x, y: move.y };
    },
    firing,
    aim,
  };
}

// ---------------------------------------------------------------------------
// Scene runners.
// ---------------------------------------------------------------------------

/** Begin `mode` on a fresh world, tolerating either start API. */
function beginMode(world, mode) {
  if (typeof world.startMode === 'function') {
    world.reset();
    world.startMode(mode);
    return;
  }
  if (typeof world.reset === 'function') {
    world.reset(mode);
    return;
  }
  throw new Error('shots: world has neither startMode nor reset(mode)');
}

/** Current best score to show on an overlay (finalScore once over, else score). */
function shownBest(world) {
  const s = world.state || {};
  if (typeof s.finalScore === 'number' && s.finalScore > 0) return s.finalScore;
  return Number(s.score) || 0;
}

/** True when the world reports the run is over (event bit or state flag). */
function isOver(world, event) {
  if (event & EVENT_OVER) return true;
  const s = world.state || {};
  return s.gameOver === true || Number(s.lives) <= 0;
}

/** Step the world once with the autopilot; returns the event bitmask. */
function stepPilot(world, horizon, firing = true) {
  const event = world.step(STEP, autopilotInput(world.state, horizon, firing), false);
  // A cleared wave (or boss intermission) opens the shop and freezes the
  // world — a screenshot run must never stall there. Close it at once so
  // the next wave starts and the frame stays mid-action. Coordinator note
  // (integration): without this, 'play'/'end' staged a frozen shop frame.
  const s = world.state || {};
  if (s.shopOpen) {
    try { closeShop(s); } catch (err) { /* shop already closed */ }
    // closeShop leaves state.screen = 'shop', and stepWorld freezes any
    // screen but PLAY — restore PLAY so the next step actually resumes the
    // run (the sticky _shopOpened flag makes the world start the next wave).
    s.screen = SCREEN_PLAY;
  }
  return event;
}

/** 'start': 5 seconds of attract mode, then the title screen. */
function sceneStart(world) {
  world.reset();
  const steps = Math.round(START_SECONDS / STEP);
  for (let i = 0; i < steps; i += 1) {
    world.step(STEP, { direction: () => ({ x: 0, y: 0 }), firing: false, aim: { x: ARENA_W / 2, y: 0 } }, true);
  }
  return { screen: SCREEN_TITLE, best: 0 };
}

/**
 * 'play': Wave Survival with the long-horizon pilot. Stop mid-action, not
 * on a wave boundary: the loop runs until the field is busy (several live
 * enemies, bullets in the air, score on the board) or the time cap hits,
 * so the frame never shows the empty beat between waves. If the pilot does
 * die anyway, the game-over screen is the honest frame to return.
 * Coordinator note (integration): the old fixed 26 s run landed exactly on
 * a wave clear and staged an empty arena.
 */
function scenePlay(world) {
  beginMode(world, 'survival');
  const steps = Math.round(PLAY_CAP_SECONDS / STEP);
  let event = 0;
  for (let i = 0; i < steps; i += 1) {
    event = stepPilot(world, HORIZON_PLAY);
    if (isOver(world, event)) break;
    const s = world.state || {};
    const live = (s.enemies || []).length;
    const shots = (s.bullets || []).length;
    if (i > 5 * 60 && live >= 6 && shots >= 3 && (s.score || 0) > 0) break;
  }
  const over = isOver(world, event);
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: shownBest(world) };
}

/**
 * 'boss': Boss Rush, fast-forwarded until the first guardian is at ~50% HP.
 * The pilot keeps firing at the boss the whole time (aim tracks the nearest
 * boss) and dodges the bullet patterns, so by the time the HP bar is half
 * gone the screen is full of boss bullets, minions and particles — exactly
 * the frame a player remembers from a boss fight. Stops early if the boss
 * dies (a too-strong pilot) or the run ends; in either case the returned
 * frame is whatever the world honestly shows at that point.
 */
function sceneBoss(world) {
  beginMode(world, 'boss');
  const steps = Math.round(BOSS_LIMIT_SECONDS / STEP);
  let event = 0;
  let sawBoss = false;
  for (let i = 0; i < steps; i += 1) {
    event = stepPilot(world, HORIZON_BOSS);
    if (isOver(world, event)) break;
    const bosses = bossesOf(world.state);
    if (bosses.length > 0) {
      sawBoss = true;
      const frac = bossHpFraction(bosses[0]);
      if (frac !== null && frac <= BOSS_TARGET_HP) break;
      if (frac !== null && frac <= 0) break; // boss already dead — take the frame
    }
  }
  const over = isOver(world, event);
  // If no boss ever appeared (world shape changed), the play frame is still
  // an honest mid-run shot; never fake a boss that is not there.
  return {
    screen: over ? SCREEN_OVER : SCREEN_PLAY,
    best: shownBest(world),
    bossSeen: sawBoss,
  };
}

/**
 * 'end': Wave Survival with a blind pilot (horizon 0, NOT firing). It chases
 * coins and never dodges, so drifters and aimed shots catch it as the waves
 * speed up — exactly like a hurried player. The loop caps at 10 minutes so
 * a world that never kills the pilot cannot hang the screenshot run.
 * Coordinator note (integration): the old firing pilot cleared wave 1,
 * hit the shop, and staged a live play frame instead of a game over.
 */
function sceneEnd(world) {
  beginMode(world, 'survival');
  const steps = Math.round(END_LIMIT_SECONDS / STEP);
  let event = 0;
  for (let i = 0; i < steps; i += 1) {
    event = stepPilot(world, HORIZON_END, false);
    if (isOver(world, event)) break;
  }
  const over = isOver(world, event);
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: shownBest(world) };
}

// ---------------------------------------------------------------------------
// Public entry point.
// ---------------------------------------------------------------------------

/**
 * Set `world` to the named scene ('start', 'play', 'boss' or 'end'; any other
 * name behaves like 'start') and return the screen to draw over it plus the
 * best score to show on the overlay.
 *
 * The world is always re-created from scratch for the scene (reset, then the
 * mode is started), so scenes are independent of each other and of whatever
 * ran before them in the same page. Determinism comes from the world's own
 * seeded random source: the same seed in, the same frame out.
 */
export function stageShot(name, world) {
  if (!world || typeof world.step !== 'function' || !world.state) {
    throw new Error('shots: stageShot needs a world with step() and state');
  }
  let result;
  switch (name) {
    case 'play':
      result = scenePlay(world);
      break;
    case 'boss':
      result = sceneBoss(world);
      break;
    case 'end':
      result = sceneEnd(world);
      break;
    case 'start':
    default:
      result = sceneStart(world);
      break;
  }
  // Never hand main.js a world frozen in the shop: a wave can clear on the
  // scene's last step, and the frame loop would flip the staged play frame
  // to the shop overlay before the screenshot. Close it here; the next live
  // step resumes the following wave. Coordinator note (integration).
  const s = world.state || {};
  if (s.shopOpen) {
    try { closeShop(s); } catch (err) { /* shop already closed */ }
    s.screen = SCREEN_PLAY;
  }
  return result;
}

export { START_SECONDS, PLAY_SECONDS, END_LIMIT_SECONDS, BOSS_LIMIT_SECONDS, BOSS_TARGET_HP };

// ---------------------------------------------------------------------------
// Reporting wrapper — same staging, plus the numbers behind the frame.
// ---------------------------------------------------------------------------

/**
 * Stage a scene exactly like stageShot, and also report what happened on the
 * way there: how many steps ran, how many seconds that is, whether a boss
 * was ever seen, and the first boss's HP fraction at the end. main.js (or a
 * screenshot harness) can log this to prove the frame is what it claims to
 * be — a 'boss' frame with bossSeen false, or a 'play' frame that died on
 * step 3, is a staging failure, not a screenshot.
 *
 * The report is a superset of stageShot's return: { screen, best, steps,
 * seconds, bossSeen, bossHp, mode, score, wave, lives }.
 */
export function stageShotReport(name, world) {
  if (!world || typeof world.step !== 'function' || !world.state) {
    throw new Error('shots: stageShotReport needs a world with step() and state');
  }
  // Count steps by wrapping world.step for the duration of the staging.
  let steps = 0;
  const realStep = world.step.bind(world);
  world.step = function countedStep(dt, input, attract) {
    steps += 1;
    return realStep(dt, input, attract);
  };
  let result;
  try {
    result = stageShot(name, world);
  } finally {
    world.step = realStep;
  }
  const s = world.state || {};
  const bosses = bossesOf(s);
  const firstBoss = bosses.length > 0 ? bosses[0] : null;
  return {
    ...result,
    steps,
    seconds: +(steps * STEP).toFixed(2),
    bossSeen: firstBoss !== null || result.bossSeen === true,
    bossHp: bossHpFraction(firstBoss),
    mode: s.mode || (name === 'boss' ? 'boss' : name === 'start' ? null : 'survival'),
    score: Number(s.score) || 0,
    wave: Number(s.wave) || 0,
    lives: Number(s.lives) || 0,
  };
}

/** One-line human summary of a staged scene, for harness logs. */
export function describeScene(report) {
  const parts = [`scene=${report.screen}`, `best=${report.best}`, `steps=${report.steps}`, `seconds=${report.seconds}`];
  if (report.mode) parts.push(`mode=${report.mode}`);
  if (report.wave) parts.push(`wave=${report.wave}`);
  parts.push(`lives=${report.lives}`);
  if (report.bossSeen) parts.push(`bossHp=${report.bossHp === null ? 'n/a' : `${Math.round(report.bossHp * 100)}%`}`);
  return parts.join(' ');
}

/**
 * Sanity-check a world before staging: it must expose the state shape the
 * autopilot reads (player with x/y, the entity arrays). Returns a list of
 * problems (empty = usable). This never throws — a half-built world should
 * produce a readable report, not a crash in the screenshot harness.
 */
export function validateWorld(world) {
  const problems = [];
  if (!world) return ['no world object'];
  if (typeof world.step !== 'function') problems.push('world.step is not a function');
  if (typeof world.reset !== 'function') problems.push('world.reset is not a function');
  if (typeof world.startMode !== 'function' && typeof world.reset !== 'function') {
    problems.push('world has neither startMode nor reset(mode)');
  }
  const s = world.state;
  if (!s || typeof s !== 'object') {
    problems.push('world.state is missing');
    return problems;
  }
  const p = s.player;
  if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') {
    problems.push('state.player needs numeric x and y');
  }
  for (const key of ['enemies', 'enemyBullets', 'coinsArr', 'bosses']) {
    if (s[key] !== undefined && !Array.isArray(s[key])) problems.push(`state.${key} should be an array`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Whole-set harness — stage every scene in one pass.
// ---------------------------------------------------------------------------

/** The four scenes, in the order shots.json lists them. */
export const SHOT_NAMES = ['start', 'play', 'boss', 'end'];

/**
 * Stage every scene against `world` (which is reset per scene) and return
 * one report per scene, in SHOT_NAMES order. A screenshot harness calls
 * this once, draws each returned screen over the staged world, and captures
 * the frame — the report next to each capture is the proof the frame is
 * what its file name claims.
 *
 * The `draw` callback, when given, is called as draw(name, report) after
 * each scene is staged, while the world still holds that scene's state —
 * so the harness can render and capture inside the callback instead of
 * re-staging.
 */
export function stageAllShots(world, draw) {
  const reports = [];
  for (const name of SHOT_NAMES) {
    const report = stageShotReport(name, world);
    report.name = name;
    reports.push(report);
    if (typeof draw === 'function') draw(name, report);
  }
  return reports;
}

/**
 * Check a set of reports for staging failures: a 'boss' report with no
 * boss ever seen, a 'play' report that died, an 'end' report that never
 * died (a pilot that cannot be killed means the end frame is not a
 * game-over screen), or a 'start' report on the wrong screen. Returns a
 * list of problem strings; empty means the set is good to capture.
 */
export function validateShotReports(reports) {
  const problems = [];
  if (!Array.isArray(reports)) return ['reports is not an array'];
  const byName = {};
  for (const r of reports) {
    if (r && r.name) byName[r.name] = r;
  }
  const start = byName.start;
  if (start && start.screen !== SCREEN_TITLE) problems.push(`start: expected title screen, got ${start.screen}`);
  const play = byName.play;
  if (play && play.screen === SCREEN_OVER && play.steps < Math.round(PLAY_SECONDS / STEP) * 0.5) {
    problems.push(`play: pilot died after only ${play.steps} steps (${play.seconds}s) — the frame is a game over, not mid-action`);
  }
  const boss = byName.boss;
  if (boss) {
    if (!boss.bossSeen) problems.push('boss: no boss ever appeared during the fast-forward');
    else if (boss.bossHp !== null && boss.bossHp > BOSS_TARGET_HP + 0.05) {
      problems.push(`boss: fast-forward stopped at ${Math.round(boss.bossHp * 100)}% HP, above the ${Math.round(BOSS_TARGET_HP * 100)}% target`);
    }
  }
  const end = byName.end;
  if (end && end.screen !== SCREEN_OVER) {
    problems.push(`end: pilot survived the full ${END_LIMIT_SECONDS}s cap — the frame is not a game over`);
  }
  return problems;
}
