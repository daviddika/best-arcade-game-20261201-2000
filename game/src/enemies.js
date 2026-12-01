// ============================================================================
// NEON VAULT ARCADE — enemies.js (Builder B slice)
// The 7 enemy types of the Vault. Every type carries full stats plus its own
// draw(ctx, e) and update(e, state, dt). Enemy objects:
//   { type, x, y, vx, vy, hp, maxHp, r, score, t, phase, elite, ... }
//   t = age in seconds, phase = per-enemy random phase offset for sine motion,
//   elite = true when the spawn rolled elite (bigger, tougher, relic chance).
// updateEnemies(state, dt) ages and moves every live enemy; the world owns
// death, splitting and removal. No network, no external assets.
// ============================================================================

import { FIELD } from './config.js';

export const TAU = Math.PI * 2;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function dist(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Normalize the random source: bare function, {next}, {random} or {range}. */
export function normRandom(random) {
  if (typeof random === 'function') return random;
  if (random && typeof random.next === 'function') return () => random.next();
  if (random && typeof random.random === 'function') return () => random.random();
  return Math.random;
}

export function range(random, lo, hi) {
  return lo + normRandom(random)() * (hi - lo);
}

/** Cryo Vent relic: enemies near the player move 30% slower. */
export function cryoFactor(state, e) {
  if (!state.flags || !state.flags.cryo || !state.player) return 1;
  const d = dist(e.x, e.y, state.player.x, state.player.y);
  return d < 170 ? 0.7 : 1;
}

/** Shared neon outline helper: glow stroke around a path already built. */
export function neonStroke(ctx, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width || 2;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.stroke();
}

export function neonFill(ctx, color) {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.fill();
}

// ---------------------------------------------------------------------------
// ENEMY_TYPES — the catalog. update() may read state.player, state.time,
// state.flags and push into state.enemyBullets. It must never kill the
// enemy itself (world.js owns hp<=0) and never remove it from state.enemies.
// ---------------------------------------------------------------------------
export const ENEMY_TYPES = {
  // -- DRIFTER ---------------------------------------------------------------
  // Slow, honest, drifts straight down with a lazy sway. The first thing
  // a new pilot learns to shoot, and the last thing a tired pilot respects.
  drifter: {
    id: 'drifter',
    name: 'Drifter',
    hp: 1,
    speed: 62,
    radius: 16,
    score: 50,
    color: '#ff5d8f',
    desc: 'Slow downward drift with a lazy sway. Cannon fodder with a glow.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(Math.sin(e.t * 1.4 + e.phase) * 0.25);
      ctx.beginPath();
      // diamond hull
      ctx.moveTo(0, -e.r);
      ctx.lineTo(e.r * 0.85, 0);
      ctx.lineTo(0, e.r);
      ctx.lineTo(-e.r * 0.85, 0);
      ctx.closePath();
      neonFill(ctx, e.elite ? '#ffd23e' : '#ff5d8f');
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(0, 0, e.r * 0.34, 0, TAU);
      ctx.fillStyle = '#1a0b16';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, e.r * 0.16, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      e.vy = e.baseSpeed * f;
      e.vx = Math.sin(e.t * 1.6 + e.phase) * 34 * f;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
    },
  },

  // -- WEAVER ----------------------------------------------------------------
  // Sine-wave crosser: enters from the top and snakes across the grid,
  // forcing the player to lead the shot instead of parking under it.
  weaver: {
    id: 'weaver',
    name: 'Weaver',
    hp: 2,
    speed: 88,
    radius: 15,
    score: 80,
    color: '#4de8ff',
    desc: 'Sine-wave crosser. Leads the player into bad positioning.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(Math.cos(e.t * 2.2 + e.phase) * 0.45);
      ctx.beginPath();
      // dart / arrow hull
      ctx.moveTo(0, -e.r * 1.15);
      ctx.lineTo(e.r * 0.8, e.r * 0.7);
      ctx.lineTo(0, e.r * 0.25);
      ctx.lineTo(-e.r * 0.8, e.r * 0.7);
      ctx.closePath();
      neonFill(ctx, e.elite ? '#ffd23e' : '#4de8ff');
      ctx.shadowBlur = 0;
      // twin engine dots
      ctx.beginPath();
      ctx.arc(-e.r * 0.34, e.r * 0.45, 2.6, 0, TAU);
      ctx.arc(e.r * 0.34, e.r * 0.45, 2.6, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      const amp = e.amp || 130;
      const freq = e.freq || 2.1;
      e.vy = e.baseSpeed * f;
      // Horizontal position is a sine of age: a true weaving path.
      e.x = e.baseX + Math.sin(e.t * freq + e.phase) * amp;
      e.y += e.vy * dt;
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
    },
  },

  // -- DASHER ----------------------------------------------------------------
  // Telegraphs, then lunges. A 0.55s wind-up (flashing, shaking, charging
  // a line toward the player), then a fast dash along the telegraphed
  // vector, then a slow recover. Punishes pilots who sit still.
  dasher: {
    id: 'dasher',
    name: 'Dasher',
    hp: 2,
    speed: 74,
    radius: 15,
    score: 120,
    color: '#ffb02e',
    desc: 'Telegraphs a line at the player, then lunges along it. Dodge the wind-up, not the dash.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      const winding = e.dashState === 'windup';
      const flashing = winding && Math.floor(e.t * 18) % 2 === 0;
      ctx.rotate(Math.atan2(e.dashVy || 1, e.dashVx || 0) + Math.PI / 2);
      if (winding) {
        // telegraph line toward the player
        ctx.save();
        ctx.rotate(-Math.atan2(e.dashVy || 1, e.dashVx || 0) - Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(e.dashVx * 0.55, e.dashVy * 0.55);
        ctx.strokeStyle = flashing ? '#ffffff' : 'rgba(255,176,46,0.55)';
        ctx.lineWidth = flashing ? 3 : 1.5;
        ctx.setLineDash([6, 6]);
        ctx.shadowColor = '#ffb02e';
        ctx.shadowBlur = 8;
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      // spearhead hull
      ctx.moveTo(0, -e.r * 1.3);
      ctx.lineTo(e.r * 0.9, e.r * 0.55);
      ctx.lineTo(e.r * 0.35, e.r * 0.2);
      ctx.lineTo(0, e.r * 0.75);
      ctx.lineTo(-e.r * 0.35, e.r * 0.2);
      ctx.lineTo(-e.r * 0.9, e.r * 0.55);
      ctx.closePath();
      neonFill(ctx, flashing ? '#ffffff' : (e.elite ? '#ffd23e' : '#ffb02e'));
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(0, -e.r * 0.25, e.r * 0.22, 0, TAU);
      ctx.fillStyle = '#1a1005';
      ctx.fill();
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      const p = state.player;
      if (e.dashState === 'windup') {
        e.dashTimer -= dt;
        // shake in place while winding up
        e.x += (Math.sin(e.t * 47) * 1.6) * dt * 60 * 0.16;
        e.y += e.baseSpeed * 0.25 * f * dt;
        if (e.dashTimer <= 0) {
          e.dashState = 'dashing';
          e.dashTimer = 0.42;
          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          const sp = 520 * f;
          e.dashVx = (dx / len) * sp;
          e.dashVy = (dy / len) * sp;
        }
      } else if (e.dashState === 'dashing') {
        e.dashTimer -= dt;
        e.x += e.dashVx * dt;
        e.y += e.dashVy * dt;
        if (e.dashTimer <= 0) {
          e.dashState = 'recover';
          e.dashTimer = 1.1;
        }
      } else if (e.dashState === 'recover') {
        e.dashTimer -= dt;
        e.y += e.baseSpeed * 0.45 * f * dt;
        if (e.dashTimer <= 0 && e.y < FIELD.height * 0.62 && p) {
          // re-acquire: telegraph a fresh dash at the player
          e.dashState = 'windup';
          e.dashTimer = 0.55;
          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          e.dashVx = dx / len;
          e.dashVy = dy / len;
        }
      } else {
        // drift: cruise down until in range, then start the wind-up
        e.dashState = 'drift';
        e.y += e.baseSpeed * f * dt;
        if (e.y > 120 && p) {
          e.dashState = 'windup';
          e.dashTimer = 0.55;
          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          e.dashVx = dx / len;
          e.dashVy = dy / len;
        }
      }
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
    },
  },

  // -- SPLITTER --------------------------------------------------------------
  // A hex pod that bursts into two fast minis on death. Shooting it at the
  // wrong moment (point blank, low hull) trades one problem for two.
  splitter: {
    id: 'splitter',
    name: 'Splitter',
    hp: 3,
    speed: 52,
    radius: 20,
    score: 110,
    color: '#b98cff',
    desc: 'Hex pod. Splits into two minis on death — mind the burst radius.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.t * 0.9 + e.phase);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const px = Math.cos(a) * e.r;
        const py = Math.sin(a) * e.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      neonFill(ctx, e.elite ? '#ffd23e' : '#b98cff');
      ctx.shadowBlur = 0;
      // inner hex + core
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6;
        const px = Math.cos(a) * e.r * 0.55;
        const py = Math.sin(a) * e.r * 0.55;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = '#1a0b26';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, e.r * 0.2, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      e.vy = e.baseSpeed * f;
      e.vx = Math.sin(e.t * 1.1 + e.phase) * 26 * f;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
    },
  },

  // -- SHOOTER ---------------------------------------------------------------
  // Holds a firing lane near the top third and looses aimed bolts at the
  // player every ~1.6s. The bolts are slow and dodgeable — the pressure
  // comes from having three of them at once.
  shooter: {
    id: 'shooter',
    name: 'Shooter',
    hp: 2,
    speed: 58,
    radius: 16,
    score: 130,
    color: '#ff4d6d',
    desc: 'Parks in a firing lane and looses aimed bolts. Kill it before it brackets you.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      const p = e._aimAngle || 0;
      ctx.rotate(p + Math.PI / 2);
      ctx.beginPath();
      // turret hull: circle + barrel
      ctx.arc(0, 0, e.r * 0.85, 0, TAU);
      neonFill(ctx, e.elite ? '#ffd23e' : '#ff4d6d');
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.rect(-3.5, -e.r * 1.5, 7, e.r * 1.1);
      ctx.fillStyle = '#2b0a12';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, e.r * 0.4, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, e.r * 0.18, 0, TAU);
      ctx.fillStyle = '#ff4d6d';
      ctx.fill();
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      const p = state.player;
      // drift down to a firing lane, then hover with a slow sway
      const laneY = e.laneY || 150;
      if (e.y < laneY) {
        e.y += e.baseSpeed * f * dt;
      } else {
        e.y += Math.sin(e.t * 0.9 + e.phase) * 12 * f * dt;
        e.x += Math.sin(e.t * 0.7 + e.phase * 2) * 26 * f * dt;
      }
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
      if (p) {
        e._aimAngle = Math.atan2(p.y - e.y, p.x - e.x);
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && e.y < FIELD.height * 0.75) {
          e.fireTimer = e.elite ? 1.25 : 1.6;
          const sp = 235 * (e.elite ? 1.15 : 1);
          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          state.enemyBullets.push({
            x: e.x + (dx / len) * (e.r + 6),
            y: e.y + (dy / len) * (e.r + 6),
            vx: (dx / len) * sp,
            vy: (dy / len) * sp,
            r: 6,
            damage: 1,
            color: '#ff4d6d',
            t: 0,
          });
        }
      }
    },
  },

  // -- TANKER ----------------------------------------------------------------
  // High-HP slow wall. Absorbs fire that was meant for the squishy shooters
  // behind it, and body-blocks the player's escape lanes. The mini-boss of
  // waves 10/15/20/25/30.
  tanker: {
    id: 'tanker',
    name: 'Tanker',
    hp: 14,
    speed: 34,
    radius: 30,
    score: 300,
    color: '#8d99ae',
    desc: 'High-HP slow wall. Soaks your fire and blocks your lanes.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(Math.sin(e.t * 0.6 + e.phase) * 0.08);
      // armored octagon
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + Math.PI / 8;
        const px = Math.cos(a) * e.r;
        const py = Math.sin(a) * e.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      neonFill(ctx, e.elite ? '#ffd23e' : '#8d99ae');
      ctx.shadowBlur = 0;
      // armor plates
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + Math.PI / 8;
        const px = Math.cos(a) * e.r * 0.62;
        const py = Math.sin(a) * e.r * 0.62;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = '#2b2d42';
      ctx.lineWidth = 3;
      ctx.stroke();
      // hp pips: filled = remaining, dim = lost
      const pips = 5;
      const filled = Math.ceil((e.hp / e.maxHp) * pips);
      for (let i = 0; i < pips; i++) {
        ctx.beginPath();
        ctx.arc(-e.r * 0.48 + i * (e.r * 0.24), e.r * 0.62, 3.4, 0, TAU);
        ctx.fillStyle = i < filled ? '#ff5d8f' : 'rgba(255,255,255,0.22)';
        ctx.fill();
      }
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      e.vy = e.baseSpeed * f;
      e.vx = Math.sin(e.t * 0.8 + e.phase) * 18 * f;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
    },
  },

  // -- SEEKER ----------------------------------------------------------------
  // Homes toward the player with limited turn rate: it can be out-turned
  // by a sharp dodge, but it never gives up, and it speeds up as it ages.
  seeker: {
    id: 'seeker',
    name: 'Seeker',
    hp: 1,
    speed: 96,
    radius: 13,
    score: 150,
    color: '#c1ff3d',
    desc: 'Homes on the player with limited turn rate. Out-turn it, do not outrun it.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.heading || 0);
      // trail
      ctx.beginPath();
      ctx.moveTo(-e.r * 0.4, 0);
      ctx.lineTo(-e.r * 2.1, 0);
      ctx.strokeStyle = 'rgba(193,255,61,0.5)';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#c1ff3d';
      ctx.shadowBlur = 10;
      ctx.stroke();
      // dart hull
      ctx.beginPath();
      ctx.moveTo(e.r * 1.25, 0);
      ctx.lineTo(-e.r * 0.8, e.r * 0.72);
      ctx.lineTo(-e.r * 0.35, 0);
      ctx.lineTo(-e.r * 0.8, -e.r * 0.72);
      ctx.closePath();
      neonFill(ctx, e.elite ? '#ffd23e' : '#c1ff3d');
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(e.r * 0.3, 0, e.r * 0.2, 0, TAU);
      ctx.fillStyle = '#1c2605';
      ctx.fill();
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      const p = state.player;
      if (p) {
        const want = Math.atan2(p.y - e.y, p.x - e.x);
        let diff = want - (e.heading || 0);
        while (diff > Math.PI) diff -= TAU;
        while (diff < -Math.PI) diff += TAU;
        const turn = 2.6 * dt; // limited turn rate: sharp dodges break the lock
        e.heading = (e.heading || 0) + clamp(diff, -turn, turn);
      }
      // speeds up slightly as it ages (max +45%)
      const ramp = Math.min(1.45, 1 + e.t * 0.09);
      const sp = e.baseSpeed * ramp * f;
      e.vx = Math.cos(e.heading || 0) * sp;
      e.vy = Math.sin(e.heading || 0) * sp;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
      // seekers that fly off the bottom loop back to the top
      if (e.y > FIELD.height + 40) {
        e.y = -30;
        e.heading = Math.PI / 2;
      }
    },
  },

  // -- KAMIKAZE --------------------------------------------------------------
  // Arms its fuse and dives straight at the player, faster and more
  // stubborn than a seeker — and it hits twice as hard on contact.
  // Shoot it early: the fuse blink is the warning, not the decoration.
  kamikaze: {
    id: 'kamikaze',
    name: 'Kamikaze',
    hp: 1,
    speed: 132,
    radius: 12,
    score: 200,
    color: '#ff2e63',
    desc: 'Arms its fuse and dives at you. Shoot it early — it hits twice as hard as it looks.',
    draw(ctx, e) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.heading || 0);
      // fuse blink: the core flashes faster as the kamikaze closes in
      const blink = 0.5 + 0.5 * Math.sin(e.t * 14);
      // spiked hull
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * TAU;
        const rr = i % 2 === 0 ? e.r * 1.35 : e.r * 0.8;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      neonFill(ctx, e.elite ? '#ffd23e' : '#ff2e63');
      ctx.shadowBlur = 0;
      // pulsing core
      ctx.beginPath();
      ctx.arc(0, 0, e.r * (0.34 + 0.14 * blink), 0, TAU);
      ctx.fillStyle = blink > 0.5 ? '#ffffff' : '#ffb3c2';
      ctx.shadowColor = '#ff2e63';
      ctx.shadowBlur = 12 + 10 * blink;
      ctx.fill();
      ctx.restore();
    },
    update(e, state, dt) {
      const f = cryoFactor(state, e);
      const p = state.player;
      if (p) {
        const want = Math.atan2(p.y - e.y, p.x - e.x);
        let diff = want - (e.heading || 0);
        while (diff > Math.PI) diff -= TAU;
        while (diff < -Math.PI) diff += TAU;
        const turn = 3.4 * dt; // turns harder than a seeker: dodge early, not late
        e.heading = (e.heading || 0) + clamp(diff, -turn, turn);
      }
      // speeds up hard as it ages (max +80%): a kamikaze left alive is a deadline
      const ramp = Math.min(1.8, 1 + e.t * 0.16);
      const sp = e.baseSpeed * ramp * f;
      e.vx = Math.cos(e.heading || 0) * sp;
      e.vy = Math.sin(e.heading || 0) * sp;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = clamp(e.x, e.r, FIELD.width - e.r);
      // kamikazes that fly off the bottom loop back to the top, fuse still lit
      if (e.y > FIELD.height + 40) {
        e.y = -30;
        e.heading = Math.PI / 2;
      }
    },
  },
};

// The canonical spawn order used by the wave builder: drifters first so the
// wave reads clearly, heavies last so the player sees them coming.
export const SPAWN_ORDER = ['drifter', 'weaver', 'dasher', 'splitter', 'shooter', 'seeker', 'kamikaze', 'tanker'];

export function enemyTypeIds() {
  return Object.keys(ENEMY_TYPES);
}

export function getEnemyType(typeId) {
  return ENEMY_TYPES[typeId] || ENEMY_TYPES.drifter;
}

// ---------------------------------------------------------------------------
// spawnEnemy(random, typeId, x, y, opts)
//   opts: { elite, eliteChance, hpMul, speedMul, scale, laneY, amp, freq }
// Elite roll: opts.eliteChance ?? 0.10. Elites are 1.35x radius, 2.5x HP,
// 1.1x speed and worth 3x score. Returns the enemy object (not yet added
// to state.enemies — the caller pushes it, so attract mode and tests can
// spawn without touching the world).
// ---------------------------------------------------------------------------
export function spawnEnemy(random, typeId, x, y, opts) {
  const rnd = normRandom(random);
  const def = getEnemyType(typeId);
  const o = opts || {};
  const eliteChance = o.eliteChance !== undefined ? o.eliteChance : 0.10;
  const elite = o.elite === true ? true : (o.elite === false ? false : rnd() < eliteChance);
  const scale = o.scale || 1;
  const hpMul = o.hpMul || 1;
  const speedMul = o.speedMul || 1;
  const hp = Math.max(1, Math.round(def.hp * hpMul * (elite ? 2.5 : 1)));
  const r = Math.round(def.radius * scale * (elite ? 1.35 : 1));
  const e = {
    type: def.id,
    x: x !== undefined ? x : 40 + rnd() * (FIELD.width - 80),
    y: y !== undefined ? y : -30,
    vx: 0,
    vy: 0,
    hp,
    maxHp: hp,
    r,
    score: def.score * (elite ? 3 : 1),
    // Visual identity: the type's own draw function (enemies.js ENEMY_TYPES)
    // and colour. The renderer calls e.draw when present; without these the
    // renderer fell back to one identical triangle for every type, so
    // drifters, weavers, tankers and kamikazes all looked the same.
    // Coordinator note (integration): the factory never attached them.
    draw: def.draw || null,
    color: def.color || null,
    t: 0,
    phase: rnd() * TAU,
    elite,
    baseSpeed: def.speed * speedMul * (elite ? 1.1 : 1),
    baseX: x !== undefined ? x : 40 + rnd() * (FIELD.width - 80),
    amp: o.amp || (120 + rnd() * 70),
    freq: o.freq || (1.8 + rnd() * 0.9),
    laneY: o.laneY || (120 + rnd() * 90),
    fireTimer: 1.2 + rnd() * 0.8,
    dashState: 'drift',
    dashTimer: 0,
    dashVx: 0,
    dashVy: 1,
    heading: Math.PI / 2,
    _aimAngle: Math.PI / 2,
    gone: false,
    flash: 0,
  };
  return e;
}

/** Draw one enemy through its type's draw function (renderer calls this). */
export function drawEnemy(ctx, e) {
  const def = getEnemyType(e.type);
  if (def.draw) def.draw(ctx, e);
  if (e.flash > 0) {
    // white hit-flash overlay while the damage flash timer runs
    ctx.save();
    ctx.globalAlpha = Math.min(0.85, e.flash * 2.4);
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }
  // elite crown: a small gold chevron so elites read at a glance
  if (e.elite) {
    ctx.save();
    ctx.translate(e.x, e.y - e.r - 8);
    ctx.beginPath();
    ctx.moveTo(-7, 4);
    ctx.lineTo(-3.5, -4);
    ctx.lineTo(0, 1);
    ctx.lineTo(3.5, -4);
    ctx.lineTo(7, 4);
    ctx.closePath();
    ctx.fillStyle = '#ffd23e';
    ctx.shadowColor = '#ffd23e';
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.restore();
  }
}

/**
 * updateEnemies(state, dt) — age and move every live enemy.
 * Skips enemies flagged dead/gone. Offscreen enemies (drifted past the
 * bottom or sides) are flagged gone=true for the world to sweep; seekers
 * loop instead (see seeker.update). Hit-flash timers tick down here.
 */
export function updateEnemies(state, dt) {
  const list = state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.gone) continue;
    e.t += dt;
    if (e.flash > 0) e.flash = Math.max(0, e.flash - dt);
    const def = getEnemyType(e.type);
    if (def.update) def.update(e, state, dt);
    // Offscreen sweep: below the floor, or far past either side.
    if (e.y - e.r > FIELD.height + 60 || e.x < -90 || e.x > FIELD.width + 90) {
      e.gone = true;
    }
    // Safety: an enemy that somehow ends up far above the arena is gone too.
    if (e.y < -260) e.gone = true;
  }
}

/**
 * splitEnemy(state, e) — called by world.js when a splitter dies.
 * Spawns two minis (small drifters) bursting left/right from the corpse.
 * Minis never roll elite and never split again.
 */
export function splitEnemy(state, e) {
  const out = [];
  for (const dir of [-1, 1]) {
    const mini = spawnEnemy(state._rng || Math.random, 'drifter', e.x + dir * 14, e.y, {
      elite: false,
      scale: 0.55,
      hpMul: 1,
      speedMul: 1.5,
    });
    mini.vx = dir * 130;
    mini.vy = 90;
    mini.score = 25;
    out.push(mini);
  }
  return out;
}

/** How many live (non-gone) enemies are in the arena right now. */
export function liveEnemyCount(state) {
  let n = 0;
  for (const e of state.enemies) if (e && !e.gone) n++;
  return n;
}

/** Remove gone/dead enemies from state.enemies in place. Returns count removed. */
export function sweepEnemies(state) {
  let removed = 0;
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    if (state.enemies[i].gone) {
      state.enemies.splice(i, 1);
      removed++;
    }
  }
  return removed;
}

// ============================================================================
// BESTIARY + FORMATIONS — reference data and squad spawners.
// The bestiary is what the codex screen shows; formations are how the
// director stages a wave's entrance so it reads as choreography, not rain.
// ============================================================================

/**
 * BESTIARY — one rich entry per type. `threat` is a 1-5 danger rating,
 * `counters` are the tactics the help screen teaches, `weakness` is the
 * exploitable behavior, `bands` are the wave ranges where the type is
 * common (weight 0-3 per band) for the director's mix decisions.
 */
export const BESTIARY = {
  drifter: {
    id: 'drifter',
    name: 'Drifter',
    title: 'The First Lesson',
    threat: 1,
    color: '#ff5d8f',
    lore: 'The Vault prints drifters the way a vending machine prints receipts: constantly, thoughtlessly, and in large numbers. Each one is a diamond of cheap alloy with a cheaper grudge. Alone it is a target. In a wall of twelve it is a traffic jam with teeth.',
    tactics: 'Drifts straight down with a lazy sway. Never changes its mind, never dodges, never learns. It is the metronome the rest of the wave plays against.',
    counters: 'Park under it and hold fire. A single bolt ends it; a spread ends the whole lane. Do not waste a nova on a drifter — the Vault is counting on you to.',
    weakness: 'One hull point. It dies to a harsh look, and it always comes in first, so it eats your opening volley for free.',
    bands: { '1-5': 3, '6-10': 3, '11-20': 2, '21-30': 2, '31+': 1 },
    firstSeenWave: 1,
    killTip: 'Chain drifter kills to build your combo before the weavers arrive.',
  },
  weaver: {
    id: 'weaver',
    name: 'Weaver',
    title: 'The Snake in the Grid',
    threat: 2,
    color: '#4de8ff',
    lore: 'Weavers were courier drones once, built to thread asteroid fields at speed. The Vault kept the threading and replaced the cargo with spite. Watch one cross the grid and you will see the whole flight path at once — a sine wave drawn in neon, beautiful right up until it clips your wing.',
    tactics: 'Sine-wave crosser with a fixed amplitude. It never aims at you; it aims at where the wave wants you to be — usually the edge you just retreated to.',
    counters: 'Lead the shot: fire where it will be, not where it is. A wide spread (Split Shot) turns its whole sine into a kill zone.',
    weakness: 'Its path is perfectly predictable. Once you learn the frequency, you can stand in the gap and never move.',
    bands: { '1-5': 2, '6-10': 3, '11-20': 3, '21-30': 2, '31+': 2 },
    firstSeenWave: 2,
    killTip: 'Weavers pay 80 points — farm them early to fund your first upgrade.',
  },
  dasher: {
    id: 'dasher',
    name: 'Dasher',
    title: 'The Telegraph Punch',
    threat: 3,
    color: '#ffb02e',
    lore: 'The dasher is the only enemy in the Vault that warns you first, and it is furious about it. Some long-dead safety regulation forces it to flash its line for half a second before it lunges. Pilots who respect the line live. Pilots who try to tank the line do not, but they do make excellent cautionary tales.',
    tactics: 'Wind-up (0.55s, flashing telegraph line) then a 520 px/s lunge along the telegraphed vector, then a slow recover. It re-acquires after recovering if you are still in range.',
    counters: 'Dodge perpendicular to the line during the wind-up, never along it. It cannot steer mid-dash — sidestep and it sails past you into empty grid.',
    weakness: 'The recover. After a dash it hangs in the air for over a second, slow and sorry. That is your window.',
    bands: { '1-5': 1, '6-10': 2, '11-20': 3, '21-30': 3, '31+': 3 },
    firstSeenWave: 4,
    killTip: 'Bait the dash, sidestep, punish the recover. Three clean punishes, one dead dasher.',
  },
  splitter: {
    id: 'splitter',
    name: 'Splitter',
    title: 'One Problem, Two Problems',
    threat: 3,
    color: '#b98cff',
    lore: 'A hex pod full of smaller, angrier hex pods. The Vault grows splitters in vats and ships them with a warning label that reads, simply: "DO NOT OPEN." Every pilot opens them anyway, because the points are good and the minis are fast and the whole thing is, technically, the pilot’s own fault.',
    tactics: 'Slow rotating hex that drifts down. On death it bursts into two fast minis that scatter left and right at 130 px/s.',
    counters: 'Kill it at range, never point-blank — the minis need room to scatter somewhere that is not your face. A piercing shot (Ricochet Lens) kills pod and minis in one line.',
    weakness: 'The minis are fragile (1 HP) and worth only 25 points each. A single spread clears the whole family.',
    bands: { '1-5': 0, '6-10': 1, '11-20': 2, '21-30': 3, '31+': 3 },
    firstSeenWave: 8,
    killTip: 'Let the minis spread, then sweep them with one volley for a free combo x3.',
  },
  shooter: {
    id: 'shooter',
    name: 'Shooter',
    title: 'The Patient Gun',
    threat: 3,
    color: '#ff4d6d',
    lore: 'Shooters do not chase. They do not hurry. They park in a firing lane near the top of the grid and wait for you to make a mistake, the way a spider waits for a fly to remember it has wings. Three of them bracketing you is the Vault’s idea of a fair fight.',
    tactics: 'Holds a firing lane (y 120-210) and looses an aimed bolt every 1.6s (1.25s elite). Bolts are slow (235 px/s) and dodgeable — the threat is volume, not speed.',
    counters: 'Kill it first, always. A shooter left alive while you fight the wave is a metronome of damage. Strafe between its shots; the bolt goes where you were.',
    weakness: 'It barely moves once parked. A stationary target with a 1.6s heartbeat is a solved problem — if you prioritize it.',
    bands: { '1-5': 0, '6-10': 2, '11-20': 3, '21-30': 3, '31+': 3 },
    firstSeenWave: 6,
    killTip: 'Shooters pay 130 points and drop coins often. Clear them before the tankers arrive.',
  },
  tanker: {
    id: 'tanker',
    name: 'Tanker',
    title: 'The Walking Wall',
    threat: 4,
    color: '#8d99ae',
    lore: 'Fourteen hull points of armored indifference. The tanker does not dodge because it has never needed to, and it does not hurry because the grid is only 720 pixels tall and it will get there eventually. It is the Vault’s way of asking whether your damage upgrades were a good investment. The answer is usually written in your hull.',
    tactics: 'Slow (34 px/s) armored octagon that soaks fire meant for the shooters behind it and body-blocks escape lanes. HP pips on its belly show remaining health.',
    counters: 'Focus it with Heavy Rounds, or ignore it and kill everything around it first — a lone tanker is a slow target with no friends. Never let it pin you against the sweeper in Chase.',
    weakness: 'It is slow, wide, and cannot shoot. Every second you spend on it is a second the wave is not shooting back — if you can afford the time.',
    bands: { '1-5': 0, '6-10': 0, '11-20': 1, '21-30': 2, '31+': 3 },
    firstSeenWave: 10,
    killTip: 'Mini-boss of waves 10/15/20/25/30. Worth 300 points — bring Heavy Rounds.',
  },
  seeker: {
    id: 'seeker',
    name: 'Seeker',
    title: 'The One That Never Gives Up',
    threat: 4,
    color: '#c1ff3d',
    lore: 'Seekers are the Vault’s bloodhounds: one hull point, one purpose, and a turn rate just slow enough to be fair. They lock on, they commit, and they follow you through every dodge you know — until you remember the one dodge they cannot follow. Every pilot learns it eventually. The good ones learn it before the seeker learns them.',
    tactics: 'Homes on the player with a limited turn rate (2.6 rad/s) and speeds up as it ages (+45% max). Flies off the bottom and loops back to the top.',
    counters: 'Out-turn it, do not outrun it. A sharp 90-degree cut breaks its lock; it needs a full second to re-acquire. Kill it while it is turning.',
    weakness: 'One hull point and a turn rate you can beat. It is also the only enemy that loops — use the top edge as a trap, not an escape.',
    bands: { '1-5': 0, '6-10': 0, '11-20': 2, '21-30': 3, '31+': 3 },
    firstSeenWave: 11,
    killTip: 'Seekers pay 150 — the best points-per-hull in the Vault. Hunt them.',
  },
};

export function getBestiaryEntry(typeId) {
  return BESTIARY[typeId] || null;
}

export function bestiaryEntries() {
  return Object.values(BESTIARY);
}

/** Elite titles: an elite drifter is not a drifter, it is a Gilded Drifter. */
export const ELITE_TITLES = {
  drifter: 'Gilded Drifter',
  weaver: 'Silver Weaver',
  dasher: 'Ember Dasher',
  splitter: 'Royal Splitter',
  shooter: 'Crimson Shooter',
  tanker: 'Ironclad Tanker',
  seeker: 'Pale Seeker',
};

export function eliteTitle(typeId) {
  return ELITE_TITLES[typeId] || `Elite ${typeId}`;
}

/** One-line intro shown the first time a type appears in a run. */
export function enemyIntroText(typeId) {
  const lines = {
    drifter: 'DRIFTERS INBOUND — WARM UP THOSE GUNS',
    weaver: 'WEAVERS ON THE GRID — LEAD YOUR SHOTS',
    dasher: 'DASHERS! WATCH THE TELEGRAPH LINE',
    splitter: 'SPLITTERS — KILL AT RANGE, NOT POINT-BLANK',
    shooter: 'SHOOTERS IN THE LANES — KILL THEM FIRST',
    tanker: 'TANKER INBOUND — BRING HEAVY ROUNDS',
    seeker: 'SEEKERS LOCKED ON — OUT-TURN THEM',
  };
  return lines[typeId] || `${typeId.toUpperCase()} INBOUND`;
}

/**
 * Wave-band scaling table: the director's per-band multipliers for the
 * whole enemy roster (applied on top of the wave table's hpMul/speedMul).
 * Bands: 1-5 (learning), 6-10 (pressure), 11-20 (escalation),
 * 21-30 (siege), 31+ (endless).
 */
export const WAVE_BANDS = [
  { band: '1-5', min: 1, max: 5, hpMul: 1.0, speedMul: 1.0, spawnGap: 1.15, label: 'Learning the Grid' },
  { band: '6-10', min: 6, max: 10, hpMul: 1.1, speedMul: 1.08, spawnGap: 0.95, label: 'Pressure Rising' },
  { band: '11-20', min: 11, max: 20, hpMul: 1.25, speedMul: 1.18, spawnGap: 0.8, label: 'Escalation' },
  { band: '21-30', min: 21, max: 30, hpMul: 1.5, speedMul: 1.32, spawnGap: 0.66, label: 'Siege' },
  { band: '31+', min: 31, max: 999, hpMul: 1.9, speedMul: 1.45, spawnGap: 0.55, label: 'Endless' },
];

export function waveBand(wave) {
  for (const b of WAVE_BANDS) {
    if (wave >= b.min && wave <= b.max) return b;
  }
  return WAVE_BANDS[WAVE_BANDS.length - 1];
}

// ---------------------------------------------------------------------------
// FORMATIONS — squad spawners. A formation stages several enemies at once
// in a readable shape so the wave enters as choreography. Each returns the
// spawned enemies (the caller pushes them into state.enemies).
//   kinds: 'line' | 'vee' | 'arc' | 'ring' | 'column' | 'wall' | 'pincer'
// ---------------------------------------------------------------------------
export const FORMATIONS = {
  line: { name: 'Line', desc: 'A horizontal row across the top.', minCount: 3, maxCount: 8 },
  vee: { name: 'Vee', desc: 'A V with the point leading down.', minCount: 5, maxCount: 9 },
  arc: { name: 'Arc', desc: 'A shallow arc, wings high, center low.', minCount: 5, maxCount: 9 },
  ring: { name: 'Ring', desc: 'A circle that descends as one.', minCount: 6, maxCount: 10 },
  column: { name: 'Column', desc: 'A vertical stack, one file.', minCount: 3, maxCount: 6 },
  wall: { name: 'Wall', desc: 'A full-width wall with a gap.', minCount: 8, maxCount: 12 },
  pincer: { name: 'Pincer', desc: 'Two flanks converging on the player.', minCount: 4, maxCount: 8 },
};

export function spawnFormation(random, typeId, kind, count, opts) {
  const rnd = normRandom(random);
  const o = opts || {};
  const cx = o.centerX !== undefined ? o.centerX : FIELD.width / 2;
  const topY = o.topY !== undefined ? o.topY : -30;
  const gap = o.gap !== undefined ? o.gap : 74;
  const out = [];
  const mk = (x, y, extra) => {
    const e = spawnEnemy(rnd, typeId, x, y, o);
    if (extra) Object.assign(e, extra);
    out.push(e);
    return e;
  };
  switch (kind) {
    case 'line': {
      const startX = cx - ((count - 1) * gap) / 2;
      for (let i = 0; i < count; i++) mk(startX + i * gap, topY - (i % 2) * 18);
      break;
    }
    case 'vee': {
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const step = Math.ceil(i / 2);
        mk(cx + side * step * gap, topY - step * 46);
      }
      break;
    }
    case 'arc': {
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1; // -1..1
        mk(cx + t * gap * (count / 2), topY - Math.abs(t) * 60 - (1 - Math.abs(t)) * 10);
      }
      break;
    }
    case 'ring': {
      const radius = gap * 1.6;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        mk(cx + Math.cos(a) * radius, topY - 60 + Math.sin(a) * radius * 0.6);
      }
      break;
    }
    case 'column': {
      for (let i = 0; i < count; i++) mk(cx, topY - i * gap);
      break;
    }
    case 'wall': {
      const gapIndex = Math.floor(rnd() * count);
      const startX = 60;
      const step = (FIELD.width - 120) / (count - 1);
      for (let i = 0; i < count; i++) {
        if (i === gapIndex) continue; // the gap: the fair way through
        mk(startX + i * step, topY);
      }
      break;
    }
    case 'pincer': {
      const half = Math.ceil(count / 2);
      for (let i = 0; i < half; i++) mk(70 + i * gap * 0.7, topY - i * 30);
      for (let i = 0; i < count - half; i++) mk(FIELD.width - 70 - i * gap * 0.7, topY - i * 30);
      break;
    }
    default: {
      for (let i = 0; i < count; i++) mk(60 + rnd() * (FIELD.width - 120), topY - i * 40);
    }
  }
  return out;
}

/**
 * spawnWaveSquad(state, def) — pick a formation + type for the next chunk
 * of a wave queue and push it. Used by the director when it wants staged
 * entrances instead of the one-by-one queue drip. Returns enemy count.
 */
export function spawnWaveSquad(state, def) {
  const rnd = state._rng || Math.random;
  const kinds = ['line', 'vee', 'arc', 'column', 'pincer'];
  const kind = kinds[Math.floor(rnd() * kinds.length)];
  // Prefer the wave's most numerous type for the formation body.
  let typeId = 'drifter';
  let best = 0;
  for (const [k, v] of Object.entries(def.mix || {})) {
    if (v > best) { best = v; typeId = k; }
  }
  const count = 3 + Math.floor(rnd() * 4);
  const squad = spawnFormation(rnd, typeId, kind, count, {
    hpMul: def.hpMul,
    speedMul: def.speedMul,
    eliteChance: def.eliteChance,
  });
  for (const e of squad) state.enemies.push(e);
  return squad.length;
}

/** Spawn weights for the director: how likely each type is at this wave. */
export function spawnWeightsForWave(wave) {
  const band = wave <= 5 ? '1-5' : wave <= 10 ? '6-10' : wave <= 20 ? '11-20' : wave <= 30 ? '21-30' : '31+';
  const weights = {};
  for (const [id, entry] of Object.entries(BESTIARY)) {
    weights[id] = entry.bands[band] || 0;
  }
  return weights;
}

// ============================================================================
// WAVE SPAWN DIRECTOR — turns a wave def into a timed spawn schedule.
// The queue drip (modes.js) is the simple path; the director is the
// staged path: it deals the wave in beats — an opener formation, a drip of
// singles, a mid-wave formation, then the heavies. planWaveSpawns returns
// [{ at, typeId, x, formation, count }] the world can consume on a clock.
// ============================================================================

/**
 * planWaveSpawns(def, wave, random) — build a timed schedule for a wave.
 * `at` is seconds after wave start. Formations stage 3-8 enemies at once;
 * singles drip between them. Heavies (tanker/seeker) are scheduled last.
 */
export function planWaveSpawns(def, wave, random) {
  const rnd = normRandom(random);
  const schedule = [];
  const band = waveBand(wave);
  const mix = { ...(def.mix || {}) };
  let t = 0.8;
  // Opener: a formation of the wave's most numerous type.
  let openerType = 'drifter';
  let openerCount = 0;
  for (const [k, v] of Object.entries(mix)) {
    if (v > openerCount) { openerCount = v; openerType = k; }
  }
  const openerKinds = ['line', 'vee', 'arc'];
  const openerKind = openerKinds[Math.floor(rnd() * openerKinds.length)];
  schedule.push({
    at: t, typeId: openerType, formation: openerKind,
    count: Math.min(6, Math.max(3, Math.floor(openerCount / 2))),
    x: FIELD.width / 2,
  });
  mix[openerType] = Math.max(0, (mix[openerType] || 0) - 3);
  t += 2.2;
  // Mid-wave: drip singles with an occasional formation.
  const singles = [];
  for (const [typeId, n] of Object.entries(mix)) {
    for (let i = 0; i < n; i++) singles.push(typeId);
  }
  // Shuffle the singles.
  for (let i = singles.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = singles[i];
    singles[i] = singles[j];
    singles[j] = tmp;
  }
  const gap = Math.max(0.32, band.spawnGap * 0.9);
  for (let i = 0; i < singles.length; i++) {
    const typeId = singles[i];
    // Heavies arrive late: push tankers and seekers to the back half.
    if ((typeId === 'tanker' || typeId === 'seeker') && i < singles.length * 0.55) {
      singles.push(singles.splice(i, 1)[0]);
      continue;
    }
    if (i > 0 && i % 9 === 0) {
      schedule.push({
        at: t, typeId: singles[i], formation: 'column',
        count: 3, x: 120 + rnd() * (FIELD.width - 240),
      });
      t += gap * 2;
      continue;
    }
    schedule.push({ at: t, typeId, formation: null, count: 1, x: 40 + rnd() * (FIELD.width - 80) });
    t += gap;
  }
  // Closer: the mini-boss tankers, if any, arrive last with a warning beat.
  if (def.miniBoss) {
    schedule.push({
      at: t + 1.2, typeId: def.miniBoss, formation: 'line',
      count: def.miniBossCount || 1, x: FIELD.width / 2, miniBoss: true,
    });
  }
  return schedule;
}

/** Total scheduled enemies in a plan (formations count their members). */
export function planTotal(plan) {
  return plan.reduce((sum, s) => sum + (s.count || 1), 0);
}

/** Next schedule entry due at time `now` (entries are time-ordered). */
export function nextDueEntry(plan, now) {
  for (const entry of plan) {
    if (!entry.done && entry.at <= now) return entry;
  }
  return null;
}

/**
 * ELITE_MODIFIERS — per-type elite adjustments beyond the global rule
 * (2.5x HP, 1.35x radius, 1.1x speed, 3x score). `note` explains the
 * elite's extra behavior for the codex.
 */
export const ELITE_MODIFIERS = {
  drifter: { hpMul: 2.5, speedMul: 1.1, scoreMul: 3, note: 'A gilded drifter drifts faster and wider — still one volley, but a bigger one.' },
  weaver: { hpMul: 2.5, speedMul: 1.15, scoreMul: 3, note: 'Silver weavers weave wider and faster; lead further ahead.' },
  dasher: { hpMul: 2.5, speedMul: 1.2, scoreMul: 3, note: 'Ember dashers wind up faster (0.45s) and lunge harder. Respect the line.' },
  splitter: { hpMul: 2.5, speedMul: 1.05, scoreMul: 3, note: 'Royal splitters burst into THREE minis instead of two.' },
  shooter: { hpMul: 2.5, speedMul: 1.0, scoreMul: 3, note: 'Crimson shooters fire every 1.25s instead of 1.6s. Kill them first, twice as fast.' },
  tanker: { hpMul: 2.5, speedMul: 1.0, scoreMul: 3, note: 'An ironclad tanker has 35 hull. Bring every damage upgrade you own.' },
  seeker: { hpMul: 2.5, speedMul: 1.2, scoreMul: 3, note: 'Pale seekers turn faster (3.1 rad/s). Your sharp cut has to be sharper.' },
  kamikaze: { hpMul: 2.5, speedMul: 1.2, scoreMul: 3, note: 'Crimson kamikazes turn at 3.9 rad/s and hit for 2. Kill them at range or not at all.' },
};

export function eliteModifier(typeId) {
  return ELITE_MODIFIERS[typeId] || ELITE_MODIFIERS.drifter;
}

/**
 * ENEMY_SCORE_TABLE — flat score reference (mirrors the catalog, for the
 * HUD and the results screen without importing the whole type object).
 */
export const ENEMY_SCORE_TABLE = [
  { id: 'drifter', name: 'Drifter', score: 50, elite: 150 },
  { id: 'weaver', name: 'Weaver', score: 80, elite: 240 },
  { id: 'dasher', name: 'Dasher', score: 120, elite: 360 },
  { id: 'splitter', name: 'Splitter', score: 110, elite: 330 },
  { id: 'shooter', name: 'Shooter', score: 130, elite: 390 },
  { id: 'tanker', name: 'Tanker', score: 300, elite: 900 },
  { id: 'seeker', name: 'Seeker', score: 150, elite: 450 },
  { id: 'kamikaze', name: 'Kamikaze', score: 200, elite: 600 },
  { id: 'mini', name: 'Mini', score: 25, elite: 25 },
];

export function scoreForKill(typeId, elite) {
  const row = ENEMY_SCORE_TABLE.find((r) => r.id === typeId);
  if (!row) return 50;
  return elite ? row.elite : row.score;
}

/** Unlock waves: the first wave each type can appear in (codex + director). */
export const ENEMY_UNLOCK_WAVES = {
  drifter: 1,
  weaver: 2,
  dasher: 4,
  shooter: 6,
  splitter: 8,
  tanker: 10,
  seeker: 11,
};

export function unlockedTypes(wave) {
  return Object.entries(ENEMY_UNLOCK_WAVES)
    .filter(([, w]) => wave >= w)
    .map(([id]) => id);
}

// ============================================================================
// ENEMY VARIANTS + THREAT BUDGET — cosmetic/ behavior variants and the
// director's wave-budget accounting (a wave is "spent" in threat points).
// ============================================================================

/**
 * ENEMY_VARIANTS — named variants per type. A variant tweaks stats and
 * tint; the director rolls one occasionally (12%) so waves do not feel
 * photocopied. `tint` is the draw-color override, `note` the codex line.
 */
export const ENEMY_VARIANTS = {
  drifter: [
    { id: 'rust', tint: '#c96a4a', hpMul: 1.0, speedMul: 0.9, note: 'Rust Drifter: slower, same teeth.' },
    { id: 'ember', tint: '#ff7a3d', hpMul: 1.0, speedMul: 1.25, note: 'Ember Drifter: faster, hotter, just as fragile.' },
    { id: 'frost', tint: '#9be7ff', hpMul: 2.0, speedMul: 0.8, note: 'Frost Drifter: twice the hull, half the hurry.' },
  ],
  weaver: [
    { id: 'wide', tint: '#4de8ff', hpMul: 1.0, speedMul: 1.0, note: 'Wide Weaver: amplitude doubled, twice the grid to cross.' },
    { id: 'quick', tint: '#7dffd4', hpMul: 1.0, speedMul: 1.3, note: 'Quick Weaver: frequency up, reaction window down.' },
  ],
  dasher: [
    { id: 'heavy', tint: '#ff8c2e', hpMul: 1.5, speedMul: 1.0, note: 'Heavy Dasher: 3 hull, same telegraph, worse news.' },
    { id: 'twin', tint: '#ffc23d', hpMul: 1.0, speedMul: 1.1, note: 'Twin Dasher: dashes twice before recovering.' },
  ],
  splitter: [
    { id: 'triple', tint: '#d0a6ff', hpMul: 1.0, speedMul: 1.0, note: 'Triple Splitter: bursts into three minis. Kill at range.' },
  ],
  shooter: [
    { id: 'rapid', tint: '#ff2e63', hpMul: 1.0, speedMul: 1.0, note: 'Rapid Shooter: fires every 1.2s. Prioritize it twice as hard.' },
    { id: 'twin', tint: '#ff7a9e', hpMul: 1.0, speedMul: 1.0, note: 'Twin Shooter: two bolts per volley, slightly spread.' },
  ],
  tanker: [
    { id: 'bulwark', tint: '#aab4c8', hpMul: 1.4, speedMul: 0.9, note: 'Bulwark Tanker: 20 hull. A wall with a bigger wall behind it.' },
  ],
  seeker: [
    { id: 'swift', tint: '#e2ff6b', hpMul: 1.0, speedMul: 1.2, note: 'Swift Seeker: faster, same turn rate. Out-turn it sooner.' },
  ],
};

export function variantsFor(typeId) {
  return ENEMY_VARIANTS[typeId] || [];
}

export function rollVariant(random, typeId) {
  const rnd = normRandom(random);
  const list = variantsFor(typeId);
  if (list.length === 0 || rnd() > 0.12) return null;
  return list[Math.floor(rnd() * list.length)];
}

/**
 * THREAT_BUDGET — each enemy type costs threat points; a wave's budget is
 * count * 1.0 baseline, and the director spends it on the mix. The table
 * is how the endless scaler stays fair: bigger waves cost more, but the
 * budget grows with the wave number so the mix never becomes all tankers.
 */
export const THREAT_COST = {
  drifter: 1,
  weaver: 2,
  dasher: 3,
  splitter: 3,
  shooter: 3,
  tanker: 8,
  seeker: 4,
};

export function threatCost(typeId) {
  return THREAT_COST[typeId] || 1;
}

export function waveThreat(def) {
  let total = 0;
  for (const [typeId, n] of Object.entries(def.mix || {})) {
    total += threatCost(typeId) * n;
  }
  if (def.miniBoss) total += threatCost(def.miniBoss) * (def.miniBossCount || 1);
  return total;
}

/** Threat budget available at a wave (grows slowly so mixes stay fair). */
export function threatBudget(wave) {
  return 8 + wave * 2.2;
}

// ============================================================================
// WAVE-BUDGET BUILDER + BEHAVIOR NOTES — generate a fair mix from the
// threat budget (endless waves), and the movement-pattern reference.
// ============================================================================

/**
 * buildWaveFromBudget(wave, random) — generate a mix for an endless wave
 * from the threat budget: spend the budget on unlocked types, weighted by
 * their band weights, with tankers capped so the wave never becomes a
 * wall of armor. Returns { wave, count, mix, hpMul, speedMul, eliteChance }.
 */
export function buildWaveFromBudget(wave, random) {
  const rnd = normRandom(random);
  const budget = threatBudget(wave);
  const weights = spawnWeightsForWave(wave);
  const unlocked = unlockedTypes(wave);
  const mix = {};
  let spent = 0;
  let guard = 0;
  const end = { hpStep: 0.05, speedStep: 0.01, eliteStep: 0.01 };
  while (spent < budget && guard < 200) {
    guard++;
    // Weighted pick among unlocked types.
    let totalW = 0;
    for (const id of unlocked) totalW += weights[id] || 0;
    if (totalW <= 0) break;
    let roll = rnd() * totalW;
    let pick = unlocked[0];
    for (const id of unlocked) {
      roll -= weights[id] || 0;
      if (roll <= 0) { pick = id; break; }
    }
    // Tanker cap: at most 4 per wave, no matter the budget.
    if (pick === 'tanker' && (mix.tanker || 0) >= 4) continue;
    const cost = threatCost(pick);
    if (spent + cost > budget + 2) break;
    mix[pick] = (mix[pick] || 0) + 1;
    spent += cost;
  }
  const extra = wave - 30;
  const count = Object.values(mix).reduce((a, b) => a + b, 0);
  return {
    wave,
    count,
    mix,
    hpMul: 1.9 + extra * end.hpStep,
    speedMul: Math.min(2.2, 1.6 + extra * end.speedStep),
    eliteChance: Math.min(0.35, 0.2 + extra * end.eliteStep),
    coinBonus: 100 + extra * 2,
    scoreBonus: 3000 + extra * 100,
    miniBoss: extra % 5 === 0 ? 'tanker' : undefined,
    miniBossCount: extra % 5 === 0 ? 2 : 0,
  };
}

/**
 * ENEMY_BEHAVIOR_NOTES — movement-pattern reference for the AI tuning doc:
 * what each type does, in one line, plus its counter-play in one line.
 */
export const ENEMY_BEHAVIOR_NOTES = {
  drifter: { movement: 'Straight down + sine sway (34px/s lateral).', counter: 'Park under it and hold fire.' },
  weaver: { movement: 'Sine-wave path: x = baseX + sin(t*freq+phase)*amp, y descends.', counter: 'Lead the shot; use a spread.' },
  dasher: { movement: 'Drift -> 0.55s wind-up (telegraph) -> 520px/s lunge -> 1.1s recover.', counter: 'Dodge perpendicular during wind-up.' },
  splitter: { movement: 'Slow rotating descent; on death bursts into 2 minis (130px/s scatter).', counter: 'Kill at range, sweep the minis.' },
  shooter: { movement: 'Descends to a firing lane (y 120-210), hovers, fires aimed bolts every 1.6s.', counter: 'Kill it first; strafe between shots.' },
  tanker: { movement: 'Slow straight descent (34px/s) with a lazy sway; body-blocks lanes.', counter: 'Focus with Heavy Rounds or ignore it and clear the escorts.' },
  seeker: { movement: 'Homes on the player, turn rate 2.6 rad/s, speeds up with age, loops off the bottom.', counter: 'Sharp 90-degree cuts break the lock.' },
  kamikaze: { movement: 'Homes on the player, turn rate 3.4 rad/s, speeds up hard with age, contact damage 2.', counter: 'Shoot it the moment it spawns. Never let it get behind you.' },
};

export function behaviorNote(typeId) {
  return ENEMY_BEHAVIOR_NOTES[typeId] || null;
}

// ============================================================================
// SPAWN TABLE PREVIEW + ENEMY COUNTERS — HUD reference data.
// ============================================================================

/**
 * spawnTableFromDef(def, wave) — the wave's mix as a HUD-ready table: each
 * type with its count, threat cost, score value and whether it is newly
 * unlocked this wave. The wave banner and the shop's "next wave" panel
 * read this.
 */
export function spawnTableFromDef(def, wave) {
  const rows = [];
  for (const [typeId, n] of Object.entries(def.mix || {})) {
    const type = getEnemyType(typeId);
    rows.push({
      typeId,
      name: type.name,
      count: n,
      threat: threatCost(typeId) * n,
      scoreEach: type.score,
      scoreTotal: type.score * n,
      color: type.color,
      newlyUnlocked: ENEMY_UNLOCK_WAVES[typeId] === wave,
    });
  }
  if (def.miniBoss) {
    const type = getEnemyType(def.miniBoss);
    rows.push({
      typeId: def.miniBoss,
      name: `${type.name} (mini-boss)`,
      count: def.miniBossCount || 1,
      threat: threatCost(def.miniBoss) * (def.miniBossCount || 1),
      scoreEach: type.score,
      scoreTotal: type.score * (def.miniBossCount || 1),
      color: type.color,
      newlyUnlocked: false,
    });
  }
  return {
    wave: def.wave || wave,
    rows,
    totalCount: rows.reduce((a, r) => a + r.count, 0),
    totalThreat: rows.reduce((a, r) => a + r.threat, 0),
    totalScore: rows.reduce((a, r) => a + r.scoreTotal, 0),
  };
}

/** One-line counter for every enemy type (the help screen's cheat sheet). */
export const ENEMY_COUNTERS = {
  drifter: 'Hold fire under it. One bolt.',
  weaver: 'Lead the shot. Spread weapons delete the whole sine.',
  dasher: 'Sidestep the telegraph line, punish the recover.',
  splitter: 'Kill at range. Sweep the minis with one volley.',
  shooter: 'Kill it first. Strafe between its 1.6s shots.',
  tanker: 'Heavy Rounds, or ignore it and clear the escorts.',
  seeker: 'Sharp 90-degree cuts break the lock. Kill it mid-turn.',
};

export function enemyCounter(typeId) {
  return ENEMY_COUNTERS[typeId] || 'Shoot it until it stops moving.';
}

// ============================================================================
// CONTACT DAMAGE TABLE — how much hull a touch costs, per type.
// Everything costs 1 hull by default; dashers cost 1 on contact and 1
// extra if the dash connects mid-lunge (the lunge carries momentum).
// ============================================================================

export const CONTACT_DAMAGE = {
  drifter: 1,
  weaver: 1,
  dasher: 1,
  splitter: 1,
  shooter: 1,
  tanker: 1,
  seeker: 1,
  kamikaze: 2,
  mini: 1,
};

/** Contact damage for an enemy, including the dasher's lunge bonus. */
export function contactDamage(e) {
  const base = CONTACT_DAMAGE[e.type] || 1;
  if (e.type === 'dasher' && e.dashState === 'dashing') return base + 1;
  return base;
}

/** Bullet damage for an enemy's shots (shooters fire 1-damage bolts). */
export function enemyBulletDamage(typeId) {
  return 1;
}

// ============================================================================
// THREAT SUMMARY — one-line text summary of a wave's threat composition
// ("Mostly drifters, two tankers, seekers on the flanks") for the wave
// banner and the shop's forecast panel.
// ============================================================================

/** One-line threat summary for a wave def's mix. */
export function threatSummary(def) {
  const parts = [];
  const mix = def.mix || {};
  const order = ['tanker', 'seeker', 'shooter', 'splitter', 'dasher', 'weaver', 'drifter'];
  for (const typeId of order) {
    const n = mix[typeId] || 0;
    if (n <= 0) continue;
    const type = getEnemyType(typeId);
    parts.push(`${n} ${type.name.toLowerCase()}${n > 1 ? 's' : ''}`);
  }
  if (def.miniBoss) parts.push(`${def.miniBossCount || 1} mini-boss ${getEnemyType(def.miniBoss).name.toLowerCase()}${(def.miniBossCount || 1) > 1 ? 's' : ''}`);
  if (parts.length === 0) return 'Empty wave.';
  return parts.join(', ') + '.';
}

/** Threat level word for a wave's total threat (for the banner). */
export function threatWord(def) {
  const t = waveThreat(def);
  if (t < 15) return 'Light';
  if (t < 30) return 'Moderate';
  if (t < 55) return 'Heavy';
  if (t < 90) return 'Severe';
  return 'Overwhelming';
}
