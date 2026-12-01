/**
 * Neon Vault Arcade — render.js (Builder A, core engine slice)
 *
 * The renderer owns everything the player SEES. It is deliberately
 * separate from the world simulation: given a state object it paints
 * one frame, and it never mutates that state (except for its own
 * private animation caches: starfield drift, twinkle phase, banner
 * timers). That separation is what makes screenshots deterministic:
 * the same state + the same seed paints the same pixels.
 *
 * What it draws, in order (painter's algorithm, back to front):
 *   1. Backdrop — vertical gradient, drifting nebulae, twinkling
 *      starfield, perspective neon grid. The grid scrolls downward
 *      slowly in attract mode and with play speed in a run.
 *   2. Coins, power-ups and pickups (under the ships, so they read as
 *      lying "on" the field).
 *   3. Enemies and bosses, then the player ship, then bullets.
 *   4. Particles and floating score texts (additive glow).
 *   5. HUD — score top-centre, ships top-left, wave top-right, mode
 *      name, coins, combo meter, boss HP bar, chase timer.
 *   6. Banners — wave-clear, boss warning, combo milestones.
 *   7. Non-play screens — delegated to drawOverlay() from screens.js
 *      (Builder C), which paints title / mode-select / pause / help /
 *      shop / game-over over the live (or attract) playfield.
 *
 * Screen shake: the world writes state.shake (px magnitude); the
 * renderer offsets the whole playfield by a decaying random vector
 * each frame and never lets shake move the HUD (the HUD is drawn
 * after the transform is restored, so the score stays readable
 * while the field rattles).
 *
 * Performance: the canvas is 1280x720 and the frame budget is 16ms.
 * All drawing is immediate-mode canvas 2D with cheap primitives
 * (arcs, lines, polygons) and a small number of shadowBlur passes —
 * shadowBlur is the most expensive call here, so it is used on the
 * player, the boss and the score text, and faked with layered alpha
 * strokes everywhere else. No per-frame allocations in the hot path
 * beyond a handful of small objects.
 */

import {
  FIELD,
  COLORS,
  HUD,
  SCREEN_PLAY,
  SCREEN_PAUSED,
  SCREEN_TITLE,
  SCREEN_MODESELECT,
  SCREEN_OVER,
  SCREEN_HELP,
  SCREEN_SHOP,
  MODES,
  BOSSES,
  COMBO_MAX_MULT,
  comboMultiplier,
} from './config.js';
import { drawOverlay } from './screens.js';
import { generateStarfield, generateNebulae } from './random.js';

// ---------------------------------------------------------------------------
// Small canvas helpers (module-private; the world never sees these).
// ---------------------------------------------------------------------------

/** Trace a regular polygon path (does not fill or stroke by itself). */
function polygonPath(ctx, x, y, radius, sides, rotation = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i / sides) * Math.PI * 2;
    const px = x + Math.cos(a) * radius;
    const py = y + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Trace a star (spiky polygon) path: outer/inner radius alternate. */
function starPath(ctx, x, y, outer, inner, points, rotation = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i / (points * 2)) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Fill + stroke a path with a neon edge (two-pass: wide faint, thin bright). */
function neonFillStroke(ctx, fill, stroke, width = 2) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Draw a glowing line (used for grid accents, beams, telegraphs). */
function glowLine(ctx, x1, y1, x2, y2, color, width, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/** Draw text with a soft neon halo (one shadowBlur pass, then crisp fill). */
function neonText(ctx, text, x, y, font, color, glowColor, align = 'center', glow = 14) {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = glow;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Clamp a value into [min, max] (local copy: render never imports world). */
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** Format a score with thousands separators (1,250,000 reads instantly). */
export function formatScore(n) {
  const v = Math.floor(Number(n) || 0);
  return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Format seconds as M:SS for the chase timer. */
export function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}

// ---------------------------------------------------------------------------
// createRenderer
// ---------------------------------------------------------------------------

/**
 * Create a renderer for one canvas.
 *
 * @param {HTMLCanvasElement} canvas - 1280x720 backing store
 * @returns {object} renderer with draw(state, screen, best) and helpers
 */
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Neon Vault Arcade: 2D canvas context unavailable');

  // -- private animation state (never part of the world state) ---------------
  // The starfield is generated from a fixed seed so the backdrop is
  // stable across runs; drift is a function of accumulated time, so
  // the same state.time always paints the same sky.
  const stars = generateStarfield('neon-vault-sky', FIELD.width, FIELD.height, 150, { layers: 3 });
  const nebulae = generateNebulae('neon-vault-nebula', FIELD.width, FIELD.height, 5);
  let gridOffset = 0;        // vertical grid scroll (px)
  let timeAccum = 0;         // seconds of rendered time (for twinkle)
  let shakeX = 0;            // current frame's shake offset
  let shakeY = 0;
  let lastShakeMag = 0;
  // Banner state: the world sets state.banner = { text, sub, until } and
  // the renderer animates it in/out; cleared when its time passes.
  let bannerAlpha = 0;
  let bannerText = '';
  let bannerSub = '';
  // Cached gradient objects (rebuilt only if the canvas size changes).
  let bgGradient = null;
  let gridGradient = null;

  function ensureGradients() {
    if (bgGradient) return;
    bgGradient = ctx.createLinearGradient(0, 0, 0, FIELD.height);
    bgGradient.addColorStop(0, COLORS.bgTop);
    bgGradient.addColorStop(0.55, COLORS.bgMid);
    bgGradient.addColorStop(1, COLORS.bgBottom);
    gridGradient = ctx.createLinearGradient(0, 0, 0, FIELD.height);
    gridGradient.addColorStop(0, 'rgba(34, 230, 255, 0.02)');
    gridGradient.addColorStop(1, 'rgba(34, 230, 255, 0.10)');
  }

  // -- backdrop ---------------------------------------------------------------

  function drawBackground(state, screen, dt) {
    ensureGradients();
    // Base gradient.
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);

    // Nebulae: huge soft radial blobs, drawn additively ('lighter')
    // so overlapping blobs bloom instead of muddying.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const n of nebulae) {
      const driftX = n.x + Math.sin(timeAccum * 0.05 + n.y) * 12 + n.drift * timeAccum * 0.2;
      const g = ctx.createRadialGradient(driftX, n.y, 0, driftX, n.y, Math.max(n.rx, n.ry));
      const col = n.hue === 'cyan' ? '34, 230, 255'
        : n.hue === 'magenta' ? '255, 43, 214'
        : n.hue === 'violet' ? '139, 92, 246' : '59, 130, 246';
      g.addColorStop(0, `rgba(${col}, ${n.alpha})`);
      g.addColorStop(1, `rgba(${col}, 0)`);
      ctx.fillStyle = g;
      ctx.save();
      ctx.translate(driftX, n.y);
      ctx.scale(1, n.ry / n.rx);
      ctx.translate(-driftX, -n.y);
      ctx.fillRect(driftX - n.rx, n.y - n.rx, n.rx * 2, n.rx * 2);
      ctx.restore();
    }
    ctx.restore();

    // Starfield: twinkle via sin(time * speed + phase); drift down
    // slowly (parallax by layer) and wrap at the bottom edge.
    for (const s of stars) {
      const tw = 0.55 + 0.45 * Math.sin(timeAccum * s.tw + s.phase);
      const y = (s.y + timeAccum * s.speed) % FIELD.height;
      ctx.globalAlpha = s.bright * tw;
      ctx.fillStyle = s.r > 1.8 ? COLORS.starBright : COLORS.starDim;
      ctx.beginPath();
      ctx.arc(s.x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Neon grid: vertical lines every 80px, horizontal lines every 60px
    // scrolling downward. Major lines every 4th line glow brighter.
    // A floor "horizon glow" fades the grid in toward the bottom so the
    // field reads as a deep arcade cabinet, not graph paper.
    const cellX = 80;
    const cellY = 60;
    const scroll = gridOffset % cellY;
    ctx.save();
    ctx.fillStyle = gridGradient;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.lineWidth = 1;
    for (let x = 0; x <= FIELD.width; x += cellX) {
      const major = (x / cellX) % 4 === 0;
      ctx.strokeStyle = major ? COLORS.gridMajor : COLORS.gridMinor;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, FIELD.height);
      ctx.stroke();
    }
    for (let y = -cellY + scroll; y <= FIELD.height; y += cellY) {
      const row = Math.round((y - scroll) / cellY);
      const major = ((row % 4) + 4) % 4 === 0;
      ctx.strokeStyle = major ? COLORS.gridMajor : COLORS.gridMinor;
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(FIELD.width, y + 0.5);
      ctx.stroke();
    }
    // Arena border: a bright neon frame so the playfield edge is always
    // visible, even over a busy starfield.
    ctx.strokeStyle = COLORS.gridGlow;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, FIELD.width - 2, FIELD.height - 2);
    ctx.restore();
  }

  // -- pickups ----------------------------------------------------------------

  function drawCoin(c) {
    // Spinning coin: scaleX oscillates with the coin's spin phase so
    // it reads as a rotating disc, not a flat circle.
    const spin = Math.abs(Math.cos((c.spin || 0) + timeAccum * 5));
    const rx = Math.max(2, (c.r || 9) * (0.35 + 0.65 * spin));
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.shadowColor = COLORS.coinGlow;
    ctx.shadowBlur = 12;
    ctx.fillStyle = COLORS.coin;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, c.r || 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = COLORS.coinCore;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.55, (c.r || 9) * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPowerup(p) {
    // Power-ups are rotating diamonds with a letter glyph, bobbing
    // gently. The glyph is the only text drawn in the playfield (apart
    // from floating scores), so it must be big and unambiguous.
    const bob = Math.sin(timeAccum * 3 + (p.phase || 0)) * 3;
    const glyph = { shield: 'S', rapid: 'R', spread: 'T', magnet: 'M', heart: '+', clock: 'C' }[p.kind] || '?';
    const color = p.color || COLORS.powerup;
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    ctx.rotate(Math.PI / 4);
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(6, 12, 32, 0.9)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    const s = p.r || 14;
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.restore();
    neonText(ctx, glyph, p.x, p.y + bob, 'bold 15px "Segoe UI", Arial, sans-serif', '#ffffff', color, 'center', 10);
  }

  function drawPickups(state) {
    const coins = state.coinsArr || state.coins || [];
    for (const c of coins) drawCoin(c);
    for (const p of state.powerups || []) drawPowerup(p);
  }

  // -- player ship ------------------------------------------------------------

  function drawPlayer(state) {
    const p = state.player;
    if (!p || p.dead) return;
    // Spawn / post-hit invulnerability blinks the ship (visible grace).
    const invuln = (p.invuln || 0) > 0;
    if (invuln && Math.floor(timeAccum * 14) % 2 === 0) return;
    const r = p.r || 16;
    const speed = Math.hypot(p.vx || 0, p.vy || 0);
    const tilt = clamp((p.vx || 0) / 340, -1, 1) * 0.35;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(tilt);
    // Thruster flame: length scales with speed, flickers with time.
    const thrust = 10 + (speed / 340) * 16 + Math.sin(timeAccum * 40) * 3;
    const flame = ctx.createLinearGradient(0, r * 0.4, 0, r + thrust);
    flame.addColorStop(0, 'rgba(255, 214, 90, 0.95)');
    flame.addColorStop(0.5, 'rgba(255, 120, 60, 0.75)');
    flame.addColorStop(1, 'rgba(255, 60, 120, 0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-6, r * 0.55);
    ctx.lineTo(0, r + thrust);
    ctx.lineTo(6, r * 0.55);
    ctx.closePath();
    ctx.fill();
    // Hull: a swept delta wing with a bright core and neon edge.
    ctx.shadowColor = COLORS.player;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(0, -r - 4);
    ctx.lineTo(r * 0.75, r * 0.4);
    ctx.lineTo(r * 0.35, r * 0.75);
    ctx.lineTo(0, r * 0.35);
    ctx.lineTo(-r * 0.35, r * 0.75);
    ctx.lineTo(-r * 0.75, r * 0.4);
    ctx.closePath();
    ctx.fillStyle = '#0b2a44';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = COLORS.player;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Cockpit core.
    ctx.fillStyle = COLORS.playerCore;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.25, 4.5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wing accents.
    glowLine(ctx, -r * 0.55, r * 0.15, -r * 0.2, -r * 0.3, COLORS.player, 2, 0.8);
    glowLine(ctx, r * 0.55, r * 0.15, r * 0.2, -r * 0.3, COLORS.player, 2, 0.8);
    ctx.restore();

    // Shield ring: drawn unrotated, pulsing, outside the hull.
    if (p.shield && p.shield > 0) {
      const pulse = 1 + Math.sin(timeAccum * 6) * 0.06;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = COLORS.playerShield;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = COLORS.playerShield;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(0, 0, (r + 12) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, (r + 6) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // -- bullets ------------------------------------------------------------------

  function drawBullets(state) {
    // Player bullets: bright capsules with a glow core. Enemy bullets:
    // hot magenta orbs with a white-hot centre so they are never
    // confused with the player's fire — readability is survival.
    ctx.save();
    for (const b of state.bullets || []) {
      const len = 14;
      const ang = Math.atan2(b.vy || -1, b.vx || 0);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      ctx.shadowColor = COLORS.bulletGlow;
      ctx.shadowBlur = 10;
      ctx.fillStyle = COLORS.bullet;
      ctx.beginPath();
      ctx.ellipse(0, 0, len / 2, b.r || 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = COLORS.bulletCore;
      ctx.beginPath();
      ctx.ellipse(0, 0, len / 4, (b.r || 4) * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    for (const b of state.enemyBullets || []) {
      ctx.shadowColor = '#ff2bd6';
      ctx.shadowBlur = 12;
      ctx.fillStyle = b.color || '#ff5da2';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r || 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x, b.y, (b.r || 6) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // -- particles + floating texts -------------------------------------------------

  function drawParticles(state) {
    // Additive sparks: each particle is a short line along its velocity
    // (a streak reads as motion even at 60fps) plus a bright head dot.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of state.particles || []) {
      const life = pt.life != null && pt.maxLife ? pt.life / pt.maxLife : 1;
      const a = clamp(life, 0, 1);
      ctx.globalAlpha = a;
      ctx.strokeStyle = pt.color || COLORS.sparkCyan;
      ctx.lineWidth = pt.size || 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x - (pt.vx || 0) * 0.03, pt.y - (pt.vy || 0) * 0.03);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(0.5, (pt.size || 2) * 0.5 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawTexts(state) {
    // Floating score texts rise and fade; combo milestones are bigger
    // and gold, plain scores are white/cyan. Outlined once so they
    // stay legible over a bright explosion.
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of state.texts || []) {
      const life = t.life != null && t.maxLife ? t.life / t.maxLife : 1;
      const a = clamp(life, 0, 1);
      const size = t.size || 16;
      ctx.globalAlpha = a;
      ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(2, 4, 12, 0.85)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color || '#ffffff';
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // -- enemies --------------------------------------------------------------------

  /**
   * Draw one enemy. If the enemy object carries its own draw(ctx, e)
   * function (the world may attach custom art for a boss phase), it
   * wins; otherwise the shape table below draws by e.shape / e.type.
   * The fallback keeps the game playable even if a future enemy type
   * ships without art: a spinning triangle in the family's colour.
   */
  /** Hit-flash overlay + elite crown, shared by both enemy draw paths
   *  (mirrors enemies.js drawEnemy, which the renderer never calls). */
  function drawEnemyOverlays(e) {
    if (e.flash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, e.flash * 2.4);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }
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

  function drawEnemy(e) {
    if (typeof e.draw === 'function') {
      try {
        e.draw(ctx, e);
        drawEnemyOverlays(e);
        return;
      } catch (err) {
        /* a broken custom draw falls through to the shape fallback */
      }
    }
    const shape = e.shape || e.type || 'dart';
    const color = e.color || COLORS.enemyDrone;
    const r = e.r || 15;
    const rot = e.rot || e.angle || 0;
    const flash = e.flash && e.flash > 0; // white flash on hit (feedback)
    const fill = flash ? '#ffffff' : (e.fill || '#1a0b1e');
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.shadowColor = color;
    ctx.shadowBlur = flash ? 22 : 12;
    switch (shape) {
      case 'dart': {
        // Chaser dart: arrowhead pointing along its velocity.
        const ang = Math.atan2(e.vy || 0, e.vx || 0) + Math.PI / 2;
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.8, r * 0.7);
        ctx.lineTo(0, r * 0.3);
        ctx.lineTo(-r * 0.8, r * 0.7);
        ctx.closePath();
        neonFillStroke(ctx, fill, color, 2);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(0, -r * 0.2, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'tri': {
        // Weaver triangle: rotates slowly as it sine-weaves.
        ctx.rotate(rot + Math.sin(timeAccum * 2 + (e.seed || 0)) * 0.4);
        polygonPath(ctx, 0, 0, r, 3, 0);
        neonFillStroke(ctx, fill, color, 2);
        ctx.rotate(-rot);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'hex': {
        // Tank hexagon: thick ring + inner hex, armoured look.
        ctx.rotate(rot * 0.5);
        polygonPath(ctx, 0, 0, r, 6, 0);
        neonFillStroke(ctx, fill, color, 2.5);
        polygonPath(ctx, 0, 0, r * 0.55, 6, Math.PI / 6);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = color;
        polygonPath(ctx, 0, 0, r * 0.22, 6, 0);
        ctx.fill();
        break;
      }
      case 'diamond': {
        // Sniper diamond: tall, narrow, with a bright aim pip.
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.2);
        ctx.lineTo(r * 0.7, 0);
        ctx.lineTo(0, r * 1.2);
        ctx.lineTo(-r * 0.7, 0);
        ctx.closePath();
        neonFillStroke(ctx, fill, color, 2);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'mine': {
        // Mine: spiked circle, pulsing red core — "do not touch".
        const pulse = 1 + Math.sin(timeAccum * 6 + (e.seed || 0)) * 0.12;
        starPath(ctx, 0, 0, r * pulse, r * 0.55 * pulse, 8, 0);
        neonFillStroke(ctx, fill, color, 2);
        ctx.fillStyle = flash ? '#ffffff' : COLORS.danger;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35 * pulse, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'wall': {
        // Sweeper segment: a tall hazard slab (chase-mode wall piece).
        ctx.shadowBlur = 18;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(-r, -r * 3, r * 2, r * 6);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.strokeRect(-r, -r * 3, r * 2, r * 6);
        break;
      }
      default: {
        ctx.rotate(rot + timeAccum);
        polygonPath(ctx, 0, 0, r, 3, 0);
        neonFillStroke(ctx, fill, color, 2);
        break;
      }
    }
    ctx.restore();

    // Hit-flash overlay + elite crown (same as the custom-draw path above).
    drawEnemyOverlays(e);

    // HP pips for tough enemies (tanks and anything with hp > 2):
    // a tiny bar above the sprite so the player can judge focus fire.
    const maxHp = e.maxHp || e.hp;
    if (e.hp != null && maxHp > 2 && e.hp < maxHp) {
      const w = r * 2;
      const frac = clamp(e.hp / maxHp, 0, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(2, 4, 12, 0.8)';
      ctx.fillRect(e.x - w / 2, e.y - r - 12, w, 4);
      ctx.fillStyle = frac > 0.5 ? COLORS.ok : frac > 0.25 ? COLORS.warn : COLORS.danger;
      ctx.fillRect(e.x - w / 2, e.y - r - 12, w * frac, 4);
      ctx.restore();
    }
  }

  function drawEnemies(state) {
    for (const e of state.enemies || []) drawEnemy(e);
  }

  // -- bosses ---------------------------------------------------------------------

  /** Draw one boss by its shape id (hexa / bulwark / nova), with telegraphs. */
  function drawBoss(b, state) {
    const def = BOSSES[b.bossIndex || 0] || BOSSES[0];
    const shape = b.shape || def.shape;
    const color = b.color || def.color;
    const r = b.r || def.radius;
    const rot = (b.rot || 0) + timeAccum * (b.spin || 0.4);
    const flash = b.flash && b.flash > 0;
    const fill = flash ? '#ffffff' : '#160a24';

    ctx.save();
    ctx.translate(b.x, b.y);

    // Telegraph ring: while the boss winds up a heavy attack, a dashed
    // ring contracts toward it — the player learns to move on the ring,
    // not on the bullets that follow.
    if (b.telegraph && b.telegraph > 0) {
      const t = clamp(b.telegraph, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.45 * t;
      ctx.strokeStyle = COLORS.danger;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 34 + (1 - t) * 60, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.shadowColor = color;
    ctx.shadowBlur = flash ? 40 : 26;
    ctx.rotate(rot);
    if (shape === 'hexa') {
      // HEXA: counter-rotating double hexagon with a bright core.
      polygonPath(ctx, 0, 0, r, 6, 0);
      neonFillStroke(ctx, fill, color, 3);
      ctx.rotate(-rot * 2);
      polygonPath(ctx, 0, 0, r * 0.62, 6, Math.PI / 6);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.rotate(rot * 2);
    } else if (shape === 'bulwark') {
      // BULWARK: thick octagon wall with armoured plates.
      polygonPath(ctx, 0, 0, r, 8, 0);
      neonFillStroke(ctx, fill, color, 4);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      polygonPath(ctx, 0, 0, r * 0.45, 8, Math.PI / 8);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (shape === 'nova') {
      // NOVA: eight-point storm star, fast spin, hot core.
      starPath(ctx, 0, 0, r, r * 0.45, 8, 0);
      neonFillStroke(ctx, fill, color, 3);
      ctx.rotate(-rot * 1.5);
      starPath(ctx, 0, 0, r * 0.55, r * 0.25, 8, Math.PI / 8);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.rotate(rot * 1.5);
    } else {
      polygonPath(ctx, 0, 0, r, 6, 0);
      neonFillStroke(ctx, fill, color, 3);
    }
    // Core eye: white-hot centre that tracks the player slightly.
    ctx.rotate(-rot);
    const px = clamp(((state.player ? state.player.x - b.x : 0) / 400), -1, 1) * 6;
    const py = clamp(((state.player ? state.player.y - b.y : 0) / 400), -1, 1) * 6;
    ctx.fillStyle = flash ? '#ffffff' : (def.core || '#ffffff');
    ctx.beginPath();
    ctx.arc(px, py, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b0618';
    ctx.beginPath();
    ctx.arc(px, py, r * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Enrage aura: below 30% hp the boss burns brighter and faster.
    const maxHp = b.maxHp || def.hp || 100;
    if (b.hp != null && b.hp < maxHp * 0.3) {
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.15 * Math.sin(timeAccum * 10);
      ctx.strokeStyle = COLORS.danger;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(b.x, b.y, r + 10 + Math.sin(timeAccum * 8) * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBosses(state) {
    for (const b of state.bosses || []) drawBoss(b, state);
  }

  /** Boss HP bar + name, top-centre under the combo meter. */
  function drawBossBar(state) {
    const bosses = state.bosses || [];
    if (bosses.length === 0 && !state.bossActive) return;
    const b = bosses[0];
    if (!b) return;
    const def = BOSSES[b.bossIndex || 0] || BOSSES[0];
    const name = b.name || def.name;
    const title = def.title || '';
    const maxHp = b.maxHp || def.hp || 100;
    const frac = clamp((b.hp || 0) / maxHp, 0, 1);
    const { bossBarX, bossBarY, bossBarW, bossBarH, bossNameY, bossNameSize } = HUD;
    ctx.save();
    // Panel behind the bar.
    ctx.fillStyle = COLORS.hudPanel;
    ctx.strokeStyle = 'rgba(255, 43, 214, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bossBarX - 14, bossNameY - 16, bossBarW + 28, 52, 8);
    ctx.fill();
    ctx.stroke();
    neonText(ctx, `${name} — ${title}`.toUpperCase(), FIELD.width / 2, bossNameY, `bold ${bossNameSize}px "Segoe UI", Arial, sans-serif`, '#ffd6f6', COLORS.boss, 'center', 10);
    // Bar frame + fill (magenta, flashes red when low).
    ctx.fillStyle = 'rgba(2, 4, 12, 0.9)';
    ctx.fillRect(bossBarX, bossBarY, bossBarW, bossBarH);
    const low = frac < 0.3;
    const fillGrad = ctx.createLinearGradient(bossBarX, 0, bossBarX + bossBarW, 0);
    fillGrad.addColorStop(0, low ? '#ff3355' : '#ff2bd6');
    fillGrad.addColorStop(1, low ? '#ff7a5c' : '#8b5cf6');
    ctx.fillStyle = fillGrad;
    ctx.fillRect(bossBarX, bossBarY, bossBarW * frac, bossBarH);
    ctx.strokeStyle = 'rgba(255, 214, 246, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bossBarX, bossBarY, bossBarW, bossBarH);
    // Segment ticks every 25%.
    ctx.strokeStyle = 'rgba(2, 4, 12, 0.7)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const x = bossBarX + (bossBarW / 4) * i;
      ctx.beginPath();
      ctx.moveTo(x, bossBarY);
      ctx.lineTo(x, bossBarY + bossBarH);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Chase-mode sweeper wall: a glowing hazard column on the left. */
  function drawSweeper(state) {
    if (state.mode !== 'chase') return;
    const x = state.sweeperX;
    if (x == null || x < -40) return;
    ctx.save();
    // The wall itself: a vertical slab with hazard stripes.
    const grad = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
    grad.addColorStop(0, 'rgba(255, 51, 85, 0)');
    grad.addColorStop(0.7, 'rgba(255, 51, 85, 0.55)');
    grad.addColorStop(1, 'rgba(255, 51, 85, 0.9)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - 30, 0, 60, FIELD.height);
    // Animated hazard chevrons marching downward.
    ctx.strokeStyle = 'rgba(255, 214, 220, 0.9)';
    ctx.lineWidth = 3;
    const offset = (timeAccum * 120) % 48;
    for (let y = -48 + offset; y < FIELD.height; y += 48) {
      ctx.beginPath();
      ctx.moveTo(x - 18, y);
      ctx.lineTo(x + 6, y + 18);
      ctx.lineTo(x - 18, y + 36);
      ctx.stroke();
    }
    // Hot edge line.
    ctx.shadowColor = COLORS.danger;
    ctx.shadowBlur = 18;
    ctx.strokeStyle = '#ff8fa3';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + 30, 0);
    ctx.lineTo(x + 30, FIELD.height);
    ctx.stroke();
    ctx.restore();
  }

  // -- banners ------------------------------------------------------------------

  /** Centre-screen banner (wave clear, boss warning, combo milestone). */
  function drawBanner(state) {
    const banner = state.banner;
    const now = state.time || 0;
    if (banner && banner.until > now) {
      bannerText = banner.text || '';
      bannerSub = banner.sub || '';
      const remaining = banner.until - now;
      const total = banner.duration || 2;
      // Fade in fast, hold, fade out over the last 0.5s.
      const age = total - remaining;
      bannerAlpha = clamp(Math.min(age / 0.25, remaining / 0.5, 1), 0, 1);
    } else {
      bannerAlpha = Math.max(0, bannerAlpha - 0.08);
      if (bannerAlpha === 0) return;
    }
    if (!bannerText) return;
    const cx = FIELD.width / 2;
    const cy = 300;
    ctx.save();
    ctx.globalAlpha = bannerAlpha;
    // Backing ribbon so the text reads over any background.
    ctx.fillStyle = 'rgba(2, 4, 12, 0.55)';
    const w = Math.min(900, 60 + bannerText.length * 22);
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - 44, w, 88, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(34, 230, 255, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    neonText(ctx, bannerText, cx, cy - 12, '800 40px "Segoe UI", Arial, sans-serif', '#ffffff', COLORS.accent, 'center', 22);
    if (bannerSub) {
      neonText(ctx, bannerSub, cx, cy + 24, '600 16px "Segoe UI", Arial, sans-serif', COLORS.textDim, COLORS.accent2, 'center', 8);
    }
    ctx.restore();
  }

  // -- HUD -------------------------------------------------------------------------

  function drawShipIcon(x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#0b2a44';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.7, size * 0.7);
    ctx.lineTo(0, size * 0.3);
    ctx.lineTo(-size * 0.7, size * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawHUD(state, screen, best) {
    const mode = MODES[state.mode] || MODES.survival;
    const score = state.score || 0;
    const lives = state.lives != null ? state.lives : 3;
    const wave = state.wave || 1;
    const coins = state.coins || 0;
    const combo = state.combo || 0;
    const comboTimer = state.comboTimer || 0;
    const comboWindow = state.comboWindow || 4;

    // Top strip: a translucent panel so the score stays readable over
    // explosions. The strip is subtle — the game underneath must show.
    ctx.save();
    const strip = ctx.createLinearGradient(0, 0, 0, 108);
    strip.addColorStop(0, 'rgba(2, 4, 12, 0.72)');
    strip.addColorStop(1, 'rgba(2, 4, 12, 0)');
    ctx.fillStyle = strip;
    ctx.fillRect(0, 0, FIELD.width, 108);
    ctx.restore();

    // SCORE — top-centre, big, the first thing a screenshot must show.
    neonText(ctx, 'SCORE', HUD.scoreX, HUD.scoreLabelY, `700 ${HUD.scoreLabelSize}px "Segoe UI", Arial, sans-serif`, COLORS.textDim, COLORS.accent, 'center', 6);
    neonText(ctx, formatScore(score), HUD.scoreX, HUD.scoreY, `800 ${HUD.scoreSize}px "Segoe UI", Arial, sans-serif`, COLORS.score, COLORS.scoreGlow, 'center', 16);
    // Best score, small, under the score when it exists.
    if (best > 0) {
      neonText(ctx, `BEST ${formatScore(Math.max(best, score))}`, HUD.scoreX, HUD.scoreY + 26, '600 11px "Segoe UI", Arial, sans-serif', COLORS.textFaint, COLORS.accent, 'center', 4);
    }

    // LIVES — top-left corner, ship icons + label (the "lives counted
    // in a corner" the competition requires).
    neonText(ctx, HUD.livesLabel, HUD.livesX, HUD.livesY - 12, `700 ${HUD.scoreLabelSize}px "Segoe UI", Arial, sans-serif`, COLORS.textDim, COLORS.accent, 'left', 4);
    for (let i = 0; i < Math.max(0, lives); i++) {
      drawShipIcon(HUD.livesX + 10 + i * HUD.livesGap, HUD.livesY + 8, HUD.livesSize / 2 + 3, COLORS.player);
    }
    // Hull pips (current ship's remaining hits) under the ship icons.
    const hp = state.player ? state.player.hp : 0;
    const maxHp = state.player ? state.player.maxHp || 3 : 3;
    if (hp > 0) {
      for (let i = 0; i < maxHp; i++) {
        ctx.save();
        ctx.fillStyle = i < hp ? COLORS.heart : 'rgba(255, 77, 109, 0.25)';
        ctx.beginPath();
        ctx.arc(HUD.livesX + 8 + i * 16, HUD.livesY + 34, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // WAVE — top-right (the "round or wave number" the competition
    // requires). Chase mode shows the countdown instead of a wave.
    if (state.mode === 'chase') {
      const t = state.chaseTimer != null ? state.chaseTimer : 90;
      const urgent = t <= 10;
      neonText(ctx, 'TIME', HUD.waveX, HUD.waveLabelY, `700 ${HUD.waveLabelSize}px "Segoe UI", Arial, sans-serif`, COLORS.textDim, COLORS.accent, 'right', 4);
      neonText(ctx, formatTime(t), HUD.waveX, HUD.waveY, `800 ${HUD.timerSize}px "Segoe UI", Arial, sans-serif`, urgent ? COLORS.danger : '#ffffff', urgent ? COLORS.dangerGlow : COLORS.scoreGlow, 'right', urgent ? 18 : 12);
    } else {
      neonText(ctx, state.mode === 'boss' ? 'GUARDIAN' : 'WAVE', HUD.waveX, HUD.waveLabelY, `700 ${HUD.waveLabelSize}px "Segoe UI", Arial, sans-serif`, COLORS.textDim, COLORS.accent, 'right', 4);
      const waveText = state.mode === 'boss' ? `${Math.min(wave, 3)} / 3` : String(wave);
      neonText(ctx, waveText, HUD.waveX, HUD.waveY, `800 ${HUD.waveSize}px "Segoe UI", Arial, sans-serif`, '#ffffff', COLORS.scoreGlow, 'right', 12);
    }

    // Mode name — bottom-left, small, with its colour chip.
    ctx.save();
    ctx.fillStyle = mode.color;
    ctx.beginPath();
    ctx.arc(HUD.modeX + 6, HUD.modeY - 4, 5, 0, Math.PI * 2);
    ctx.fill();
    neonText(ctx, mode.name, HUD.modeX + 18, HUD.modeY, `700 ${HUD.modeSize}px "Segoe UI", Arial, sans-serif`, COLORS.text, mode.colorDim, 'left', 6);
    ctx.restore();

    // Coins — bottom-right, gold, with a coin glyph.
    ctx.save();
    ctx.fillStyle = COLORS.coin;
    ctx.beginPath();
    ctx.arc(HUD.coinsX - 78, HUD.coinsY - 4, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.coinCore;
    ctx.beginPath();
    ctx.arc(HUD.coinsX - 78, HUD.coinsY - 4, 3.5, 0, Math.PI * 2);
    ctx.fill();
    neonText(ctx, formatScore(coins), HUD.coinsX, HUD.coinsY, `800 ${HUD.coinsSize}px "Segoe UI", Arial, sans-serif`, COLORS.coin, COLORS.coinGlow, 'right', 8);
    ctx.restore();

    // Combo meter — under the score: a bar that drains over the combo
    // window, plus the multiplier. Hot (x4+) turns red-gold and pulses.
    if (combo >= 2) {
      const mult = comboMultiplier(combo);
      const frac = clamp(comboTimer / comboWindow, 0, 1);
      const hot = mult >= 4;
      const cx = HUD.comboX;
      const cy = HUD.comboY;
      const w = HUD.comboW;
      const h = HUD.comboH;
      ctx.save();
      if (hot) ctx.globalAlpha = 0.85 + 0.15 * Math.sin(timeAccum * 10);
      ctx.fillStyle = 'rgba(2, 4, 12, 0.8)';
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy, w, h, 4);
      ctx.fill();
      const grad = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
      grad.addColorStop(0, hot ? COLORS.comboHot : COLORS.combo);
      grad.addColorStop(1, hot ? '#ffb03f' : '#ffe98a');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy, Math.max(2, w * frac), h, 4);
      ctx.fill();
      ctx.strokeStyle = hot ? COLORS.comboHot : 'rgba(255, 207, 63, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy, w, h, 4);
      ctx.stroke();
      neonText(ctx, `COMBO x${mult.toFixed(1)}  ·  ${combo} CHAIN`, cx, HUD.comboLabelY, `700 ${HUD.comboLabelSize}px "Segoe UI", Arial, sans-serif`, hot ? '#ffb3c0' : COLORS.combo, hot ? COLORS.comboHot : COLORS.coinGlow, 'center', 8);
      ctx.restore();
    }

    // Boss HP bar (only when a boss is live).
    drawBossBar(state);

    // Active power-up timers, top-left under the hull pips.
    drawPowerupTimers(state);

    // Boss warning flash: full-screen red edge pulse while the warning
    // banner is up, so the player cannot miss it.
    if (state.bossWarning && state.bossWarning > 0) {
      const pulse = 0.25 + 0.2 * Math.sin(timeAccum * 12);
      ctx.save();
      ctx.globalAlpha = clamp(pulse, 0, 0.5);
      ctx.strokeStyle = COLORS.danger;
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, FIELD.width - 10, FIELD.height - 10);
      ctx.restore();
    }

    // Low-lives warning: when one ship remains, the lives corner pulses.
    if (lives === 1 && screen === SCREEN_PLAY) {
      const pulse = 0.5 + 0.5 * Math.sin(timeAccum * 6);
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.25 * pulse;
      ctx.fillStyle = COLORS.danger;
      ctx.fillRect(0, 0, 170, 60);
      ctx.restore();
    }
  }

  // -- attract mode --------------------------------------------------------------

  /**
   * Title-screen backdrop: the live playfield idles with a slow demo
   * drift — a few AI-flown ships? No: keep it honest and cheap. The
   * attract mode is the starfield + grid + a ghost ship flying a
   * Lissajous path with a trail, so the title screen is alive without
   * pretending a game is running. The overlay (screens.js) paints the
   * title text over this.
   */
  function drawAttract(state) {
    const t = timeAccum;
    const gx = FIELD.width / 2 + Math.sin(t * 0.35) * 420;
    const gy = 380 + Math.sin(t * 0.7) * 160;
    // Trail: fading ghosts of the path.
    ctx.save();
    for (let i = 12; i > 0; i--) {
      const tt = t - i * 0.04;
      const x = FIELD.width / 2 + Math.sin(tt * 0.35) * 420;
      const y = 380 + Math.sin(tt * 0.7) * 160;
      ctx.globalAlpha = 0.05 + (1 - i / 12) * 0.16;
      ctx.fillStyle = COLORS.player;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // Ghost ship (same silhouette as the player, dimmer, no HUD).
    const ghost = { x: gx, y: gy, vx: Math.cos(t * 0.35) * 200, vy: Math.cos(t * 0.7) * 160, r: 16, invuln: 0, shield: 0 };
    drawPlayer({ ...state, player: ghost });
    // A few drifting coins for sparkle.
    for (let i = 0; i < 5; i++) {
      const cx = 200 + i * 220 + Math.sin(t * 0.5 + i * 1.7) * 30;
      const cy = 520 + Math.cos(t * 0.4 + i) * 40;
      drawCoin({ x: cx, y: cy, r: 9, spin: i });
    }
  }

  // -- screen polish: scanlines, vignette, damage flash, debug ----------------

  /** CRT scanlines + vignette, drawn last so they sit over everything. */
  function drawScreenPolish(state) {
    // Scanlines: every 3rd row darkened by 6% — cheap (one fill per
    // line would be slow; instead a pre-built pattern is overkill, so
    // we draw a single translucent gradient + a sparse line pass).
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#000000';
    for (let y = 0; y < FIELD.height; y += 3) {
      ctx.fillRect(0, y, FIELD.width, 1);
    }
    ctx.restore();
    // Vignette: darkened corners focus the eye on the centre.
    const vg = ctx.createRadialGradient(
      FIELD.width / 2, FIELD.height / 2, FIELD.height * 0.45,
      FIELD.width / 2, FIELD.height / 2, FIELD.height * 0.95,
    );
    vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vg.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Damage flash: the world sets state.damageFlash (0..1) on a hit;
    // a red wash fades over ~0.3s. Drawn over the field, under the HUD.
    const flash = state.damageFlash || 0;
    if (flash > 0.01) {
      ctx.save();
      ctx.globalAlpha = clamp(flash, 0, 0.55);
      ctx.fillStyle = '#ff2244';
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
      ctx.restore();
    }
  }

  /** Debug overlay: collision circles + velocity vectors (off by default). */
  function drawDebug(state) {
    if (!state.debug) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 255, 128, 0.8)';
    ctx.lineWidth = 1;
    const circle = (x, y, r) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    if (state.player) circle(state.player.x, state.player.y, state.player.r || 16);
    for (const e of state.enemies || []) circle(e.x, e.y, e.r || 15);
    for (const b of state.bosses || []) circle(b.x, b.y, b.r || 60);
    for (const b of state.bullets || []) circle(b.x, b.y, b.r || 5);
    for (const b of state.enemyBullets || []) circle(b.x, b.y, b.r || 6);
    ctx.fillStyle = 'rgba(0, 255, 128, 0.9)';
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`enemies=${(state.enemies || []).length} bullets=${(state.bullets || []).length} ebullets=${(state.enemyBullets || []).length} particles=${(state.particles || []).length} fps=${state.fps || '?'}`, 12, FIELD.height - 12);
    ctx.restore();
  }

  // -- icons + power-up timers ---------------------------------------------------
  // Small vector icons shared by the HUD and the overlays: one function per
  // glyph, drawn in a 24x24 box centred on (x, y). screens.js imports
  // drawIcon() for the shop grid; the HUD uses it for active timers.

  function drawIcon(kind, x, y, size, color) {
    const s = size || 12;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color || '#ffffff';
    ctx.fillStyle = color || '#ffffff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    switch (kind) {
      case 'shield':
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.8, -s * 0.4);
        ctx.lineTo(s * 0.8, s * 0.2);
        ctx.quadraticCurveTo(s * 0.8, s * 0.8, 0, s);
        ctx.quadraticCurveTo(-s * 0.8, s * 0.8, -s * 0.8, s * 0.2);
        ctx.lineTo(-s * 0.8, -s * 0.4);
        ctx.closePath();
        ctx.stroke();
        break;
      case 'rapid':
        ctx.beginPath();
        ctx.moveTo(s * 0.3, -s);
        ctx.lineTo(-s * 0.5, s * 0.1);
        ctx.lineTo(s * 0.1, s * 0.1);
        ctx.lineTo(-s * 0.3, s);
        ctx.lineTo(s * 0.6, -s * 0.1);
        ctx.lineTo(-s * 0.1, -s * 0.1);
        ctx.closePath();
        ctx.fill();
        break;
      case 'spread':
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.moveTo(i * s * 0.5, s * 0.7);
          ctx.lineTo(i * s * 0.5 + Math.sin(i * 0.5) * s * 0.4, -s * 0.8);
          ctx.stroke();
        }
        break;
      case 'magnet':
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.8, Math.PI, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-s * 0.8, 0);
        ctx.lineTo(-s * 0.8, s * 0.6);
        ctx.moveTo(s * 0.8, 0);
        ctx.lineTo(s * 0.8, s * 0.6);
        ctx.stroke();
        break;
      case 'heart':
        ctx.beginPath();
        ctx.moveTo(0, s * 0.8);
        ctx.bezierCurveTo(-s * 1.1, 0, -s * 0.7, -s * 0.9, 0, -s * 0.3);
        ctx.bezierCurveTo(s * 0.7, -s * 0.9, s * 1.1, 0, 0, s * 0.8);
        ctx.fill();
        break;
      case 'clock':
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -s * 0.55);
        ctx.moveTo(0, 0);
        ctx.lineTo(s * 0.45, 0);
        ctx.stroke();
        break;
      case 'coin':
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff3c4';
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'skull':
        ctx.beginPath();
        ctx.arc(0, -s * 0.15, s * 0.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#04050d';
        ctx.beginPath();
        ctx.arc(-s * 0.3, -s * 0.2, s * 0.16, 0, Math.PI * 2);
        ctx.arc(s * 0.3, -s * 0.2, s * 0.16, 0, Math.PI * 2);
        ctx.fill();
        break;
      default:
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.6, 0, Math.PI * 2);
        ctx.stroke();
        break;
    }
    ctx.restore();
  }

  /** Active power-up timers, top-left under the hull pips. */
  function drawPowerupTimers(state) {
    const active = state.activePowerups || state.player?.activePowerups || [];
    if (!active || active.length === 0) return;
    const colors = { shield: '#7dd3fc', rapid: '#fbbf24', spread: '#f472b6', magnet: '#4ade80', heart: '#ff4d6d', clock: '#e879f9' };
    let y = HUD.livesY + 58;
    for (const ap of active.slice(0, 4)) {
      const kind = ap.kind || ap.id;
      const remaining = ap.remaining != null ? ap.remaining : ap.timeLeft || 0;
      const total = ap.duration || ap.total || 10;
      const frac = clamp(remaining / Math.max(0.01, total), 0, 1);
      const color = colors[kind] || '#7dd3fc';
      ctx.save();
      ctx.fillStyle = 'rgba(2, 4, 12, 0.72)';
      ctx.beginPath();
      ctx.roundRect(HUD.livesX, y - 11, 132, 22, 6);
      ctx.fill();
      drawIcon(kind, HUD.livesX + 14, y, 9, color);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.fillRect(HUD.livesX + 28, y - 3, 64, 6);
      ctx.fillStyle = color;
      ctx.fillRect(HUD.livesX + 28, y - 3, 64 * frac, 6);
      ctx.fillStyle = '#d9f6ff';
      ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(remaining.toFixed(0) + 's', HUD.livesX + 98, y);
      ctx.restore();
      y += 26;
    }
  }

  /** Muzzle flash at the ship's nose, one frame after firing. */
  function drawMuzzleFlash(state) {
    const p = state.player;
    if (!p || !(p.muzzle && p.muzzle > 0)) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp(p.muzzle, 0, 1);
    const g = ctx.createRadialGradient(p.x, p.y - 24, 0, p.x, p.y - 24, 22);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    g.addColorStop(0.4, 'rgba(174, 247, 255, 0.7)');
    g.addColorStop(1, 'rgba(34, 230, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 24, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Warp-in rings when a wave spawns (state.warpRings: [{x,y,life,maxLife}]). */
  function drawWarpRings(state) {
    for (const w of state.warpRings || []) {
      const frac = w.maxLife ? 1 - w.life / w.maxLife : 0;
      ctx.save();
      ctx.globalAlpha = (1 - frac) * 0.9;
      ctx.strokeStyle = w.color || '#22e6ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(w.x, w.y, 6 + frac * 44, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = (1 - frac) * 0.4;
      ctx.beginPath();
      ctx.arc(w.x, w.y, 6 + frac * 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Edge arrows pointing at off-screen enemies (never lose track). */
  function drawOffscreenIndicators(state) {
    const margin = 26;
    const p = state.player;
    for (const e of state.enemies || []) {
      if (e.x >= -10 && e.x <= FIELD.width + 10 && e.y >= -10 && e.y <= FIELD.height + 10) continue;
      const cx = clamp(e.x, margin, FIELD.width - margin);
      const cy = clamp(e.y, margin + 90, FIELD.height - margin);
      const ang = Math.atan2(e.y - cy, e.x - cx);
      const color = e.color || COLORS.enemyDrone;
      const pulse = 0.6 + 0.4 * Math.sin(timeAccum * 8);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-6, -8);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      void p;
    }
  }

  /** Coin magnet lines: faint threads from coins to the ship when a
   * magnet (or the tractor upgrade) is pulling them in. */
  function drawMagnetLines(state) {
    const p = state.player;
    if (!p) return;
    const magnet = (state.magnetRadius || 0) > 0 || (p.magnetUntil || 0) > 0;
    if (!magnet) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const c of state.coinsArr || []) {
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const d = Math.hypot(dx, dy);
      const range = state.magnetRadius || 200;
      if (d > range || d < 4) continue;
      const a = 0.28 * (1 - d / range);
      ctx.globalAlpha = a;
      ctx.strokeStyle = COLORS.coin;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** Boss intro cinematic: letterbox bars + name card while the boss
   * warning banner is up. Drawn over the field, under the HUD. */
  function drawBossIntro(state) {
    const warn = state.bossWarning || 0;
    if (warn <= 0) return;
    const total = 2.2;
    const frac = clamp(1 - warn / total, 0, 1);
    const barH = 54 * (frac < 0.5 ? frac * 2 : 1);
    ctx.save();
    ctx.fillStyle = 'rgba(2, 4, 12, 0.85)';
    ctx.fillRect(0, 0, FIELD.width, barH);
    ctx.fillRect(0, FIELD.height - barH, FIELD.width, barH);
    ctx.fillStyle = COLORS.boss;
    ctx.fillRect(0, barH, FIELD.width, 2);
    ctx.fillRect(0, FIELD.height - barH - 2, FIELD.width, 2);
    ctx.restore();
  }

  /** Spawn warnings: flashing markers where enemies are about to
   * appear (state.spawnWarnings: [{x, y, until}]). The player gets
   * ~0.6s of warning — enough to move, never enough to ignore. */
  function drawSpawnWarnings(state) {
    const now = state.time || 0;
    for (const w of state.spawnWarnings || []) {
      if (!w.until || w.until <= now) continue;
      const frac = clamp((w.until - now) / 0.6, 0, 1);
      const blink = Math.floor(timeAccum * 10) % 2 === 0;
      if (!blink && frac < 0.5) continue;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.55 * frac;
      ctx.strokeStyle = w.color || '#ff9f1c';
      ctx.lineWidth = 2;
      const r = 12 + (1 - frac) * 10;
      ctx.beginPath();
      ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w.x - r - 6, w.y);
      ctx.lineTo(w.x - r + 2, w.y);
      ctx.moveTo(w.x + r - 2, w.y);
      ctx.lineTo(w.x + r + 6, w.y);
      ctx.moveTo(w.x, w.y - r - 6);
      ctx.lineTo(w.x, w.y - r + 2);
      ctx.moveTo(w.x, w.y + r - 2);
      ctx.lineTo(w.x, w.y + r + 6);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Low-hull heartbeat: at 1 hp a red vignette pulses with the ship. */
  function drawLowHull(state) {
    const p = state.player;
    if (!p || p.hp !== 1 || state.lives == null) return;
    const pulse = 0.10 + 0.07 * Math.sin(timeAccum * 5);
    const vg = ctx.createRadialGradient(
      FIELD.width / 2, FIELD.height / 2, FIELD.height * 0.35,
      FIELD.width / 2, FIELD.height / 2, FIELD.height * 0.9,
    );
    vg.addColorStop(0, 'rgba(255, 51, 85, 0)');
    vg.addColorStop(1, `rgba(255, 51, 85, ${pulse.toFixed(3)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  }

  /** Wave intro sweep: a bright line sweeps down the field as a wave starts. */
  function drawWaveSweep(state) {
    const banner = state.banner;
    if (!banner || !banner.text || !String(banner.text).startsWith('WAVE')) return;
    const now = state.time || 0;
    const age = now - (banner.until - (banner.duration || 2));
    if (age < 0 || age > 0.6) return;
    const y = (age / 0.6) * FIELD.height;
    ctx.save();
    ctx.globalAlpha = 0.7 * (1 - age / 0.6);
    const g = ctx.createLinearGradient(0, y - 30, 0, y + 30);
    g.addColorStop(0, 'rgba(34, 230, 255, 0)');
    g.addColorStop(0.5, 'rgba(34, 230, 255, 0.8)');
    g.addColorStop(1, 'rgba(34, 230, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 30, FIELD.width, 60);
    ctx.restore();
  }

  /** Victory confetti: when state.victory is set (Boss Rush cleared),
   * gold/cyan/magenta rectangles rain over the field behind the overlay. */
  function drawVictory(state) {
    if (!state.victory) return;
    const t = timeAccum;
    ctx.save();
    const colors = ['#ffc233', '#22e6ff', '#ff2bd6', '#4ade80', '#ffffff'];
    for (let i = 0; i < 60; i++) {
      const x = (i * 173.3) % FIELD.width;
      const fall = ((t * (60 + (i % 5) * 30) + i * 97) % (FIELD.height + 40)) - 20;
      const sway = Math.sin(t * 2 + i) * 18;
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = 0.85;
      ctx.save();
      ctx.translate(x + sway, fall);
      ctx.rotate((t * (1 + (i % 3)) + i) % (Math.PI * 2));
      ctx.fillRect(-4, -2, 8, 4);
      ctx.restore();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** Chase danger gradient: the left edge burns red as the sweeper nears. */
  function drawChaseDanger(state) {
    if (state.mode !== 'chase' || state.sweeperX == null) return;
    const x = state.sweeperX;
    const closeness = clamp(1 - (FIELD.width / 2 - x) / (FIELD.width / 2), 0, 1);
    if (closeness <= 0.05) return;
    const pulse = 0.10 + 0.08 * Math.sin(timeAccum * 6);
    const g = ctx.createLinearGradient(0, 0, 220, 0);
    g.addColorStop(0, `rgba(255, 51, 85, ${(pulse + closeness * 0.25).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255, 51, 85, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 220, FIELD.height);
  }

  // -- transitions + warp streaks ------------------------------------------------
  // Screen transitions: a quick fade/wipe so a screen change never pops.
  // main.js calls beginTransition('fade') on every setScreen(); the
  // renderer animates `transitionT` 0→1 over 0.25s and draws a black
  // veil whose alpha peaks mid-way. Cheap, honest, and it hides the
  // one-frame layout swap between screens.
  let transitionT = 1; // 1 = no transition in progress
  let transitionKind = 'fade';

  function beginTransition(kind) {
    transitionKind = kind || 'fade';
    transitionT = 0;
  }

  function drawTransition(dt) {
    if (transitionT >= 1) return;
    transitionT = Math.min(1, transitionT + dt / 0.25);
    // Ease in-out: alpha peaks at the middle of the transition.
    const a = Math.sin(transitionT * Math.PI) * 0.55;
    if (transitionKind === 'wipe') {
      const w = FIELD.width * transitionT;
      ctx.save();
      ctx.fillStyle = `rgba(2, 4, 12, ${0.9 * Math.sin(transitionT * Math.PI)})`;
      ctx.fillRect(0, 0, w, FIELD.height);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.fillStyle = `rgba(2, 4, 12, ${a.toFixed(3)})`;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.restore();
  }

  /** Warp streaks: speed lines when the combo is hot (x4+) or the ship
   * is at full speed — the field itself says "you are flying". */
  function drawWarpStreaks(state) {
    const combo = state.combo || 0;
    const speed = state.player ? Math.hypot(state.player.vx || 0, state.player.vy || 0) : 0;
    const hot = combo >= 8 || speed > 320;
    if (!hot) return;
    const count = combo >= 8 ? 14 : 7;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const seed = i * 137.5;
      const x = ((seed * 7919 + timeAccum * 900) % (FIELD.width + 200)) - 100;
      const y = (seed * 104729) % FIELD.height;
      const len = 40 + (i % 5) * 14;
      ctx.globalAlpha = 0.10 + (i % 3) * 0.05;
      ctx.strokeStyle = combo >= 8 ? '#ffcf3f' : '#22e6ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len, y + len * 0.12);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // -- main entry ------------------------------------------------------------------

  /**
   * Paint one frame.
   *
   * @param {object} state - world state (see main.js for the full shape)
   * @param {string} screen - one of the SCREEN_* constants
   * @param {number} best - all-modes best score (for the HUD)
   * @param {number} [dt=1/60] - seconds since the last frame (drives
   *   twinkle/grid scroll; the world step itself is fixed-step)
   */
  function draw(state, screen, best, dt = 1 / 60) {
    timeAccum += dt;
    gridOffset += dt * (screen === SCREEN_PLAY ? 26 : 12);

    // Screen shake: the world decays state.shake; the renderer turns
    // it into a per-frame offset. Shake never touches the HUD.
    const mag = state.shake || 0;
    if (mag > 0.2) {
      shakeX = (Math.random() * 2 - 1) * mag;
      shakeY = (Math.random() * 2 - 1) * mag;
      lastShakeMag = mag;
    } else {
      shakeX = 0;
      shakeY = 0;
    }

    ctx.save();
    ctx.clearRect(0, 0, FIELD.width, FIELD.height);
    drawBackground(state, screen, dt);

    const inRun = screen === SCREEN_PLAY || screen === SCREEN_PAUSED;
    const isTitle = screen === SCREEN_TITLE || screen === SCREEN_MODESELECT;

    ctx.save();
    ctx.translate(shakeX, shakeY);
    if (isTitle) {
      drawAttract(state);
    } else {
      drawSweeper(state);
      drawChaseDanger(state);
      drawVictory(state);
      drawSpawnWarnings(state);
      drawWarpRings(state);
      drawOffscreenIndicators(state);
      drawMagnetLines(state);
      drawBossIntro(state);
      drawPickups(state);
      drawEnemies(state);
      drawBosses(state);
      drawPlayer(state);
      drawMuzzleFlash(state);
      drawBullets(state);
      drawParticles(state);
      drawTexts(state);
    }
    ctx.restore();

    // HUD: shown during runs and on the game-over screen (so the final
    // score is visible behind the overlay). Hidden on title screens,
    // where the overlay owns the layout.
    if (inRun || screen === SCREEN_OVER) {
      drawHUD(state, screen, best);
      drawBanner(state);
    }

    // Screen polish sits over the field and HUD, under the overlays.
    drawWarpStreaks(state);
    drawLowHull(state);
    drawWaveSweep(state);
    drawScreenPolish(state);
    drawDebug(state);

    // Non-play screens are painted by the overlay module, which knows
    // the menu layouts, the shop grid and the help text. The renderer
    // hands it everything it needs and gets out of the way.
    if (screen !== SCREEN_PLAY) {
      try {
        drawOverlay(ctx, screen, state, best, state.scores || null);
      } catch (err) {
        // A broken overlay must never blank the game: fall back to a
        // minimal text screen so the player still sees the state.
        ctx.save();
        ctx.fillStyle = COLORS.overlayDim;
        ctx.fillRect(0, 0, FIELD.width, FIELD.height);
        neonText(ctx, String(screen).toUpperCase(), FIELD.width / 2, FIELD.height / 2 - 20, '800 44px "Segoe UI", Arial, sans-serif', '#ffffff', COLORS.accent, 'center', 18);
        neonText(ctx, 'SCORE ' + formatScore(state.score || 0), FIELD.width / 2, FIELD.height / 2 + 30, '700 20px "Segoe UI", Arial, sans-serif', COLORS.text, COLORS.accent, 'center', 8);
        ctx.restore();
      }
    }
    // Transitions sit over everything, including overlays.
    drawTransition(dt);
    ctx.restore();
  }

  return {
    draw,
    drawBackground,
    drawHUD,
    drawPlayer,
    drawEnemy,
    drawBoss,
    drawAttract,
    drawScreenPolish,
    drawDebug,
    drawIcon,
    drawPowerupTimers,
    drawMuzzleFlash,
    drawWarpRings,
    drawOffscreenIndicators,
    drawMagnetLines,
    drawBossIntro,
    drawWarpStreaks,
    drawVictory,
    drawChaseDanger,
    drawSpawnWarnings,
    drawLowHull,
    drawWaveSweep,
    beginTransition,
    formatScore,
    formatTime,
    /** Current accumulated render time (tests / shot staging). */
    get time() {
      return timeAccum;
    },
    /** Last frame's shake magnitude (tests). */
    get lastShake() {
      return lastShakeMag;
    },
  };
}
