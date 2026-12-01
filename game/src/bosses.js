// ============================================================================
// NEON VAULT ARCADE — bosses.js (Builder B slice)
// The three Vault bosses. Each boss:
//   { id, name, x, y, hp, maxHp, r, phase, attackTimer, pattern,
//     t, baseX, baseY, enraged, summonTimer, sweepDir, ... }
// phase = index into the boss's attack-pattern table (0-based, advances as
// hp crosses thresholds). pattern = the current attack's name. update() moves
// the boss and fires patterns into state.enemyBullets / state.enemies.
// Boss death is owned by world.js (hp<=0 -> explosion, relic, EVENT_BOSS).
// No network, no external assets.
// ============================================================================

import { FIELD } from './config.js';
import { spawnEnemy } from './enemies.js';

export const TAU = Math.PI * 2;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Slow-bullet factor from the Time Dilation relic (1 when not held). */
export function bulletSpeedMul(state) {
  return (state.flags && state.flags.slowBullets) || 1;
}

function pushBullet(state, x, y, vx, vy, r, color, damage) {
  state.enemyBullets.push({
    x, y, vx, vy,
    r: r || 6,
    damage: damage || 1,
    color: color || '#ffffff',
    t: 0,
  });
}

function aimAt(b, tx, ty, speed) {
  const dx = tx - b.x;
  const dy = ty - b.y;
  const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  return { vx: (dx / len) * speed, vy: (dy / len) * speed };
}

/** Radial burst of n bullets from (x, y), optionally rotated by `offset`. */
function radialBurst(state, x, y, n, speed, color, offset, r) {
  const off = offset || 0;
  for (let i = 0; i < n; i++) {
    const a = off + (i / n) * TAU;
    pushBullet(state, x, y, Math.cos(a) * speed, Math.sin(a) * speed, r || 6, color);
  }
}

/** Spiral arm: one bullet per arm, angle advances with the boss clock. */
function spiralShot(state, b, arms, speed, color, baseAngle) {
  for (let i = 0; i < arms; i++) {
    const a = baseAngle + (i / arms) * TAU;
    pushBullet(state, b.x, b.y, Math.cos(a) * speed, Math.sin(a) * speed, 6, color);
  }
}

/** Shared boss hover: sine drift around a home point, eased toward it. */
function hover(b, dt, ampX, ampY, freq) {
  const tx = b.baseX + Math.sin(b.t * freq) * ampX;
  const ty = b.baseY + Math.sin(b.t * freq * 0.7 + 1.3) * ampY;
  b.x += (tx - b.x) * Math.min(1, dt * 2.2);
  b.y += (ty - b.y) * Math.min(1, dt * 2.2);
}

/** Enrage check: under 25% HP the boss speeds up and the flag sticks. */
function checkEnrage(b) {
  if (!b.enraged && b.hp <= b.maxHp * 0.25) {
    b.enraged = true;
    b.attackTimer = Math.min(b.attackTimer, 0.4);
    return true;
  }
  return false;
}

/** Phase index from hp thresholds: [0.66, 0.33] -> phases 0/1/2. */
function phaseFromHp(b) {
  if (b.hp > b.maxHp * 0.66) return 0;
  if (b.hp > b.maxHp * 0.33) return 1;
  return 2;
}

// ---------------------------------------------------------------------------
// BOSSES — the catalog. `phases` is the attack-pattern table the HUD reads:
// each entry names the pattern active in that phase and its pacing.
// ---------------------------------------------------------------------------
export const BOSSES = {
  'magna-coil': {
    id: 'magna-coil',
    name: 'MAGNA-COIL',
    title: 'The Magnetic Ring',
    color: '#ff2e63',
    maxHp: 220,
    r: 64,
    score: 2500,
    intro: 'MAGNA-COIL RISES — MIND THE RINGS',
    phases: [
      { phase: 0, name: 'Spiral Bloom',   desc: 'Slow 3-arm spiral of magnetic bolts.', attackInterval: 1.5,  bulletSpeed: 150 },
      { phase: 1, name: 'Ring Surge',     desc: 'Full radial rings plus drifter summons.', attackInterval: 1.25, bulletSpeed: 175 },
      { phase: 2, name: 'Coil Overdrive', desc: 'Fast 5-arm spiral, rings every third beat.', attackInterval: 0.95, bulletSpeed: 205 },
    ],
    draw(ctx, b) {
      ctx.save();
      ctx.translate(b.x, b.y);
      // outer magnetic ring, rotating
      ctx.rotate(b.t * 0.7);
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        const px = Math.cos(a) * b.r;
        const py = Math.sin(a) * b.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = '#ff2e63';
      ctx.lineWidth = 5;
      ctx.shadowColor = '#ff2e63';
      ctx.shadowBlur = 22;
      ctx.stroke();
      // ring nodes
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * b.r, Math.sin(a) * b.r, 7, 0, TAU);
        ctx.fillStyle = i % 2 === 0 ? '#ffd23e' : '#ffffff';
        ctx.fill();
      }
      ctx.rotate(-b.t * 0.7);
      // core coil: concentric arcs
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.55, 0, TAU);
      ctx.strokeStyle = '#ff7a9e';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.34, b.t * 2, b.t * 2 + Math.PI * 1.4);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
      // eye
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, TAU);
      ctx.fillStyle = b.enraged ? '#ffd23e' : '#ff2e63';
      ctx.shadowBlur = 16;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, TAU);
      ctx.fillStyle = '#1a0510';
      ctx.fill();
      ctx.restore();
    },
    update(b, state, dt) {
      b.t += dt;
      b.phase = phaseFromHp(b);
      const enraged = checkEnrage(b);
      if (enraged) spawnBurstText(state, b.x, b.y - b.r - 14, 'ENRAGED', '#ffd23e');
      hover(b, dt, 150, 34, 0.55);
      const pacing = BOSSES['magna-coil'].phases[b.phase];
      const interval = pacing.attackInterval * (b.enraged ? 0.7 : 1);
      const bs = pacing.bulletSpeed * bulletSpeedMul(state);
      b.attackTimer -= dt;
      b.pattern = b.phase === 0 ? 'spiral' : b.phase === 1 ? 'ring' : 'overdrive';
      if (b.attackTimer <= 0) {
        b.attackTimer = interval;
        b.shots = (b.shots || 0) + 1;
        if (b.phase === 0) {
          spiralShot(state, b, 3, bs, '#ff2e63', b.t * 0.9);
        } else if (b.phase === 1) {
          radialBurst(state, b.x, b.y, 14, bs, '#ff7a9e', b.t * 0.4);
          if (b.shots % 3 === 0) summonMinions(state, 'drifter', 2, b);
        } else {
          spiralShot(state, b, 5, bs, '#ff2e63', b.t * 1.4);
          if (b.shots % 3 === 0) radialBurst(state, b.x, b.y, 18, bs * 0.9, '#ffd23e', b.t);
          if (b.shots % 4 === 0) summonMinions(state, 'drifter', 2, b);
        }
      }
      // slow magnetic pull on the player when close (phase 2)
      if (b.phase === 2 && state.player) {
        const dx = b.x - state.player.x;
        const dy = b.y - state.player.y;
        const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        if (d < 260) {
          state.player.x += (dx / d) * 26 * dt;
          state.player.y += (dy / d) * 26 * dt;
        }
      }
    },
  },

  'hexa-queen': {
    id: 'hexa-queen',
    name: 'HEXA-QUEEN',
    title: 'The Sixfold Sovereign',
    color: '#b98cff',
    maxHp: 340,
    r: 70,
    score: 2500,
    intro: 'HEXA-QUEEN DESCENDS — SIX WAYS TO DIE',
    phases: [
      { phase: 0, name: 'Hex Burst',    desc: '6-way radial bursts, two rings staggered.', attackInterval: 1.7,  bulletSpeed: 165 },
      { phase: 1, name: 'Seeker Court', desc: 'Radial bursts plus seeker spawns from the flanks.', attackInterval: 1.45, bulletSpeed: 185 },
      { phase: 2, name: 'Royal Spiral', desc: 'Twin 6-arm spirals, seekers every fourth beat.', attackInterval: 1.1,  bulletSpeed: 210 },
    ],
    draw(ctx, b) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.t * 0.45);
      // hexagonal crown hull
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const px = Math.cos(a) * b.r;
        const py = Math.sin(a) * b.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#b98cff';
      ctx.strokeStyle = '#e9dcff';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#b98cff';
      ctx.shadowBlur = 24;
      ctx.fill();
      ctx.stroke();
      // crown spikes
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * b.r * 0.92, Math.sin(a) * b.r * 0.92);
        ctx.lineTo(Math.cos(a) * b.r * 1.28, Math.sin(a) * b.r * 1.28);
        ctx.lineTo(Math.cos(a + 0.18) * b.r * 0.92, Math.sin(a + 0.18) * b.r * 0.92);
        ctx.closePath();
        ctx.fillStyle = '#ffd23e';
        ctx.fill();
      }
      ctx.rotate(-b.t * 0.45);
      // inner hex + rotating gem
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6;
        const px = Math.cos(a) * b.r * 0.52;
        const py = Math.sin(a) * b.r * 0.52;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = '#2b1245';
      ctx.lineWidth = 3;
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.save();
      ctx.rotate(b.t * 2.1);
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(11, 0);
      ctx.lineTo(0, 16);
      ctx.lineTo(-11, 0);
      ctx.closePath();
      ctx.fillStyle = b.enraged ? '#ffd23e' : '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 18;
      ctx.fill();
      ctx.restore();
      ctx.restore();
    },
    update(b, state, dt) {
      b.t += dt;
      b.phase = phaseFromHp(b);
      const enraged = checkEnrage(b);
      if (enraged) spawnBurstText(state, b.x, b.y - b.r - 14, 'ENRAGED', '#ffd23e');
      hover(b, dt, 190, 44, 0.5);
      const pacing = BOSSES['hexa-queen'].phases[b.phase];
      const interval = pacing.attackInterval * (b.enraged ? 0.7 : 1);
      const bs = pacing.bulletSpeed * bulletSpeedMul(state);
      b.attackTimer -= dt;
      b.pattern = b.phase === 0 ? 'hex-burst' : b.phase === 1 ? 'seeker-court' : 'royal-spiral';
      if (b.attackTimer <= 0) {
        b.attackTimer = interval;
        b.shots = (b.shots || 0) + 1;
        if (b.phase === 0) {
          radialBurst(state, b.x, b.y, 6, bs, '#b98cff', b.t * 0.5, 7);
          // staggered second ring, offset by half a step
          radialBurst(state, b.x, b.y, 6, bs * 0.82, '#e9dcff', b.t * 0.5 + Math.PI / 6, 6);
        } else if (b.phase === 1) {
          radialBurst(state, b.x, b.y, 12, bs, '#b98cff', b.t * 0.35);
          if (b.shots % 2 === 0) {
            summonMinions(state, 'seeker', 1, b);
            // flank seeker from the opposite edge for a pincer feel
            const flank = spawnEnemy(state._rng || Math.random, 'seeker', b.x < FIELD.width / 2 ? FIELD.width - 60 : 60, 90, { elite: false });
            state.enemies.push(flank);
          }
        } else {
          spiralShot(state, b, 6, bs, '#b98cff', b.t * 1.1);
          spiralShot(state, b, 6, bs * 0.85, '#e9dcff', -b.t * 1.1 + Math.PI / 6);
          if (b.shots % 4 === 0) summonMinions(state, 'seeker', 2, b);
        }
      }
    },
  },

  'void-keeper': {
    id: 'void-keeper',
    name: 'VOID-KEEPER',
    title: 'The Vault Itself',
    color: '#7a5cff',
    maxHp: 520,
    r: 78,
    score: 2500,
    intro: 'VOID-KEEPER AWAKENS — THE VAULT ITSELF FIGHTS BACK',
    phases: [
      { phase: 0, name: 'Curtain Call',  desc: 'Screen-wide bullet curtains from the top edge.', attackInterval: 1.9,  bulletSpeed: 170 },
      { phase: 1, name: 'Sweeping Dark', desc: 'Sweeping aimed fans + curtains; the keeper strafes.', attackInterval: 1.6,  bulletSpeed: 195 },
      { phase: 2, name: 'Event Horizon', desc: 'Enraged: dense curtains, spiral cores, aimed fans. Survive.', attackInterval: 1.15, bulletSpeed: 225 },
    ],
    draw(ctx, b) {
      ctx.save();
      ctx.translate(b.x, b.y);
      // event-horizon halo: pulsing dark ring with violet rim
      const pulse = 1 + Math.sin(b.t * 2.4) * 0.05;
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 1.18 * pulse, 0, TAU);
      ctx.strokeStyle = b.enraged ? '#ff2e63' : '#7a5cff';
      ctx.lineWidth = 4;
      ctx.shadowColor = b.enraged ? '#ff2e63' : '#7a5cff';
      ctx.shadowBlur = 30;
      ctx.stroke();
      // rotating void shards
      ctx.rotate(-b.t * 0.6);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * b.r * 0.78, Math.sin(a) * b.r * 0.78);
        ctx.lineTo(Math.cos(a + 0.12) * b.r * 1.08, Math.sin(a + 0.12) * b.r * 1.08);
        ctx.lineTo(Math.cos(a + 0.3) * b.r * 0.78, Math.sin(a + 0.3) * b.r * 0.78);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? '#3d2b8f' : '#5b3fd4';
        ctx.fill();
      }
      ctx.rotate(b.t * 0.6);
      // core: black hole with violet accretion ring
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.55, 0, TAU);
      ctx.fillStyle = '#07030f';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.55, b.t * 3, b.t * 3 + Math.PI * 1.5);
      ctx.strokeStyle = '#c9b8ff';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.2, 0, TAU);
      ctx.fillStyle = b.enraged ? '#ffd23e' : '#ffffff';
      ctx.shadowBlur = 20;
      ctx.fill();
      ctx.restore();
    },
    update(b, state, dt) {
      b.t += dt;
      b.phase = phaseFromHp(b);
      const enraged = checkEnrage(b);
      if (enraged) spawnBurstText(state, b.x, b.y - b.r - 14, 'EVENT HORIZON — ENRAGED', '#ff2e63');
      // phase 1+: the keeper strafes wide across the top of the arena
      const ampX = b.phase === 0 ? 150 : 320;
      hover(b, dt, ampX, 30, b.phase === 2 ? 0.85 : 0.5);
      const pacing = BOSSES['void-keeper'].phases[b.phase];
      const interval = pacing.attackInterval * (b.enraged ? 0.65 : 1);
      const bs = pacing.bulletSpeed * bulletSpeedMul(state);
      b.attackTimer -= dt;
      b.pattern = b.phase === 0 ? 'curtain' : b.phase === 1 ? 'sweep' : 'horizon';
      if (b.attackTimer <= 0) {
        b.attackTimer = interval;
        b.shots = (b.shots || 0) + 1;
        if (b.phase === 0) {
          curtain(state, 9, bs, '#7a5cff');
        } else if (b.phase === 1) {
          curtain(state, 11, bs, '#7a5cff');
          aimedFan(state, b, 5, bs * 1.05, '#c9b8ff');
        } else {
          curtain(state, 14, bs, '#ff2e63');
          spiralShot(state, b, 4, bs * 0.9, '#c9b8ff', b.t * 1.6);
          if (b.shots % 2 === 0) aimedFan(state, b, 7, bs * 1.1, '#ffd23e');
        }
      }
      // phase 2 gravity well: gently drags the player toward the keeper
      if (b.phase === 2 && state.player) {
        const dx = b.x - state.player.x;
        const dy = b.y - state.player.y;
        const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        if (d < 320) {
          state.player.x += (dx / d) * 34 * dt;
          state.player.y += (dy / d) * 34 * dt;
        }
      }
    },
  },
};

/** Bullet curtain: a row of slow bolts raining from the top edge. */
function curtain(state, n, speed, color) {
  const rnd = state._rng || Math.random;
  const gap = FIELD.width / (n + 1);
  for (let i = 0; i < n; i++) {
    const x = gap * (i + 1) + (rnd() - 0.5) * 36;
    pushBullet(state, x, -12, (rnd() - 0.5) * 30, speed, 7, color);
  }
}

/** Aimed fan: k bolts spread around the vector to the player. */
function aimedFan(state, b, k, speed, color) {
  if (!state.player) return;
  const base = aimAt(b, state.player.x, state.player.y, speed);
  const baseAngle = Math.atan2(base.vy, base.vx);
  const spread = 0.16;
  for (let i = 0; i < k; i++) {
    const off = (i - (k - 1) / 2) * spread;
    const a = baseAngle + off;
    pushBullet(state, b.x, b.y + b.r * 0.4, Math.cos(a) * speed, Math.sin(a) * speed, 6, color);
  }
}

/** Summon n minions of a type at the boss's flanks. */
function summonMinions(state, typeId, n, b) {
  for (let i = 0; i < n; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const m = spawnEnemy(state._rng || Math.random, typeId, clamp(b.x + side * (b.r + 30), 30, FIELD.width - 30), b.y + 20, { elite: false });
    state.enemies.push(m);
  }
}

function spawnBurstText(state, x, y, text, color) {
  if (!state.texts) state.texts = [];
  state.texts.push({ x, y, vy: -40, text, color: color || '#ffffff', t: 0, life: 1.4 });
}

export const BOSS_ORDER = ['magna-coil', 'hexa-queen', 'void-keeper'];

export function getBossDef(idOrIndex) {
  if (typeof idOrIndex === 'number') {
    const id = BOSS_ORDER[idOrIndex];
    return BOSSES[id] || null;
  }
  return BOSSES[idOrIndex] || null;
}

export function bossIds() {
  return BOSS_ORDER.slice();
}

// ---------------------------------------------------------------------------
// spawnBoss(state, index) — create boss `index` (0..2) and register it.
// The boss enters from the top center and settles at its home point.
// Sets state.bossActive = true. Returns the boss object.
// ---------------------------------------------------------------------------
export function spawnBoss(state, index) {
  const def = getBossDef(index);
  if (!def) return null;
  const boss = {
    id: def.id,
    name: def.name,
    x: FIELD.width / 2,
    y: -90,
    baseX: FIELD.width / 2,
    baseY: 150,
    hp: def.maxHp,
    maxHp: def.maxHp,
    r: def.r,
    score: def.score,
    color: def.color,
    phase: 0,
    attackTimer: 1.6,
    pattern: 'intro',
    t: 0,
    shots: 0,
    enraged: false,
    entering: true,
    flash: 0,
    index,
  };
  state.bosses.push(boss);
  state.bossActive = true;
  state.bossIndex = index;
  if (!state.texts) state.texts = [];
  state.texts.push({
    x: FIELD.width / 2, y: 300, vy: -18,
    text: def.intro, color: def.color, t: 0, life: 2.2,
  });
  return boss;
}

/** Draw one boss through its catalog draw function (+ hit flash + hp arc). */
export function drawBoss(ctx, b) {
  const def = getBossDef(b.id);
  if (def && def.draw) def.draw(ctx, b);
  if (b.flash > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.7, b.flash * 2);
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }
  // hp arc above the boss: a thin ring showing remaining health
  ctx.save();
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.r + 12, -Math.PI / 2, -Math.PI / 2 + TAU * (b.hp / b.maxHp));
  ctx.strokeStyle = b.enraged ? '#ffd23e' : b.color;
  ctx.lineWidth = 4;
  ctx.shadowColor = b.color;
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.restore();
}

/**
 * updateBosses(state, dt) — move and attack every live boss.
 * Entering bosses glide down to baseY before their pattern clock starts.
 * Does not remove dead bosses; world.js sweeps hp<=0 and awards the kill.
 */
export function updateBosses(state, dt) {
  for (const b of state.bosses) {
    if (!b || b.gone) continue;
    if (b.flash > 0) b.flash = Math.max(0, b.flash - dt);
    if (b.entering) {
      b.t += dt;
      b.y += 170 * dt;
      if (b.y >= b.baseY) {
        b.y = b.baseY;
        b.entering = false;
        b.attackTimer = 1.0;
      }
      continue;
    }
    const def = getBossDef(b.id);
    if (def && def.update) def.update(b, state, dt);
  }
}

/** Remove dead/gone bosses from state.bosses in place. Returns count removed. */
export function sweepBosses(state) {
  let removed = 0;
  for (let i = state.bosses.length - 1; i >= 0; i--) {
    if (state.bosses[i].gone) {
      state.bosses.splice(i, 1);
      removed++;
    }
  }
  if (state.bosses.length === 0) state.bossActive = false;
  return removed;
}

/** The currently active boss (first live one), or null. */
export function activeBoss(state) {
  for (const b of state.bosses) {
    if (b && !b.gone) return b;
  }
  return null;
}

// ============================================================================
// BOSS CODEX + ATTACK PRESETS — lore, weaknesses and the pattern tables
// the HUD/codex screens read. The live patterns are in BOSSES above; this
// section is the reference data that explains them.
// ============================================================================

/**
 * BOSS_CODEX — one entry per boss. `weakness` is the exploitable behavior,
 * `tells` are the telegraphs a pilot can read, `phases` restates the
 * hp thresholds and pacing in plain numbers for the codex screen.
 */
export const BOSS_CODEX = {
  'magna-coil': {
    id: 'magna-coil',
    name: 'MAGNA-COIL',
    title: 'The Magnetic Ring',
    color: '#ff2e63',
    maxHp: 220,
    lore: 'The Vault’s first warden was not built — it was grown, one magnetized ring at a time, around a core that never stops spinning. It does not hate you. It does not notice you. It simply turns, and the turning throws off spirals of charged shot, and the shot is your problem now. Pilots who beat it say the trick is to stop watching the rings and start watching the gaps between them.',
    weakness: 'Its spiral arms rotate at a fixed rate — the gaps are always in the same place relative to the boss clock. Orbit at mid-range and the spiral becomes a revolving door you can walk through.',
    tells: [
      'A slow 3-arm spiral means phase 1: the arms are wide and lazy.',
      'A full ring with a gold flash means phase 2: drifters are coming with it.',
      'When the core eye turns gold, it is enraged — the spiral doubles in arms and the pull starts.',
    ],
    phases: [
      { phase: 0, hpAbove: '66%', pattern: 'Spiral Bloom', interval: 1.5, bulletSpeed: 150, note: 'Three slow spiral arms. Learn the rhythm here.' },
      { phase: 1, hpAbove: '33%', pattern: 'Ring Surge', interval: 1.25, bulletSpeed: 175, note: 'Radial rings plus drifter summons every third beat.' },
      { phase: 2, hpAbove: '0%', pattern: 'Coil Overdrive', interval: 0.95, bulletSpeed: 205, note: 'Five fast arms, rings every third beat, magnetic pull under 260px.' },
    ],
    summons: ['drifter'],
    enrageAt: '25% HP',
    enrageEffect: 'Attack interval x0.7, spiral arms 3 -> 5, magnetic pull active.',
    killQuote: 'THE RING UNWINDS. THE CORE GOES QUIET.',
    tip: 'Stay at mid-range and circle — never sit directly below it during a ring.',
  },
  'hexa-queen': {
    id: 'hexa-queen',
    name: 'HEXA-QUEEN',
    title: 'The Sixfold Sovereign',
    color: '#b98cff',
    maxHp: 340,
    lore: 'Six sides, six spikes, six ways to die — the Queen counts her reign in geometry. She was the Vault’s treasurer once, and she still audits every pilot in bullets: six at a time, two rings staggered, always exact, always on time. Her court is seekers, and her court never leaves her side for long.',
    weakness: 'Her bursts are always sixfold and always symmetric — the safe lanes are the diagonals between the six spokes. Sit on a diagonal and the whole burst misses you by design.',
    tells: [
      'Twin staggered rings mean phase 1: the second ring is offset by half a step.',
      'A seeker spawning from the flank means phase 2: check both edges, not just the boss.',
      'Twin counter-rotating spirals mean phase 3: pick a diagonal and hold it.',
    ],
    phases: [
      { phase: 0, hpAbove: '66%', pattern: 'Hex Burst', interval: 1.7, bulletSpeed: 165, note: 'Two staggered 6-way rings. The diagonals are safe.' },
      { phase: 1, hpAbove: '33%', pattern: 'Seeker Court', interval: 1.45, bulletSpeed: 185, note: '12-way rings plus seeker spawns from the flanks.' },
      { phase: 2, hpAbove: '0%', pattern: 'Royal Spiral', interval: 1.1, bulletSpeed: 210, note: 'Twin 6-arm counter-rotating spirals, seekers every fourth beat.' },
    ],
    summons: ['seeker'],
    enrageAt: '25% HP',
    enrageEffect: 'Attack interval x0.7, spiral arms double, gem turns gold.',
    killQuote: 'THE CROWN CRACKS. THE COURT SCATTERS.',
    tip: 'Diagonals are safe lanes. Never chase the Queen across the grid — let her come to your lane.',
  },
  'void-keeper': {
    id: 'void-keeper',
    name: 'VOID-KEEPER',
    title: 'The Vault Itself',
    color: '#7a5cff',
    maxHp: 520,
    lore: 'The final warden is not a machine and not a creature. It is the Vault’s own immune system: a hole in the grid with opinions. It does not attack you — it rearranges the sky until there is no sky left that is not bullets, and then it waits to see whether you are still flying. Every pilot who has beaten it describes the same moment: the curtain parts, the fan misses, and for one second the whole arena is quiet.',
    weakness: 'Its curtains rain from the top edge in even rows — the gaps are widest near the bottom corners. Its gravity well only reaches 320px; outside that, you are free.',
    tells: [
      'A rain of bolts from the top edge means a curtain: drift to a bottom corner.',
      'A fan of violet bolts means it is aiming at you: move sideways, not up.',
      'When the halo turns red, the event horizon is open — nothing is safe except the far corners.',
    ],
    phases: [
      { phase: 0, hpAbove: '66%', pattern: 'Curtain Call', interval: 1.9, bulletSpeed: 170, note: 'Screen-wide curtains from the top edge. Bottom corners are safe.' },
      { phase: 1, hpAbove: '33%', pattern: 'Sweeping Dark', interval: 1.6, bulletSpeed: 195, note: 'Curtains plus aimed fans; the keeper strafes wide.' },
      { phase: 2, hpAbove: '0%', pattern: 'Event Horizon', interval: 1.15, bulletSpeed: 225, note: 'Enraged: dense curtains, spiral cores, aimed fans, gravity well to 320px.' },
    ],
    summons: [],
    enrageAt: '25% HP',
    enrageEffect: 'Attack interval x0.65, bullet speed up, gravity well active, halo turns red.',
    killQuote: 'THE HOLE CLOSES. THE VAULT IS YOURS.',
    tip: 'Bottom corners during curtains, sideways during fans, and save the nova for phase 3.',
  },
};

export function getBossCodex(id) {
  return BOSS_CODEX[id] || null;
}

export function bossCodexEntries() {
  return BOSS_ORDER.map((id) => BOSS_CODEX[id]);
}

/**
 * ATTACK_PRESETS — the reusable bullet-pattern recipes bosses draw from.
 * Each preset is data: the live code in BOSSES.*.update() implements the
 * same shapes, and the codex renders these numbers for the player.
 */
export const ATTACK_PRESETS = {
  spiral: {
    name: 'Spiral',
    desc: 'N arms rotating over time; gaps drift with the boss clock.',
    params: { arms: '3-6', bulletSpeed: '150-225', rotation: '0.9-1.6 rad/s' },
    counter: 'Orbit at mid-range and walk through the gaps as they rotate past.',
  },
  ring: {
    name: 'Radial Ring',
    desc: 'A full circle of bolts fired at once; the only safe spot is between spokes.',
    params: { count: '12-18', bulletSpeed: '165-205', stagger: 'optional second ring offset by half a step' },
    counter: 'Sit between two spokes and do not move until the ring passes.',
  },
  hexBurst: {
    name: 'Hex Burst',
    desc: 'Six-way bursts, often in two staggered rings.',
    params: { count: 6, rings: 2, bulletSpeed: '165-210' },
    counter: 'The diagonals between spokes are always safe. Hold a diagonal.',
  },
  curtain: {
    name: 'Bullet Curtain',
    desc: 'A row of slow bolts raining from the top edge across the whole width.',
    params: { count: '9-14', bulletSpeed: '170-225', spread: 'full width with jitter' },
    counter: 'Drift to a bottom corner; the gaps are widest there.',
  },
  aimedFan: {
    name: 'Aimed Fan',
    desc: 'A spread of bolts centered on the vector to the player.',
    params: { count: '5-7', spread: '0.16 rad per bolt', bulletSpeed: '185-250' },
    counter: 'Move sideways as it fires — the fan goes where you were.',
  },
  summon: {
    name: 'Summon',
    desc: 'The boss calls minions to its flanks.',
    params: { types: 'drifter / seeker', count: '1-2 per call', cadence: 'every 2-4 beats' },
    counter: 'Kill the summons fast; they are worth points and they thin the pattern.',
  },
};

/** Intro script lines shown when each boss enters (staggered by the renderer). */
export const BOSS_INTRO_SCRIPT = {
  'magna-coil': [
    'SOMETHING IS TURNING IN THE DARK.',
    'MAGNA-COIL RISES — MIND THE RINGS.',
    'THE FIRST WARDEN DOES NOT HATE YOU. IT DOES NOT NOTICE YOU.',
  ],
  'hexa-queen': [
    'SIX SIDES. SIX SPIKES. SIX WAYS TO DIE.',
    'HEXA-QUEEN DESCENDS — THE COURT IS WITH HER.',
    'THE TREASURER AUDITS IN BULLETS. SIX AT A TIME.',
  ],
  'void-keeper': [
    'THE GRID GOES QUIET.',
    'VOID-KEEPER AWAKENS — THE VAULT ITSELF FIGHTS BACK.',
    'THERE IS NO SKY LEFT THAT IS NOT BULLETS. FLY ANYWAY.',
  ],
};

/** Outro lines shown when each boss dies. */
export const BOSS_OUTRO_SCRIPT = {
  'magna-coil': 'THE RING UNWINDS. THE CORE GOES QUIET.',
  'hexa-queen': 'THE CROWN CRACKS. THE COURT SCATTERS.',
  'void-keeper': 'THE HOLE CLOSES. THE VAULT IS YOURS.',
};

/** Phase HP thresholds shared by all bosses (fraction of maxHp). */
export const BOSS_PHASE_THRESHOLDS = [0.66, 0.33];
export const BOSS_ENRAGE_THRESHOLD = 0.25;

/** Boss intro durations: how long the entrance glide + banner lasts. */
export const BOSS_INTRO = {
  glideSpeed: 170,
  homeY: 150,
  bannerLife: 2.2,
};

// ============================================================================
// BOSS ATTACK SCRIPTS + REWARDS — timed per-phase sequences and payouts.
// A script is the boss's choreography written out beat by beat:
// [{ at, action, params }] with `at` in seconds after the phase starts.
// The live update() code implements the same patterns; the script is the
// reference the codex renders and the tuning doc the team balances from.
// ============================================================================

/**
 * BOSS_SCRIPTS — one script per boss per phase. `loop` means the sequence
 * repeats until the phase ends. Times are relative to the phase start.
 */
export const BOSS_SCRIPTS = {
  'magna-coil': {
    phase0: {
      name: 'Spiral Bloom',
      loop: true,
      beats: [
        { at: 0.0, action: 'spiral', params: { arms: 3, speed: 150, rotation: 0.9 } },
        { at: 1.5, action: 'spiral', params: { arms: 3, speed: 150, rotation: 0.9 } },
        { at: 3.0, action: 'spiral', params: { arms: 3, speed: 150, rotation: 0.9 } },
        { at: 4.5, action: 'hover-shift', params: { dx: 120 } },
      ],
    },
    phase1: {
      name: 'Ring Surge',
      loop: true,
      beats: [
        { at: 0.0, action: 'ring', params: { count: 14, speed: 175 } },
        { at: 1.25, action: 'ring', params: { count: 14, speed: 175 } },
        { at: 2.5, action: 'ring', params: { count: 14, speed: 175 } },
        { at: 3.75, action: 'summon', params: { type: 'drifter', count: 2 } },
        { at: 5.0, action: 'ring', params: { count: 14, speed: 175 } },
      ],
    },
    phase2: {
      name: 'Coil Overdrive',
      loop: true,
      beats: [
        { at: 0.0, action: 'spiral', params: { arms: 5, speed: 205, rotation: 1.4 } },
        { at: 0.95, action: 'spiral', params: { arms: 5, speed: 205, rotation: 1.4 } },
        { at: 1.9, action: 'ring', params: { count: 18, speed: 185 } },
        { at: 2.85, action: 'spiral', params: { arms: 5, speed: 205, rotation: 1.4 } },
        { at: 3.8, action: 'summon', params: { type: 'drifter', count: 2 } },
        { at: 4.75, action: 'magnet-pull', params: { radius: 260, force: 26 } },
      ],
    },
  },
  'hexa-queen': {
    phase0: {
      name: 'Hex Burst',
      loop: true,
      beats: [
        { at: 0.0, action: 'hex-burst', params: { count: 6, rings: 2, speed: 165 } },
        { at: 1.7, action: 'hex-burst', params: { count: 6, rings: 2, speed: 165 } },
        { at: 3.4, action: 'hover-shift', params: { dx: -150 } },
        { at: 5.1, action: 'hex-burst', params: { count: 6, rings: 2, speed: 165 } },
      ],
    },
    phase1: {
      name: 'Seeker Court',
      loop: true,
      beats: [
        { at: 0.0, action: 'ring', params: { count: 12, speed: 185 } },
        { at: 1.45, action: 'summon', params: { type: 'seeker', count: 1 } },
        { at: 2.9, action: 'ring', params: { count: 12, speed: 185 } },
        { at: 4.35, action: 'flank-seeker', params: { count: 1 } },
        { at: 5.8, action: 'ring', params: { count: 12, speed: 185 } },
      ],
    },
    phase2: {
      name: 'Royal Spiral',
      loop: true,
      beats: [
        { at: 0.0, action: 'twin-spiral', params: { arms: 6, speed: 210, rotation: 1.1 } },
        { at: 1.1, action: 'twin-spiral', params: { arms: 6, speed: 210, rotation: 1.1 } },
        { at: 2.2, action: 'twin-spiral', params: { arms: 6, speed: 210, rotation: 1.1 } },
        { at: 3.3, action: 'summon', params: { type: 'seeker', count: 2 } },
        { at: 4.4, action: 'twin-spiral', params: { arms: 6, speed: 210, rotation: 1.1 } },
      ],
    },
  },
  'void-keeper': {
    phase0: {
      name: 'Curtain Call',
      loop: true,
      beats: [
        { at: 0.0, action: 'curtain', params: { count: 9, speed: 170 } },
        { at: 1.9, action: 'curtain', params: { count: 9, speed: 170 } },
        { at: 3.8, action: 'hover-shift', params: { dx: 200 } },
        { at: 5.7, action: 'curtain', params: { count: 9, speed: 170 } },
      ],
    },
    phase1: {
      name: 'Sweeping Dark',
      loop: true,
      beats: [
        { at: 0.0, action: 'curtain', params: { count: 11, speed: 195 } },
        { at: 1.6, action: 'aimed-fan', params: { count: 5, speed: 205 } },
        { at: 3.2, action: 'curtain', params: { count: 11, speed: 195 } },
        { at: 4.8, action: 'aimed-fan', params: { count: 5, speed: 205 } },
        { at: 6.4, action: 'hover-shift', params: { dx: -260 } },
      ],
    },
    phase2: {
      name: 'Event Horizon',
      loop: true,
      beats: [
        { at: 0.0, action: 'curtain', params: { count: 14, speed: 225 } },
        { at: 1.15, action: 'spiral', params: { arms: 4, speed: 200, rotation: 1.6 } },
        { at: 2.3, action: 'aimed-fan', params: { count: 7, speed: 250 } },
        { at: 3.45, action: 'curtain', params: { count: 14, speed: 225 } },
        { at: 4.6, action: 'spiral', params: { arms: 4, speed: 200, rotation: 1.6 } },
        { at: 5.75, action: 'gravity-well', params: { radius: 320, force: 34 } },
      ],
    },
  },
};

export function bossScript(bossId, phase) {
  const scripts = BOSS_SCRIPTS[bossId];
  if (!scripts) return null;
  return scripts[`phase${phase}`] || null;
}

/** Boss reward table: what each boss pays on death (before multipliers). */
export const BOSS_REWARDS = {
  'magna-coil': { score: 2500, coins: 24, relic: true, intermission: { heal: 1, coins: 60, score: 1000, shop: true } },
  'hexa-queen': { score: 2500, coins: 24, relic: true, intermission: { heal: 2, coins: 90, score: 1500, shop: true } },
  'void-keeper': { score: 2500, coins: 24, relic: true, victory: { coins: 150, score: 5000 } },
};

export function bossReward(bossId) {
  return BOSS_REWARDS[bossId] || BOSS_REWARDS['magna-coil'];
}

/** HP bar segments: the boss bar is drawn in 4 segments (codex + HUD). */
export function bossHpSegments(boss) {
  const segs = 4;
  const per = boss.maxHp / segs;
  const out = [];
  for (let i = 0; i < segs; i++) {
    const lo = i * per;
    const hi = (i + 1) * per;
    out.push({
      index: i,
      from: Math.round(lo),
      to: Math.round(hi),
      filled: Math.max(0, Math.min(1, (boss.hp - lo) / per)),
    });
  }
  return out;
}

/** Danger rating for the HUD: 1-5 skulls by boss + phase + enrage. */
export function bossDanger(boss) {
  const base = boss.id === 'magna-coil' ? 2 : boss.id === 'hexa-queen' ? 3 : 4;
  return Math.min(5, base + boss.phase + (boss.enraged ? 1 : 0));
}

// ============================================================================
// BOSS BALANCE TABLES — the tuning reference: bullet speeds, HP, pacing
// and rewards per boss per phase, in one place for balancing passes.
// ============================================================================

/**
 * BOSS_BALANCE — every number that decides how hard a boss feels, per
 * phase: attack interval, bullet speed, summon cadence, movement amplitude
 * and the score/coin payout. The live code reads BOSSES.*.phases; this
 * table is the single source the team balances from.
 */
export const BOSS_BALANCE = {
  'magna-coil': {
    phases: [
      { phase: 0, interval: 1.5, bulletSpeed: 150, summonEvery: 0, moveAmpX: 150, moveAmpY: 34, pull: 0 },
      { phase: 1, interval: 1.25, bulletSpeed: 175, summonEvery: 3, moveAmpX: 150, moveAmpY: 34, pull: 0 },
      { phase: 2, interval: 0.95, bulletSpeed: 205, summonEvery: 4, moveAmpX: 150, moveAmpY: 34, pull: 26 },
    ],
    enrage: { intervalMul: 0.7, speedMul: 1.0 },
    hp: 220,
    contactDamage: 1,
    reward: { score: 2500, coins: 24 },
  },
  'hexa-queen': {
    phases: [
      { phase: 0, interval: 1.7, bulletSpeed: 165, summonEvery: 0, moveAmpX: 190, moveAmpY: 44, pull: 0 },
      { phase: 1, interval: 1.45, bulletSpeed: 185, summonEvery: 2, moveAmpX: 190, moveAmpY: 44, pull: 0 },
      { phase: 2, interval: 1.1, bulletSpeed: 210, summonEvery: 4, moveAmpX: 190, moveAmpY: 44, pull: 0 },
    ],
    enrage: { intervalMul: 0.7, speedMul: 1.0 },
    hp: 340,
    contactDamage: 1,
    reward: { score: 2500, coins: 24 },
  },
  'void-keeper': {
    phases: [
      { phase: 0, interval: 1.9, bulletSpeed: 170, summonEvery: 0, moveAmpX: 150, moveAmpY: 30, pull: 0 },
      { phase: 1, interval: 1.6, bulletSpeed: 195, summonEvery: 0, moveAmpX: 320, moveAmpY: 30, pull: 0 },
      { phase: 2, interval: 1.15, bulletSpeed: 225, summonEvery: 0, moveAmpX: 320, moveAmpY: 30, pull: 34 },
    ],
    enrage: { intervalMul: 0.65, speedMul: 1.0 },
    hp: 520,
    contactDamage: 1,
    reward: { score: 2500, coins: 24 },
  },
};

export function bossBalance(bossId) {
  return BOSS_BALANCE[bossId] || null;
}

export function bossPhaseBalance(bossId, phase) {
  const b = BOSS_BALANCE[bossId];
  if (!b) return null;
  return b.phases[phase] || b.phases[b.phases.length - 1];
}

/** Minion summon tables: what each boss calls, and how often per phase. */
export const BOSS_SUMMON_TABLES = {
  'magna-coil': [
    { phase: 0, type: null, every: 0 },
    { phase: 1, type: 'drifter', every: 3, count: 2 },
    { phase: 2, type: 'drifter', every: 4, count: 2 },
  ],
  'hexa-queen': [
    { phase: 0, type: null, every: 0 },
    { phase: 1, type: 'seeker', every: 2, count: 1 },
    { phase: 2, type: 'seeker', every: 4, count: 2 },
  ],
  'void-keeper': [
    { phase: 0, type: null, every: 0 },
    { phase: 1, type: null, every: 0 },
    { phase: 2, type: null, every: 0 },
  ],
};

export function bossSummonFor(bossId, phase) {
  const table = BOSS_SUMMON_TABLES[bossId] || [];
  return table[phase] || { phase, type: null, every: 0 };
}

// ============================================================================
// BOSS TAUNTS — mid-fight lines, one per boss per phase, rotated by the
// renderer as the fight goes on. Taunts are flavor only; they never affect
// the simulation.
// ============================================================================

/** Mid-fight taunts, keyed by boss and phase. */
export const BOSS_TAUNTS = {
  'magna-coil': {
    0: [
      'THE RING TURNS. YOU TURN WITH IT.',
      'SPIRALS ARE JUST CIRCLES THAT GOT AMBITIOUS.',
      'YOU FLY IN CIRCLES. SO DO I. WE ARE THE SAME.',
    ],
    1: [
      'THE RING SURGES. HOLD ON TO SOMETHING.',
      'MY DRIFTERS LIKE YOU. THEY WOULD LIKE TO MEET YOU.',
      'A RING HAS NO END. NEITHER DOES THIS FIGHT.',
    ],
    2: [
      'OVERDRIVE. THE COIL REMEMBERS BEING A STAR.',
      'COME CLOSER. THE MAGNETS ARE HUNGRY.',
      'YOU ARE STILL HERE? HOW RUDE. HOW FUN.',
    ],
  },
  'hexa-queen': {
    0: [
      'SIX SIDES. SIX SPIKES. ONE AUDIT.',
      'THE QUEEN COUNTS IN SIXES. YOU COUNT IN HEARTBEATS.',
      'KNEEL. OR DODGE. THE QUEEN ACCEPTS EITHER.',
    ],
    1: [
      'MY COURT ARRIVES. BE POLITE TO THE SEEKERS.',
      'THE QUEEN DOES NOT MISS. SHE MEASURES.',
      'SIX WAYS TO DIE, AND YOU KEEP CHOOSING NONE OF THEM.',
    ],
    2: [
      'THE CROWN SPINS FASTER. SO DOES THE ROOM.',
      'ROYAL SPIRAL. TRY THE DIAGONALS — THEY ARE SAFE. I TOLD YOU THAT.',
      'YOU ARE STILL FLYING. THE QUEEN IS... IMPRESSED. DO NOT TELL ANYONE.',
    ],
  },
  'void-keeper': {
    0: [
      'THE SKY IS MINE. I AM ONLY LENDING IT TO YOU.',
      'CURTAINS. THE VAULT DRAWS THEM CLOSED.',
      'YOU FLY THROUGH A HOLE AND COMPLAIN ABOUT THE WEATHER.',
    ],
    1: [
      'THE DARK SWEEPS. THE DARK DOES NOT MISS TWICE.',
      'I AIM AT WHERE YOU ARE. YOU ARE NEVER THERE. CURIOUS.',
      'THE KEEPER STRAFES. THE GRID SHRINKS.',
    ],
    2: [
      'EVENT HORIZON. NOTHING LEAVES. NOT EVEN LIGHT. NOT EVEN YOU.',
      'THE HOLE IS HUNGRY AND YOU ARE SMALL AND FAST AND DOOMED.',
      'ONE SECOND OF QUIET. THAT IS ALL I OFFER. TAKE IT.',
    ],
  },
};

/** Pick a taunt for a boss at a phase, rotated by the shot count. */
export function bossTaunt(bossId, phase, n) {
  const table = BOSS_TAUNTS[bossId];
  if (!table) return null;
  const lines = table[phase] || table[0] || [];
  if (lines.length === 0) return null;
  return lines[(n || 0) % lines.length];
}

/** Boss intro camera presets: shake + zoom flavor for the entrance. */
export const BOSS_INTRO_CAMERA = {
  'magna-coil': { shake: 10, flash: '#ff2e63', duration: 1.2 },
  'hexa-queen': { shake: 12, flash: '#b98cff', duration: 1.4 },
  'void-keeper': { shake: 16, flash: '#7a5cff', duration: 1.8 },
};

export function bossIntroCamera(bossId) {
  return BOSS_INTRO_CAMERA[bossId] || { shake: 8, flash: '#ffffff', duration: 1.0 };
}

// ============================================================================
// BOSS FIGHT GUIDES — step-by-step do/don't lists per boss for the dossier.
// ============================================================================

/** Per-boss fight guide: what to do, what not to do, and the loadout. */
export const BOSS_FIGHT_GUIDES = {
  'magna-coil': {
    id: 'magna-coil',
    name: 'MAGNA-COIL',
    difficulty: '2 / 5',
    do: [
      'Orbit at mid-range and walk through the spiral gaps as they rotate.',
      'Kill the summoned drifters the moment they appear — they are free combo.',
      'Stay out of the 260px pull radius in phase 3, or let it drag you into a lane you chose.',
      'Save your dash for the ring beats: one dash clears a whole ring.',
    ],
    dont: [
      'Do not sit directly below the boss during a ring — every spoke converges there.',
      'Do not chase the boss across the grid; let the hover bring it to your lane.',
      'Do not spend the nova in phase 1. The fight is long and the overdrive is the hard part.',
    ],
    loadout: ['rapid-fire', 'thrusters', 'magnet-coil'],
    relics: ['time-dilation', 'twin-core'],
  },
  'hexa-queen': {
    id: 'hexa-queen',
    name: 'HEXA-QUEEN',
    difficulty: '3 / 5',
    do: [
      'Hold a diagonal between the six spokes — the bursts are symmetric by design.',
      'Kill flank seekers the moment they spawn; a pincer is only scary when both sides arrive.',
      'In phase 3, pick a diagonal and hold it through both counter-rotating spirals.',
      'Use the hover-shift beats to reposition: she moves, you move, nobody shoots.',
    ],
    dont: [
      'Do not stand on a spoke. The spokes are where the bullets live.',
      'Do not ignore the flanks — the seeker that kills you comes from the edge, not the boss.',
      'Do not burn the nova on a hex burst. Save it for the royal spiral.',
    ],
    loadout: ['heavy-rounds', 'shield-plating', 'rapid-fire'],
    relics: ['aegis-shard', 'ghost-phase'],
  },
  'void-keeper': {
    id: 'void-keeper',
    name: 'VOID-KEEPER',
    difficulty: '5 / 5',
    do: [
      'Bottom corners during curtains — the gaps are widest there.',
      'Move sideways during aimed fans, never up: the fan goes where you were.',
      'Stay outside the 320px gravity well in phase 3, or budget the drag into your route.',
      'Save the nova for phase 3. Fire it the moment the halo turns red.',
    ],
    dont: [
      'Do not fly up into a curtain to “get it over with” — the curtain is the whole width.',
      'Do not fight the gravity well head-on; it is stronger than your thrusters.',
      'Do not panic when the screen fills. The gaps are real. Breathe. Thread them.',
    ],
    loadout: ['extra-hull', 'thrusters', 'rapid-fire'],
    relics: ['time-dilation', 'phoenix-feather', 'nova-bomb'],
  },
};

export function bossFightGuide(bossId) {
  return BOSS_FIGHT_GUIDES[bossId] || null;
}

// ============================================================================
// BOSS WEAKNESS CHART — the best upgrades and relics per boss, as a matrix
// the dossier screen renders. `rating` is 1-3 (good/better/best).
// ============================================================================

export const BOSS_WEAKNESS_CHART = {
  'magna-coil': {
    upgrades: [
      { id: 'rapid-fire', rating: 3, why: 'Spiral gaps reward volume of fire.' },
      { id: 'thrusters', rating: 3, why: 'Orbit speed is the whole fight.' },
      { id: 'heavy-rounds', rating: 2, why: '220 HP melts fast with damage.' },
      { id: 'magnet-coil', rating: 2, why: 'Drifter summons drop coins — collect them all.' },
    ],
    relics: [
      { id: 'time-dilation', rating: 3, why: 'Slow spirals are walkable spirals.' },
      { id: 'twin-core', rating: 2, why: 'More barrels, more spiral coverage.' },
      { id: 'ghost-phase', rating: 2, why: 'Kill a drifter, phase through the ring.' },
    ],
  },
  'hexa-queen': {
    upgrades: [
      { id: 'heavy-rounds', rating: 3, why: '340 HP needs damage, not volume.' },
      { id: 'shield-plating', rating: 3, why: 'A shield eats one hex burst per wave of the fight.' },
      { id: 'rapid-fire', rating: 2, why: 'Steady damage between bursts.' },
      { id: 'split-shot', rating: 2, why: 'Clears flank seekers while you hold the diagonal.' },
    ],
    relics: [
      { id: 'aegis-shard', rating: 3, why: 'A shield every wave of the fight.' },
      { id: 'ghost-phase', rating: 2, why: 'Seeker kills grant safe seconds.' },
      { id: 'swarm-protocol', rating: 2, why: 'Drones hunt the flank seekers for you.' },
    ],
  },
  'void-keeper': {
    upgrades: [
      { id: 'extra-hull', rating: 3, why: '520 HP of fight. You need the hull to learn it.' },
      { id: 'thrusters', rating: 3, why: 'Curtains demand lateral speed.' },
      { id: 'rapid-fire', rating: 2, why: 'Constant damage during the long phases.' },
      { id: 'heavy-rounds', rating: 2, why: 'Every point of damage shortens the event horizon.' },
    ],
    relics: [
      { id: 'time-dilation', rating: 3, why: 'The single best relic in this fight. Curtains become strolls.' },
      { id: 'phoenix-feather', rating: 3, why: 'A second run inside the hardest fight in the game.' },
      { id: 'nova-bomb', rating: 3, why: 'Fire it the moment the halo turns red.' },
    ],
  },
};

export function bossWeaknessChart(bossId) {
  return BOSS_WEAKNESS_CHART[bossId] || null;
}

// ============================================================================
// BOSS REWARD SUMMARIES — one-line payout summaries for the dossier.
// ============================================================================

/** One-line payout summary per boss (score + coins + relic + intermission). */
export function bossRewardSummary(bossId) {
  const r = bossReward(bossId);
  if (!r) return '';
  if (r.victory) {
    return `+${r.score} pts, +${r.coins} coins, relic, then +${r.victory.score} triumph pts and +${r.victory.coins} coins for clearing the Vault.`;
  }
  const inter = r.intermission;
  return `+${r.score} pts, +${r.coins} coins, relic, then intermission: +${inter.heal} hull, +${inter.coins} coins, +${inter.score} pts, shop opens.`;
}

/** Total Boss Rush payout if all three bosses are defeated (before multipliers). */
export function bossRushTotalPayout() {
  let score = 0;
  let coins = 0;
  for (const id of BOSS_ORDER) {
    const r = bossReward(id);
    score += r.score;
    coins += r.coins;
    if (r.intermission) {
      score += r.intermission.score;
      coins += r.intermission.coins;
    }
    if (r.victory) {
      score += r.victory.score;
      coins += r.victory.coins;
    }
  }
  return { score, coins, relics: 3, note: 'Three boss kills, two intermissions, one victory — before combo and relic multipliers.' };
}

// ============================================================================
// BOSS ARENA NOTES — what the arena itself does during each boss fight.
// (Currently the arena is neutral for all three; the notes record the
// design intent so a future pass can add hazards without guessing.)
// ============================================================================

export const BOSS_ARENA_NOTES = {
  'magna-coil': {
    hazards: 'None — the ring is the hazard. The arena stays a clean 1280x720 grid.',
    cover: 'None. Open grid; use the full width to orbit.',
    note: 'The magnetic pull in phase 3 is the only arena effect, and it comes from the boss, not the floor.',
  },
  'hexa-queen': {
    hazards: 'None — the flanks are the hazard. Seekers spawn from the edges.',
    cover: 'None. The diagonals are safe lanes, not cover.',
    note: 'The Queen strafes wide; the arena never changes, but her position does.',
  },
  'void-keeper': {
    hazards: 'None — the curtains are the hazard. The arena stays open so the player can always reach a corner.',
    cover: 'The bottom corners are the closest thing to cover in the game.',
    note: 'The gravity well in phase 3 is the only arena effect. It reaches 320px from the boss.',
  },
};

export function bossArenaNote(bossId) {
  return BOSS_ARENA_NOTES[bossId] || null;
}
