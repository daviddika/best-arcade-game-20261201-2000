// screens.js — every non-play screen of NEON VAULT ARCADE, drawn on the canvas.
//
// drawOverlay(ctx, screen, state, best, scores) is called by main.js after the world is
// rendered, whenever the game is NOT in active play. It paints the title, mode select, help,
// pause, shop and game-over screens, all in the same neon language as the arena itself:
// dark glass panels, cyan/magenta/gold accents, glowing display type, high contrast text.
//
// Arguments
//   ctx    — the 2d canvas context (1280x720 logical field, see FIELD in config.js).
//   screen — one of the SCREEN_* constants from config.js.
//   state  — the live world state (score, lives, wave, coins, combo, mode, player, ...).
//   best   — the player's overall best score (number, 0 when no run has been recorded).
//   scores — the per-mode record book. Accepted shapes, in order of preference:
//              { survival: { best, top: [{ score, wave, date }] }, chase: {...}, boss: {...} }
//              { survival: 12345, chase: 678, boss: 910 }          (plain best-per-mode numbers)
//              [ { mode, score, wave, date }, ... ]                 (flat run history)
//            Anything missing is treated as "no record yet" and renders as dashes.
//
// Click handling
//   Every button drawn here registers its hit rectangle in the exported `buttonRects` array
//   (cleared at the start of each drawOverlay call). main.js hit-tests pointer clicks against
//   it; each entry is { id, x, y, w, h, label, screen }. Button ids are stable strings such
//   as 'title-start', 'mode-survival', 'shop-buy-3', 'over-again', 'help-back', 'pause-resume'.
//   Keyboard equivalents are listed on each screen and handled by main.js / input.js.
//
// Layout is written for the 1280x720 field. All coordinates below are logical pixels; the
// canvas is scaled by main.js, so nothing here needs to know the real display size.
//
// The shop, help and pause screens read from the same state object the world steps, so the
// numbers on screen are always the numbers of the run in progress — never a stale copy.

import {
  SCREEN_TITLE,
  SCREEN_MODESELECT,
  SCREEN_PLAY,
  SCREEN_PAUSED,
  SCREEN_OVER,
  SCREEN_HELP,
  SCREEN_SHOP,
  FIELD,
  COLORS,
} from './config.js';

// ---------------------------------------------------------------------------
// Palette (config.js COLORS wins; these fallbacks keep the screens readable
// if a key is missing from the palette Builder A ships).
// ---------------------------------------------------------------------------

const PAL = {
  bg: '#05060f',
  panel: 'rgba(10, 14, 34, 0.92)',
  panelEdge: '#1de9ff',
  cyan: '#22e6ff',
  magenta: '#ff2fb3',
  gold: '#ffd23e',
  green: '#3dff8e',
  red: '#ff3b5c',
  orange: '#ff9f1c',
  violet: '#a06bff',
  white: '#f2f6ff',
  dim: '#8b93b8',
  faint: '#565e7d',
  grid: 'rgba(34, 230, 255, 0.07)',
  danger: '#ff3b5c',
  ok: '#3dff8e',
};

function C(key) {
  if (COLORS && typeof COLORS[key] === 'string' && COLORS[key].length > 0) return COLORS[key];
  return PAL[key] || PAL.white;
}

const W = (FIELD && FIELD.width) || 1280;
const H = (FIELD && FIELD.height) || 720;
const CX = W / 2;

// ---------------------------------------------------------------------------
// Button hit-areas (exported for main.js click handling).
// ---------------------------------------------------------------------------

/** Mutable list of clickable rectangles from the most recent drawOverlay call. */
export const buttonRects = [];

/** @type {Array<{id:string,x:number,y:number,w:number,h:number,label:string,screen:string}>} */
export function clearButtons() {
  buttonRects.length = 0;
}

function registerButton(id, x, y, w, h, label, screen) {
  buttonRects.push({ id, x, y, w, h, label, screen });
  return { x, y, w, h };
}

/** Hit-test helper main.js can use: returns the button id at (x, y), or null. */
export function buttonAt(x, y) {
  for (let i = buttonRects.length - 1; i >= 0; i -= 1) {
    const b = buttonRects[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
  }
  return null;
}

/**
 * Click routing for main.js: hit-test the buttons the current overlay
 * registered and return the action string main.js routes, or null when no
 * button was hit (main.js then falls back to its own geometry).
 * Actions: 'start' (title -> mode select), 'mode:<key>', 'back', 'help',
 * 'resume', 'restart', 'quit', 'buy:<upgrade-id>', 'again', 'to-modes'.
 * Coordinator note (integration): added so clicks land on the buttons this
 * file actually draws, instead of main.js's fallback rectangles.
 */
export function handleOverlayClick(screen, x, y, state) {
  const id = buttonAt(x, y);
  if (!id) return null;
  if (id === 'title-start') return 'start';
  if (id === 'title-help') return 'help';
  if (id === 'title-modes') return 'to-modes';
  if (id === 'mode-back' || id === 'help-back') return 'back';
  if (id === 'pause-resume') return 'resume';
  if (id === 'pause-restart') return 'restart';
  if (id === 'pause-quit') return 'quit';
  if (id === 'shop-continue') return 'back';
  if (id === 'over-again') return 'again';
  if (id === 'over-modes') return 'to-modes';
  if (id.startsWith('title-mode-')) return `mode:${id.slice('title-mode-'.length)}`;
  if (id.startsWith('mode-')) return `mode:${id.slice('mode-'.length)}`;
  if (id.startsWith('shop-buy-')) return `buy:${id.slice('shop-buy-'.length)}`;
  return null;
}

// ---------------------------------------------------------------------------
// Small drawing helpers.
// ---------------------------------------------------------------------------

function font(px, weight) {
  return `${weight || 700} ${px}px "Orbitron", "Segoe UI", system-ui, sans-serif`;
}

function mono(px, weight) {
  return `${weight || 600} ${px}px "JetBrains Mono", ui-monospace, monospace`;
}

/** Centered text with an optional neon glow. Restores shadow state afterwards. */
export function centerText(ctx, text, x, y, px, color, glow, weight, family) {
  ctx.save();
  ctx.font = family === 'mono' ? mono(px, weight) : font(px, weight);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = 18;
  }
  ctx.fillStyle = color;
  ctx.fillText(String(text), x, y);
  ctx.restore();
}

/** Left-aligned text. */
export function leftText(ctx, text, x, y, px, color, weight, family) {
  ctx.save();
  ctx.font = family === 'mono' ? mono(px, weight) : font(px, weight);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(String(text), x, y);
  ctx.restore();
}

/** Right-aligned text. */
export function rightText(ctx, text, x, y, px, color, weight, family) {
  ctx.save();
  ctx.font = family === 'mono' ? mono(px, weight) : font(px, weight);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(String(text), x, y);
  ctx.restore();
}

/** A rounded-rectangle path (no fill/stroke — caller decides). */
function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/** Dark glass panel with a thin neon edge. */
function panel(ctx, x, y, w, h, edge, fill) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 14);
  ctx.fillStyle = fill || PAL.panel;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = edge || C('panelEdge');
  ctx.shadowColor = edge || C('panelEdge');
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.restore();
}

/** Dim the whole arena behind an overlay, then lay a faint perspective grid over it. */
function dimArena(ctx, alpha) {
  ctx.save();
  ctx.fillStyle = `rgba(3, 4, 12, ${alpha == null ? 0.72 : alpha})`;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PAL.grid;
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();
}

/** A pill-shaped button. Registers the hit area; returns the rect. */
function drawButton(ctx, id, label, x, y, w, h, accent, screen, sublabel) {
  const glow = accent || C('cyan');
  ctx.save();
  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(8, 12, 30, 0.95)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = glow;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 14;
  ctx.stroke();
  ctx.restore();
  centerText(ctx, label, x + w / 2, sublabel ? y + h / 2 - 9 : y + h / 2, sublabel ? 20 : 22, PAL.white, glow, 800);
  if (sublabel) centerText(ctx, sublabel, x + w / 2, y + h / 2 + 13, 12, PAL.dim, null, 600, 'mono');
  return registerButton(id, x, y, w, h, label, screen);
}

/** Small coin glyph: gold circle with a "C" cut — drawn, never an image. */
function drawCoinGlyph(ctx, x, y, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = C('gold');
  ctx.shadowColor = C('gold');
  ctx.shadowBlur = 10;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#7a5b00';
  ctx.font = font(Math.round(r * 1.15), 900);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('C', x, y + 1);
  ctx.restore();
}

/** The Volt Runner ship, drawn small as a logo mark / life pip. */
function drawShipGlyph(ctx, x, y, scale, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(10, 10);
  ctx.lineTo(0, 5);
  ctx.lineTo(-10, 10);
  ctx.closePath();
  ctx.fillStyle = color || C('cyan');
  ctx.shadowColor = color || C('cyan');
  ctx.shadowBlur = 12;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 6);
  ctx.lineTo(4, 14);
  ctx.lineTo(-4, 14);
  ctx.closePath();
  ctx.fillStyle = C('orange');
  ctx.fill();
  ctx.restore();
}

/** A short neon divider line with a diamond in the middle. */
function divider(ctx, x, y, w, color) {
  ctx.save();
  ctx.strokeStyle = color || C('cyan');
  ctx.lineWidth = 2;
  ctx.shadowColor = color || C('cyan');
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w / 2 - 12, y);
  ctx.moveTo(x + w / 2 + 12, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  ctx.fillStyle = color || C('cyan');
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y - 6);
  ctx.lineTo(x + w / 2 + 6, y);
  ctx.lineTo(x + w / 2, y + 6);
  ctx.lineTo(x + w / 2 - 6, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function fmt(n) {
  const v = Number(n) || 0;
  return v.toLocaleString('en-US');
}

function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function fmtDate(value) {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Record-book normalisation (see the header comment for accepted shapes).
// ---------------------------------------------------------------------------

const MODE_KEYS = ['survival', 'chase', 'boss'];

function modeRecord(scores, mode) {
  const empty = { best: 0, top: [] };
  if (!scores) return empty;
  if (Array.isArray(scores)) {
    const runs = scores
      .filter((r) => r && r.mode === mode)
      .map((r) => ({ score: Number(r.score) || 0, wave: Number(r.wave) || 0, date: r.date || null }))
      .sort((a, b) => b.score - a.score);
    return { best: runs.length ? runs[0].score : 0, top: runs.slice(0, 5) };
  }
  const rec = scores[mode];
  if (typeof rec === 'number') return { best: rec, top: [] };
  // Storage's real shape: a plain array of {score, wave, date} entries per
  // mode (storage.js saveScore). Coordinator note (integration): the old
  // code only understood {top:[...]} / {scores:[...]}, so the game-over
  // table always read "NO RUN RECORDED" even after a run was saved.
  if (Array.isArray(rec)) {
    const top = rec
      .map((r) => ({ score: Number(r.score) || 0, wave: Number(r.wave) || 0, date: r.date || null }))
      .sort((a, b) => b.score - a.score);
    return { best: top.length ? top[0].score : 0, top: top.slice(0, 5) };
  }
  if (rec && typeof rec === 'object') {
    const top = Array.isArray(rec.top)
      ? rec.top.map((r) => ({ score: Number(r.score) || 0, wave: Number(r.wave) || 0, date: r.date || null }))
      : Array.isArray(rec.scores)
        ? rec.scores.map((s) => ({ score: Number(s) || 0, wave: 0, date: null }))
        : [];
    top.sort((a, b) => b.score - a.score);
    return { best: Number(rec.best) || (top.length ? top[0].score : 0), top: top.slice(0, 5) };
  }
  return empty;
}

function overallBest(best, scores) {
  if (typeof best === 'number' && best > 0) return best;
  let m = 0;
  for (const k of MODE_KEYS) m = Math.max(m, modeRecord(scores, k).best);
  return m;
}

// ---------------------------------------------------------------------------
// Mode catalogue — the single source of truth for mode names, blurbs and keys
// used by the title, mode-select, help and game-over screens. Keep in sync with
// config.js MODES / world.js startMode(mode); the keys below are the mode ids
// the world understands.
// ---------------------------------------------------------------------------

export const MODE_DEFS = [
  {
    key: 'survival',
    num: '1',
    name: 'WAVE SURVIVAL',
    tag: 'HOLD THE LINE',
    desc: 'Endless waves of drones, weavers and hunters. Clear a wave to open the shop, then face the next one — faster, denser, meaner.',
    goal: 'Survive as many waves as you can. Score grows with kills, wave clears and your combo multiplier.',
    color: '#22e6ff',
    icon: 'shield',
  },
  {
    key: 'chase',
    num: '2',
    name: 'TIME-ATTACK CHASE',
    tag: 'RACE THE CLOCK',
    desc: '90 seconds on the clock. Orbs are everywhere and every orb is big score — grab them in chains while the sweeper wall closes in.',
    goal: 'Bank the highest score before the clock hits zero. Orbs build your combo; the sweeper wall does not forgive.',
    color: '#ffd23e',
    icon: 'clock',
  },
  {
    key: 'boss',
    num: '3',
    name: 'BOSS RUSH',
    tag: 'THREE VAULT GUARDIANS',
    desc: 'Three guardians back to back: the SENTRY, the WEAVER QUEEN and the VAULT CORE. A shop opens between bosses — spend, then fight on.',
    goal: 'Break all three guardians. Boss HP bars are long; relics and upgrades are the difference between a win and a wipe.',
    color: '#ff2fb3',
    icon: 'skull',
  },
];

export function modeDef(key) {
  return MODE_DEFS.find((m) => m.key === key) || MODE_DEFS[0];
}

function modeName(key) {
  return modeDef(key).name;
}

/** Small mode icon, drawn with paths (shield / clock / skull-ish diamond). */
function drawModeIcon(ctx, icon, x, y, color, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale || 1, scale || 1);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.lineJoin = 'round';
  if (icon === 'shield') {
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(14, -8);
    ctx.lineTo(14, 4);
    ctx.quadraticCurveTo(14, 14, 0, 20);
    ctx.quadraticCurveTo(-14, 14, -14, 4);
    ctx.lineTo(-14, -8);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 0);
    ctx.lineTo(0, 10);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.fill();
  } else if (icon === 'clock') {
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -11);
    ctx.moveTo(0, 0);
    ctx.lineTo(8, 4);
    ctx.stroke();
  } else {
    // skull: rounded dome + jaw + eyes
    ctx.beginPath();
    ctx.arc(0, -3, 15, Math.PI, 0);
    ctx.lineTo(15, 8);
    ctx.lineTo(-15, 8);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-6, -3, 3.4, 0, Math.PI * 2);
    ctx.arc(6, -3, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-7, 8, 3, 7);
    ctx.fillRect(-1.5, 8, 3, 7);
    ctx.fillRect(4, 8, 3, 7);
  }
  ctx.restore();
}

/** Shared top strip: tiny logo + coins + run clock, used by pause/shop/help. */
function drawTopStrip(ctx, state, label) {
  ctx.save();
  ctx.fillStyle = 'rgba(5, 6, 15, 0.85)';
  ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = C('cyan');
  ctx.fillRect(0, 46, W, 2);
  drawShipGlyph(ctx, 30, 23, 0.9, C('cyan'));
  leftText(ctx, 'NEON VAULT ARCADE', 52, 24, 16, PAL.white, 800);
  centerText(ctx, label || '', CX, 24, 15, PAL.dim, null, 700, 'mono');
  const coins = fmt(state && state.coins != null ? state.coins : 0);
  drawCoinGlyph(ctx, W - 150, 23, 9);
  rightText(ctx, coins, W - 132, 24, 16, C('gold'), 800, 'mono');
  rightText(ctx, `SCORE ${fmt(state && state.score)}`, W - 24, 24, 15, PAL.white, 700, 'mono');
  ctx.restore();
}

/** Shared footer: controls reminder, one line, bottom of most screens. */
function drawControlsFooter(ctx, y, items) {
  const line = (items || ['ARROWS / WASD — MOVE', 'SPACE — FIRE', 'P — PAUSE', 'M — MUTE', 'H — HELP']).join('    ·    ');
  centerText(ctx, line, CX, y == null ? H - 26 : y, 13, PAL.dim, null, 600, 'mono');
}

// ---------------------------------------------------------------------------
// TITLE — big logo, attract blurb, mode list, best score, start prompt.
// ---------------------------------------------------------------------------

function drawTitle(ctx, state, best, scores, t) {
  const time = Number((state && state.time) || t || 0);
  drawAttractBackground(ctx, time);
  dimArena(ctx, 0.22);
  // Animated accent: a slow neon sweep behind the logo, driven by state.time.
  const sweep = (Math.sin(time * 0.7) + 1) / 2;
  ctx.save();
  const grad = ctx.createLinearGradient(0, 90, W, 90);
  grad.addColorStop(0, 'rgba(34, 230, 255, 0)');
  grad.addColorStop(sweep, 'rgba(34, 230, 255, 0.28)');
  grad.addColorStop(1, 'rgba(255, 47, 179, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 96, W, 150);
  ctx.restore();

  // Logo mark: three ships in formation above the wordmark.
  drawShipGlyph(ctx, CX - 64, 108, 1.5, C('cyan'));
  drawShipGlyph(ctx, CX, 92, 1.9, C('magenta'));
  drawShipGlyph(ctx, CX + 64, 108, 1.5, C('gold'));

  centerText(ctx, 'NEON VAULT', CX, 168, 84, C('cyan'), C('cyan'), 900);
  centerText(ctx, 'ARCADE', CX, 238, 84, C('magenta'), C('magenta'), 900);
  divider(ctx, CX - 260, 292, 520, C('gold'));
  centerText(ctx, 'ONE SHIP · THREE MODES · ONE VAULT TO CRACK', CX, 318, 16, C('gold'), null, 700, 'mono');

  // Mode strip: three compact cards.
  const cardW = 300;
  const gap = 24;
  const totalW = cardW * 3 + gap * 2;
  const x0 = CX - totalW / 2;
  const y0 = 348;
  const cardH = 148;
  MODE_DEFS.forEach((m, i) => {
    const x = x0 + i * (cardW + gap);
    panel(ctx, x, y0, cardW, cardH, m.color, 'rgba(8, 11, 28, 0.9)');
    drawModeIcon(ctx, m.icon, x + 34, y0 + 34, m.color, 1.0);
    leftText(ctx, m.name, x + 62, y0 + 26, 17, PAL.white, 800);
    leftText(ctx, m.tag, x + 62, y0 + 48, 11, m.color, 700, 'mono');
    ctx.save();
    ctx.font = mono(11, 600);
    ctx.fillStyle = PAL.dim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    wrapText(ctx, m.desc, x + 18, y0 + 64, cardW - 36, 15);
    ctx.restore();
    const rec = modeRecord(scores, m.key);
    rightText(ctx, rec.best > 0 ? `BEST ${fmt(rec.best)}` : 'NO RUN YET', x + cardW - 16, y0 + cardH - 16, 12, rec.best > 0 ? C('gold') : PAL.faint, 700, 'mono');
    registerButton(`title-mode-${m.key}`, x, y0, cardW, cardH, m.name, 'title');
  });

  // Best score + most recent run, one line; then the start prompt (blinking).
  const bestScore = overallBest(best, scores);
  let lastRunText = '';
  if (Array.isArray(scores) && scores.length > 0) {
    const runs = scores
      .filter((r) => r && typeof r.score === 'number')
      .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
    const last = runs[0];
    if (last) {
      lastRunText = `   ·   LAST: ${modeName(last.mode)} ${fmt(last.score)}${last.wave ? ` (WAVE ${last.wave})` : ''}`;
    }
  }
  if (bestScore > 0) {
    centerText(ctx, `BEST SCORE  ${fmt(bestScore)}${lastRunText}`, CX, 516, 20, C('gold'), C('gold'), 800, 'mono');
  } else {
    centerText(ctx, 'NO RUNS YET — BE THE FIRST TO CRACK THE VAULT', CX, 516, 16, PAL.dim, null, 700, 'mono');
  }
  const blink = Math.floor(time * 2) % 2 === 0;
  if (blink) centerText(ctx, 'PRESS SPACE OR CLICK TO START', CX, 556, 26, PAL.white, C('cyan'), 800);
  drawButton(ctx, 'title-start', 'START GAME', CX - 150, 584, 300, 52, C('cyan'), 'title', 'SPACE');
  drawButton(ctx, 'title-help', 'HOW TO PLAY', CX - 150, 648, 146, 40, C('violet'), 'title', 'H');
  drawButton(ctx, 'title-modes', 'CHOOSE MODE', CX + 4, 648, 146, 40, C('magenta'), 'title', '1 / 2 / 3');
  drawControlsFooter(ctx, H - 12, ['ARROWS / WASD — MOVE', 'SPACE — FIRE', 'P — PAUSE', 'M — MUTE']);
}

/** Word-wrap helper for card descriptions (fills from top, left aligned). */
function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text).split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = word;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
  return cy + lineHeight;
}

// ---------------------------------------------------------------------------
// MODE SELECT — three full cards, best per mode, keys 1/2/3.
// ---------------------------------------------------------------------------

function drawModeSelect(ctx, state, best, scores, t) {
  dimArena(ctx, 0.6);
  drawTopStrip(ctx, state, 'SELECT MODE');
  centerText(ctx, 'CHOOSE YOUR RUN', CX, 96, 40, PAL.white, C('cyan'), 900);
  centerText(ctx, 'Coins, upgrades and relics carry across all three modes — pick your fight.', CX, 128, 15, PAL.dim, null, 600, 'mono');

  const cardW = 360;
  const cardH = 380;
  const gap = 32;
  const totalW = cardW * 3 + gap * 2;
  const x0 = CX - totalW / 2;
  const y0 = 160;
  MODE_DEFS.forEach((m, i) => {
    const x = x0 + i * (cardW + gap);
    panel(ctx, x, y0, cardW, cardH, m.color, 'rgba(8, 11, 28, 0.94)');
    // Key badge.
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + 34, y0 + 36, 18, 0, Math.PI * 2);
    ctx.fillStyle = m.color;
    ctx.shadowColor = m.color;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.fillStyle = '#05060f';
    ctx.font = font(18, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.num, x + 34, y0 + 37);
    ctx.restore();
    drawModeIcon(ctx, m.icon, x + cardW - 44, y0 + 40, m.color, 1.15);
    leftText(ctx, m.name, x + 24, y0 + 84, 24, PAL.white, 900);
    leftText(ctx, m.tag, x + 24, y0 + 110, 13, m.color, 700, 'mono');
    divider(ctx, x + 24, y0 + 132, cardW - 48, m.color);
    ctx.save();
    ctx.font = mono(14, 600);
    ctx.fillStyle = '#c6cde6';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    wrapText(ctx, m.desc, x + 24, y0 + 148, cardW - 48, 20);
    ctx.restore();
    leftText(ctx, 'GOAL', x + 24, y0 + 258, 12, PAL.faint, 700, 'mono');
    ctx.save();
    ctx.font = mono(13, 600);
    ctx.fillStyle = PAL.dim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    wrapText(ctx, m.goal, x + 24, y0 + 278, cardW - 48, 18);
    ctx.restore();
    const rec = modeRecord(scores, m.key);
    const by = y0 + cardH - 34;
    leftText(ctx, 'BEST', x + 24, by, 13, PAL.faint, 700, 'mono');
    rightText(ctx, rec.best > 0 ? fmt(rec.best) : '—', x + cardW - 24, by, 18, rec.best > 0 ? C('gold') : PAL.faint, 800, 'mono');
    registerButton(`mode-${m.key}`, x, y0, cardW, cardH, m.name, 'modeselect');
  });

  drawButton(ctx, 'mode-back', 'BACK TO TITLE', CX - 130, 576, 260, 48, C('cyan'), 'modeselect', 'ESC');
  drawControlsFooter(ctx, H - 26, ['1 / 2 / 3 — PICK A MODE', 'CLICK A CARD TO START', 'ESC — BACK']);
}

// ---------------------------------------------------------------------------
// HELP — controls table, how coins/upgrades/relics/combo work, goal per mode.
// ---------------------------------------------------------------------------

const HELP_CONTROLS = [
  { keys: 'ARROWS / WASD', action: 'Move the Volt Runner (8-way, arena bounds)' },
  { keys: 'SPACE (hold)', action: 'Fire your cannon — hold for continuous fire' },
  { keys: 'MOUSE', action: 'Aim assist: shots track the cursor when you move it' },
  { keys: 'P / ESC', action: 'Pause / resume the run' },
  { keys: 'M', action: 'Mute / unmute all synthesized sound' },
  { keys: 'H', action: 'Open / close this help screen' },
  { keys: '1 / 2 / 3', action: 'On mode select: start Survival / Chase / Boss Rush' },
  { keys: '1 – 8 (shop)', action: 'Buy an upgrade in the between-wave shop' },
  { keys: 'ENTER / SPACE', action: 'Confirm, start, or play again on the game-over screen' },
];

const HELP_SYSTEMS = [
  {
    title: 'COINS',
    color: '#ffd23e',
    body: 'Enemies drop coins when destroyed and coins drift across the arena for a few seconds before fading. Coins are the vault currency: they buy upgrades in the between-wave shop and they are the score fuel in Time-Attack Chase, where every coin also adds +2 seconds to the clock.',
  },
  {
    title: 'UPGRADES (SHOP)',
    color: '#22e6ff',
    body: 'Between waves the shop opens. Spend coins on fire rate, damage, multi-shot, shield, magnet radius, move speed, max lives and bomb stock. Costs rise each time you buy the same upgrade. Upgrades persist for the whole run — there is no refund, so spend like it matters.',
  },
  {
    title: 'RELICS',
    color: '#ff2fb3',
    body: 'Rare drops from elite enemies and bosses. A relic is a permanent run modifier: chain lightning on kill, coin value x2, a revive at 1 life, bullets that pierce, or a slow field around the ship. You can hold up to 3 relics; a fourth drop lets you swap one out.',
  },
  {
    title: 'COMBO METER',
    color: '#3dff8e',
    body: 'Kills and coin pickups feed the combo meter. The multiplier climbs x1 → x2 → x3 → x5 as the meter fills, and every point you score is multiplied by it. Taking a hit halves the meter; going 4 seconds without a kill or a pickup lets it decay. Keep the chain alive.',
  },
  {
    title: 'WAVES & BOSSES',
    color: '#ff9f1c',
    body: 'Survival waves get denser and faster; every 5th wave ends in a mini-boss. Boss Rush is three guardians back to back with no shop in between. Enemy bullets are magenta — dodge them, they are the only thing that hurts you. Your own bullets are cyan.',
  },
];

function drawHelp(ctx, state, best, scores) {
  dimArena(ctx, 0.72);
  drawTopStrip(ctx, state, 'HOW TO PLAY');
  centerText(ctx, 'HOW TO PLAY', CX, 96, 38, PAL.white, C('cyan'), 900);

  // Left column: controls table.
  const lx = 70;
  const lw = 520;
  panel(ctx, lx, 132, lw, 300, C('cyan'), 'rgba(8, 11, 28, 0.94)');
  leftText(ctx, 'CONTROLS', lx + 22, 158, 17, C('cyan'), 800);
  divider(ctx, lx + 22, 176, lw - 44, C('cyan'));
  let cy = 196;
  for (const row of HELP_CONTROLS) {
    leftText(ctx, row.keys, lx + 22, cy, 13, PAL.white, 800, 'mono');
    ctx.save();
    ctx.font = mono(12, 600);
    ctx.fillStyle = PAL.dim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    wrapText(ctx, row.action, lx + 218, cy - 8, lw - 240, 16);
    ctx.restore();
    cy += 30;
  }
  // Goal box under the controls.
  panel(ctx, lx, 448, lw, 150, C('gold'), 'rgba(8, 11, 28, 0.94)');
  leftText(ctx, 'THE GOAL', lx + 22, 474, 17, C('gold'), 800);
  divider(ctx, lx + 22, 492, lw - 44, C('gold'));
  ctx.save();
  ctx.font = mono(13, 600);
  ctx.fillStyle = '#c6cde6';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  wrapText(
    ctx,
    'Crack the vault. Earn coins, buy upgrades, stack relics, keep the combo alive — and push your score past the best on the board. Every mode scores differently; every mode rewards aggression.',
    lx + 22, 506, lw - 44, 19,
  );
  ctx.restore();

  // Right column: the five systems, one panel each.
  const rx = 630;
  const rw = 580;
  let ry = 132;
  for (const sys of HELP_SYSTEMS) {
    const rh = sys.title === 'COINS' || sys.title === 'RELICS' ? 96 : 92;
    panel(ctx, rx, ry, rw, rh, sys.color, 'rgba(8, 11, 28, 0.94)');
    ctx.save();
    ctx.fillStyle = sys.color;
    ctx.fillRect(rx + 14, ry + 14, 6, rh - 28);
    ctx.restore();
    leftText(ctx, sys.title, rx + 34, ry + 24, 15, sys.color, 800);
    ctx.save();
    ctx.font = mono(12.5, 600);
    ctx.fillStyle = '#c6cde6';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    wrapText(ctx, sys.body, rx + 34, ry + 42, rw - 56, 17);
    ctx.restore();
    ry += rh + 10;
  }

  drawButton(ctx, 'help-back', 'BACK', CX - 110, 640, 220, 44, C('cyan'), 'help', 'H / ESC');
  drawControlsFooter(ctx, H - 14, ['H — CLOSE HELP', 'ESC — BACK']);
}

// ---------------------------------------------------------------------------
// PAUSED — run stats, resume / restart / quit.
// ---------------------------------------------------------------------------

function drawPaused(ctx, state, best, scores) {
  dimArena(ctx, 0.78);
  drawTopStrip(ctx, state, modeName(state && state.mode));
  centerText(ctx, 'PAUSED', CX, 130, 64, PAL.white, C('cyan'), 900);
  centerText(ctx, 'Take a breath. The vault is not going anywhere.', CX, 176, 15, PAL.dim, null, 600, 'mono');

  const s = state || {};
  const pw = 460;
  const px = CX - pw / 2;
  panel(ctx, px, 210, pw, 250, C('cyan'), 'rgba(8, 11, 28, 0.95)');
  leftText(ctx, 'CURRENT RUN', px + 24, 236, 15, C('cyan'), 800);
  divider(ctx, px + 24, 254, pw - 48, C('cyan'));
  const rows = [
    ['MODE', modeName(s.mode)],
    ['SCORE', fmt(s.score)],
    ['BEST', fmt(overallBest(best, scores))],
    ['WAVE', String(s.wave == null ? 1 : s.wave)],
    ['LIVES', s.lives == null ? '—' : '♥'.repeat(Math.max(0, Math.min(9, s.lives)))],
    ['COINS', fmt(s.coins)],
    ['COMBO', s.combo ? `x${Number(s.combo.multiplier || s.combo) || 1}` : 'x1'],
    ['TIME', fmtTime(s.time || s.elapsed || 0)],
  ];
  let ry = 278;
  for (const [label, value] of rows) {
    leftText(ctx, label, px + 24, ry, 14, PAL.faint, 700, 'mono');
    rightText(ctx, String(value), px + pw - 24, ry, 15, PAL.white, 700, 'mono');
    ry += 23;
  }
  // Relic chips, if any — first relic expanded, the rest counted.
  const relics = Array.isArray(s.relics) ? s.relics : [];
  if (relics.length > 0) {
    const first = relicLine(relics[0]);
    const extra = relics.length > 1 ? `  (+${relics.length - 1} more)` : '';
    centerText(ctx, `RELICS: ${first}${extra}`, CX, 478, 13, C('magenta'), null, 700, 'mono');
  }

  drawButton(ctx, 'pause-resume', 'RESUME', CX - 260, 510, 160, 52, C('green'), 'paused', 'P');
  drawButton(ctx, 'pause-restart', 'RESTART', CX - 80, 510, 160, 52, C('orange'), 'paused', 'R');
  drawButton(ctx, 'pause-quit', 'QUIT TO TITLE', CX + 100, 510, 160, 52, C('red'), 'paused', 'ESC');
  drawControlsFooter(ctx, H - 26, ['P — RESUME', 'R — RESTART RUN', 'ESC — QUIT TO TITLE', 'M — MUTE']);
}

// ---------------------------------------------------------------------------
// SHOP — between waves. 8 upgrades, buy with keys 1-8 or click.
// ---------------------------------------------------------------------------

export const SHOP_UPGRADES = [
  // Coordinator note (integration): this catalog MUST match shop.js UPGRADES
  // (same ids, base costs, growth 1.6, max levels) — the shop overlay shows
  // these rows and shop.js buyUpgrade() charges them. Earlier drafts used
  // different ids, so clicks bought nothing.
  { key: '1', id: 'rapid-fire', name: 'RAPID FIRE', desc: '+18% fire rate per level. More bolts, same trigger finger.', base: 30, growth: 1.6, max: 5, color: '#22e6ff' },
  { key: '2', id: 'heavy-rounds', name: 'HEAVY ROUNDS', desc: '+1 damage per level. Fewer hits to crack a tanker.', base: 40, growth: 1.6, max: 5, color: '#ff9f1c' },
  { key: '3', id: 'thrusters', name: 'THRUSTERS', desc: '+12% move speed per level. Out-turn a seeker, outrun a dasher.', base: 25, growth: 1.6, max: 5, color: '#a06bff' },
  { key: '4', id: 'shield-plating', name: 'SHIELD PLATING', desc: '+1 shield charge per level (max 3). A shield eats one hit free.', base: 45, growth: 1.6, max: 3, color: '#3dff8e' },
  { key: '5', id: 'magnet-coil', name: 'MAGNET COIL', desc: '+70 magnet radius per level. Coins drift home from farther away.', base: 20, growth: 1.6, max: 4, color: '#ffd23e' },
  { key: '6', id: 'split-shot', name: 'SPLIT SHOT', desc: '+1 projectile per level (max 3 extra). Fan the grid with bolts.', base: 60, growth: 1.6, max: 3, color: '#ff2fb3' },
  { key: '7', id: 'extra-hull', name: 'EXTRA HULL', desc: '+1 max hull and +1 life per level. The Vault forgives — twice.', base: 80, growth: 1.6, max: 2, color: '#ff3b5c' },
  { key: '8', id: 'coin-greed', name: 'COIN GREED', desc: '+25% coins from all sources per level. The Vault pays interest.', base: 35, growth: 1.6, max: 4, color: '#ffffff' },
];

export function shopCost(upg, level) {
  const lvl = Math.max(0, Number(level) || 0);
  return Math.round(upg.base * Math.pow(upg.growth, lvl));
}

function upgradeLevel(state, id) {
  if (!state) return 0;
  if (state.upgrades && typeof state.upgrades[id] === 'number') return state.upgrades[id];
  if (Array.isArray(state.upgrades)) {
    const found = state.upgrades.find((u) => u && (u.id === id || u.name === id));
    return found ? Number(found.level || found.count || 0) : 0;
  }
  return 0;
}

function drawShop(ctx, state, best, scores) {
  dimArena(ctx, 0.66);
  const s = state || {};
  const coins = Number(s.coins) || 0;
  drawTopStrip(ctx, s, `WAVE ${Number(s.wave) || 1} CLEARED — SHOP`);
  centerText(ctx, 'WAVE SHOP', CX, 92, 40, PAL.white, C('gold'), 900);
  centerText(ctx, `Wave ${Number(s.wave) || 1} cleared. Spend your coins before the next wave drops.`, CX, 124, 15, PAL.dim, null, 600, 'mono');

  // Coins balance banner.
  const bw = 420;
  panel(ctx, CX - bw / 2, 146, bw, 56, C('gold'), 'rgba(8, 11, 28, 0.95)');
  drawCoinGlyph(ctx, CX - bw / 2 + 34, 174, 12);
  leftText(ctx, 'YOUR COINS', CX - bw / 2 + 56, 174, 14, PAL.faint, 700, 'mono');
  rightText(ctx, fmt(coins), CX + bw / 2 - 24, 174, 24, C('gold'), 800, 'mono');

  // 8 upgrade cards, 4 per row.
  const cardW = 272;
  const cardH = 158;
  const gapX = 20;
  const gapY = 18;
  const x0 = CX - (cardW * 4 + gapX * 3) / 2;
  const y0 = 222;
  SHOP_UPGRADES.forEach((upg, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = x0 + col * (cardW + gapX);
    const y = y0 + row * (cardH + gapY);
    const level = upgradeLevel(s, upg.id);
    const maxed = level >= upg.max;
    const cost = maxed ? 0 : shopCost(upg, level);
    const afford = !maxed && coins >= cost;
    const edge = maxed ? PAL.faint : afford ? upg.color : '#3a415c';
    panel(ctx, x, y, cardW, cardH, edge, maxed ? 'rgba(8, 11, 28, 0.6)' : 'rgba(8, 11, 28, 0.94)');
    // Key badge.
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + 26, y + 26, 15, 0, Math.PI * 2);
    ctx.fillStyle = maxed ? PAL.faint : upg.color;
    ctx.shadowColor = maxed ? 'transparent' : upg.color;
    ctx.shadowBlur = maxed ? 0 : 10;
    ctx.fill();
    ctx.fillStyle = '#05060f';
    ctx.font = font(15, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(upg.key, x + 26, y + 27);
    ctx.restore();
    leftText(ctx, upg.name, x + 50, y + 26, 16, maxed ? PAL.faint : PAL.white, 800);
    // Level pips.
    for (let p = 0; p < upg.max; p += 1) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + cardW - 24 - p * 20, y + 26, 6, 0, Math.PI * 2);
      ctx.fillStyle = p < level ? upg.color : 'rgba(255,255,255,0.14)';
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.font = mono(12, 600);
    ctx.fillStyle = PAL.dim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    wrapText(ctx, upg.desc, x + 18, y + 52, cardW - 36, 16);
    ctx.restore();
    if (maxed) {
      centerText(ctx, 'MAXED OUT', x + cardW / 2, y + cardH - 28, 15, PAL.faint, null, 800, 'mono');
    } else {
      drawCoinGlyph(ctx, x + 24, y + cardH - 28, 9);
      leftText(ctx, fmt(cost), x + 40, y + cardH - 28, 17, afford ? C('gold') : C('red'), 800, 'mono');
      rightText(ctx, afford ? 'PRESS ' + upg.key : 'NOT ENOUGH', x + cardW - 18, y + cardH - 28, 12, afford ? C('green') : C('red'), 700, 'mono');
    }
    registerButton(`shop-buy-${upg.id}`, x, y, cardW, cardH, `Buy ${upg.name}`, 'shop');
  });

  // Continue button + hint.
  const nextWave = (Number(s.wave) || 1) + 1;
  drawButton(ctx, 'shop-continue', `CONTINUE TO WAVE ${nextWave}`, CX - 190, 592, 380, 52, C('cyan'), 'shop', 'SPACE');
  centerText(ctx, 'Upgrades persist for the whole run. There are no refunds — spend like it matters.', CX, 664, 13, PAL.dim, null, 600, 'mono');
  drawControlsFooter(ctx, H - 14, ['1–8 — BUY UPGRADE', 'SPACE — CONTINUE', 'CLICK A CARD TO BUY']);
}

// ---------------------------------------------------------------------------
// GAME OVER — final score big, best, new-best badge, top-5 table, play again.
// ---------------------------------------------------------------------------

function drawGameOver(ctx, state, best, scores) {
  dimArena(ctx, 0.8);
  const s = state || {};
  const finalScore = Number(s.finalScore != null ? s.finalScore : s.score) || 0;
  const mode = s.mode || 'survival';
  const def = modeDef(mode);
  const rec = modeRecord(scores, mode);
  const bestScore = overallBest(best, scores);
  // New-best test: the final score reaches or beats the recorded mode best. Using >=
  // (not >) on purpose — main.js may already have written this run into `scores`
  // before drawing, in which case the recorded best IS this run's score. A run that
  // ties the old best still earns the badge; a run below it never does.
  const newBest = finalScore > 0 && finalScore >= (rec.best || 0) && (rec.top.length === 0 || finalScore >= (rec.top[0] ? rec.top[0].score : 0));

  centerText(ctx, 'GAME OVER', CX, 96, 58, C('red'), C('red'), 900);
  centerText(ctx, `${def.name}  ·  ${s.wave ? `REACHED WAVE ${s.wave}` : ''}${s.wave && s.time ? '  ·  ' : ''}${s.time ? fmtTime(s.time) : ''}`, CX, 140, 15, PAL.dim, null, 700, 'mono');

  // Final score, big.
  centerText(ctx, 'FINAL SCORE', CX, 196, 16, PAL.faint, null, 700, 'mono');
  centerText(ctx, fmt(finalScore), CX, 248, 72, PAL.white, C('gold'), 900);
  if (newBest) {
    // New-best badge: gold pill, pulsing glow via state.time.
    const pulse = 0.6 + 0.4 * Math.sin((Number(s.time) || 0) * 4);
    ctx.save();
    ctx.globalAlpha = pulse;
    const bw = 300;
    const bx = CX - bw / 2;
    roundRectPath(ctx, bx, 292, bw, 40, 20);
    ctx.fillStyle = C('gold');
    ctx.shadowColor = C('gold');
    ctx.shadowBlur = 18;
    ctx.fill();
    ctx.fillStyle = '#05060f';
    ctx.font = font(18, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★ NEW BEST SCORE ★', CX, 313);
    ctx.restore();
  } else if (bestScore > 0) {
    centerText(ctx, `BEST  ${fmt(bestScore)}`, CX, 312, 18, C('gold'), null, 800, 'mono');
  }

  // Run stats strip.
  const stats = [
    ['WAVE', String(s.wave == null ? '—' : s.wave)],
    ['KILLS', fmt(s.kills)],
    ['COINS EARNED', fmt(s.coinsEarned != null ? s.coinsEarned : s.coins)],
    ['MAX COMBO', s.maxCombo ? `x${s.maxCombo}` : 'x1'],
    ['TIME', fmtTime(s.time || s.elapsed || 0)],
    ['RELICS', Array.isArray(s.relics) && s.relics.length ? String(s.relics.length) : '0'],
  ];
  const sw = 150;
  const sgap = 12;
  const sx0 = CX - (stats.length * sw + sgap * (stats.length - 1)) / 2;
  stats.forEach(([label, value], i) => {
    const x = sx0 + i * (sw + sgap);
    panel(ctx, x, 352, sw, 74, C('cyan'), 'rgba(8, 11, 28, 0.9)');
    centerText(ctx, label, x + sw / 2, 372, 11, PAL.faint, null, 700, 'mono');
    centerText(ctx, value, x + sw / 2, 402, 20, PAL.white, null, 800, 'mono');
  });

  // Where the score came from: the three biggest contributors, one line.
  const parts = scoreBreakdown(s).filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 3);
  if (parts.length > 0) {
    centerText(ctx, 'SCORE FROM: ' + parts.map((p) => `${p.label} ${fmt(p.value)}`).join('  ·  '), CX, 438, 12, PAL.dim, null, 700, 'mono');
  }

  // Top-5 high-score table for this mode.
  const tw = 520;
  const tx = CX - tw / 2;
  const ty = 448;
  panel(ctx, tx, ty, tw, 168, def.color, 'rgba(8, 11, 28, 0.94)');
  leftText(ctx, `TOP 5 — ${def.name}`, tx + 20, ty + 22, 15, def.color, 800);
  rightText(ctx, 'BEST ' + (rec.best > 0 ? fmt(rec.best) : '—'), tx + tw - 20, ty + 22, 13, C('gold'), 700, 'mono');
  divider(ctx, tx + 20, ty + 38, tw - 40, def.color);
  const top = rec.top || [];
  for (let i = 0; i < 5; i += 1) {
    const row = top[i];
    const ry = ty + 58 + i * 20;
    const rank = String(i + 1).padStart(2, '0');
    if (!row) {
      leftText(ctx, rank, tx + 20, ry, 13, PAL.faint, 700, 'mono');
      leftText(ctx, '—  NO RUN RECORDED  —', tx + 56, ry, 13, PAL.faint, 600, 'mono');
      continue;
    }
    const isThisRun = Number(row.score) === finalScore && finalScore > 0;
    leftText(ctx, rank, tx + 20, ry, 13, isThisRun ? C('gold') : PAL.dim, 800, 'mono');
    leftText(ctx, fmt(row.score), tx + 56, ry, 14, isThisRun ? C('gold') : PAL.white, 800, 'mono');
    if (row.wave) leftText(ctx, `WAVE ${row.wave}`, tx + 200, ry, 12, PAL.dim, 600, 'mono');
    rightText(ctx, fmtDate(row.date), tx + tw - 20, ry, 12, PAL.dim, 600, 'mono');
    if (isThisRun) {
      ctx.save();
      ctx.strokeStyle = C('gold');
      ctx.lineWidth = 1;
      ctx.strokeRect(tx + 12, ry - 10, tw - 24, 19);
      ctx.restore();
    }
  }

  drawButton(ctx, 'over-again', 'PLAY AGAIN', CX - 260, 636, 240, 52, C('cyan'), 'over', 'SPACE');
  drawButton(ctx, 'over-modes', 'CHANGE MODE', CX + 20, 636, 240, 52, C('magenta'), 'over', '1 / 2 / 3');
  drawControlsFooter(ctx, H - 12, ['SPACE — PLAY AGAIN', 'ESC — TITLE', 'M — MUTE']);
}

// ---------------------------------------------------------------------------
// Dispatcher.
// ---------------------------------------------------------------------------

/**
 * Draw the overlay screen for the current non-play state. Clears and rebuilds
 * `buttonRects` on every call. SCREEN_PLAY intentionally draws nothing here —
 * the arena HUD is rendered by render.js during play.
 */
export function drawOverlay(ctx, screen, state, best, scores) {
  clearButtons();
  const t = Number((state && state.time) || 0);
  switch (screen) {
    case SCREEN_TITLE:
      drawTitle(ctx, state, best, scores, t);
      break;
    case SCREEN_MODESELECT:
      drawModeSelect(ctx, state, best, scores, t);
      break;
    case SCREEN_HELP:
      drawHelp(ctx, state, best, scores);
      break;
    case SCREEN_PAUSED:
      drawPaused(ctx, state, best, scores);
      break;
    case SCREEN_SHOP:
      drawShop(ctx, state, best, scores);
      break;
    case SCREEN_OVER:
      drawGameOver(ctx, state, best, scores);
      break;
    case SCREEN_PLAY:
    default:
      // During play the HUD lives in render.js; unknown screens draw nothing
      // rather than crashing the frame.
      break;
  }
}

export { SCREEN_TITLE, SCREEN_MODESELECT, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_OVER, SCREEN_HELP, SCREEN_SHOP };

// ---------------------------------------------------------------------------
// Attract background + run-summary extras.
//
// These are used by the screens above: the title runs a slow starfield and
// nebula drift behind the logo, the pause screen expands relic names into
// their one-line effects, and game over shows a score breakdown so the
// player can see exactly where the final number came from.
// ---------------------------------------------------------------------------

/** Deterministic pseudo-random from an integer seed (mulberry32). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 90 fixed stars + 3 nebula blobs, drifting slowly with time `t` (seconds). */
const ATTRACT_STARS = (() => {
  const rand = mulberry32(0x9e3779b9);
  const stars = [];
  for (let i = 0; i < 90; i += 1) {
    stars.push({
      x: rand() * W,
      y: rand() * H,
      r: 0.6 + rand() * 1.8,
      speed: 6 + rand() * 22,
      twinkle: rand() * Math.PI * 2,
      color: rand() < 0.6 ? '#9fd8ff' : rand() < 0.8 ? '#ffb3dd' : '#fff3b0',
    });
  }
  return stars;
})();

const ATTRACT_NEBULAE = [
  { x: 0.22, y: 0.28, r: 260, color: 'rgba(34, 230, 255, 0.10)' },
  { x: 0.78, y: 0.62, r: 300, color: 'rgba(255, 47, 179, 0.09)' },
  { x: 0.55, y: 0.85, r: 220, color: 'rgba(255, 210, 62, 0.07)' },
];

/** Starfield + nebulae + a slow horizontal scanline, drawn under the title. */
function drawAttractBackground(ctx, t) {
  ctx.save();
  ctx.fillStyle = '#04050d';
  ctx.fillRect(0, 0, W, H);
  for (const n of ATTRACT_NEBULAE) {
    const grad = ctx.createRadialGradient(n.x * W, n.y * H, 0, n.x * W, n.y * H, n.r);
    grad.addColorStop(0, n.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }
  for (const s of ATTRACT_STARS) {
    const y = (s.y + t * s.speed) % H;
    const alpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + s.twinkle));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Scanline sweeping top to bottom every ~9 seconds.
  const scanY = ((t * 80) % (H + 120)) - 60;
  const scan = ctx.createLinearGradient(0, scanY - 40, 0, scanY + 40);
  scan.addColorStop(0, 'rgba(34, 230, 255, 0)');
  scan.addColorStop(0.5, 'rgba(34, 230, 255, 0.06)');
  scan.addColorStop(1, 'rgba(34, 230, 255, 0)');
  ctx.fillStyle = scan;
  ctx.fillRect(0, scanY - 40, W, 80);
  ctx.restore();
}

/** One-line effect text for every relic the world can drop. */
export const RELIC_DEFS = {
  'chain-lightning': { name: 'CHAIN LIGHTNING', blurb: 'kills arc lightning to 2 nearby enemies' },
  'greed-core': { name: 'GREED CORE', blurb: 'every coin is worth double' },
  'second-wind': { name: 'SECOND WIND', blurb: 'revive once at 1 life when you would die' },
  'piercing-rounds': { name: 'PIERCING ROUNDS', blurb: 'bullets pass through enemies' },
  'slow-field': { name: 'SLOW FIELD', blurb: 'enemies near the ship move 30% slower' },
  'overcharge': { name: 'OVERCHARGE', blurb: 'combo decays half as fast' },
};

/** Human-readable relic line for the pause screen ("NAME — effect"). */
export function relicLine(relic) {
  const key = typeof relic === 'string' ? relic : (relic && (relic.id || relic.key || relic.name)) || '';
  const def = RELIC_DEFS[String(key).toLowerCase().replace(/[^a-z-]/g, '')];
  const label = (relic && relic.name) || (def && def.name) || String(key).toUpperCase();
  const blurb = (relic && relic.blurb) || (def && def.blurb) || 'a vault relic';
  return `${label} — ${blurb}`;
}

/**
 * Score breakdown for the game-over screen, computed from the run's own
 * counters. The parts are informational (the world owns the true total);
 * each line shows where the points came from so a player can see whether
 * kills, coins, waves or the combo did the heavy lifting.
 */
export function scoreBreakdown(state) {
  // Honest breakdown: the world's own score-by-source ledger (world.js
  // addScore records the exact gained amount per source, multipliers
  // included), so the parts always sum to the final score. Coordinator
  // note (integration): the old version recomputed from a formula
  // (kills x 100, coins x 25, wave x 500) that totalled 5,075 against a
  // real final score of 1,710.
  const s = state || {};
  const ledger = s.scoreBySource || {};
  const LABELS = { kill: 'KILLS', wave: 'WAVE BONUS', coin: 'COINS', orb: 'ORBS', boss: 'BOSS BONUS', graze: 'GRAZE', combo: 'COMBO' };
  return Object.entries(ledger)
    .filter(([, v]) => Number(v) > 0)
    .map(([k, v]) => ({ label: LABELS[k] || String(k).toUpperCase(), value: Math.round(Number(v)) || 0, detail: '' }));
}

// ---------------------------------------------------------------------------
// Transient overlays — drawn over live play, not as screens.
//
// main.js calls these between drawOverlay screens: drawCountdown while a
// wave is about to start, drawBossIntro when a guardian spawns, and
// drawWaveClearBanner in the beat between the last enemy dying and the shop
// opening. They are exported here (not inside drawOverlay) because they
// overlay the arena while the game is still in SCREEN_PLAY.
// ---------------------------------------------------------------------------

/** Big 3-2-1-GO countdown before a wave starts. `count` is 3, 2, 1 or 0 (GO). */
export function drawCountdown(ctx, state, count) {
  const wave = Number((state && state.wave) || 1);
  ctx.save();
  ctx.fillStyle = 'rgba(3, 4, 12, 0.45)';
  ctx.fillRect(0, 0, W, H);
  centerText(ctx, `WAVE ${wave}`, CX, H / 2 - 110, 30, C('cyan'), C('cyan'), 800, 'mono');
  divider(ctx, CX - 180, H / 2 - 72, 360, C('cyan'));
  if (count > 0) {
    centerText(ctx, String(count), CX, H / 2 + 30, 150, PAL.white, C('magenta'), 900);
  } else {
    centerText(ctx, 'GO!', CX, H / 2 + 30, 150, C('green'), C('green'), 900);
  }
  centerText(ctx, 'GET READY — THEY ARE COMING', CX, H / 2 + 130, 16, PAL.dim, null, 700, 'mono');
  ctx.restore();
}

const BOSS_INTROS = {
  sentry: { name: 'THE SENTRY', sub: 'GUARDIAN I — THE GATE KEEPS WHAT IT TAKES', color: '#22e6ff' },
  weaver: { name: 'THE WEAVER QUEEN', sub: 'GUARDIAN II — SHE SEWS THE BULLET HELL', color: '#ff2fb3' },
  core: { name: 'THE VAULT CORE', sub: 'GUARDIAN III — BREAK IT AND THE VAULT IS YOURS', color: '#ffd23e' },
};

/** Full-width boss intro banner: name, subtitle, and a health-bar preview. */
export function drawBossIntro(ctx, bossKey, boss) {
  const intro = BOSS_INTROS[String(bossKey || '').toLowerCase()] || {
    name: (boss && (boss.name || boss.title)) || 'VAULT GUARDIAN',
    sub: 'A GUARDIAN AWAKENS',
    color: '#ff2fb3',
  };
  const frac = boss ? bossHpFraction(boss) : 1;
  ctx.save();
  ctx.fillStyle = 'rgba(3, 4, 12, 0.6)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = intro.color;
  ctx.fillRect(0, H / 2 - 96, W, 3);
  ctx.fillRect(0, H / 2 + 96, W, 3);
  centerText(ctx, 'WARNING', CX, H / 2 - 64, 18, intro.color, intro.color, 800, 'mono');
  centerText(ctx, intro.name, CX, H / 2 + 6, 56, PAL.white, intro.color, 900);
  centerText(ctx, intro.sub, CX, H / 2 + 56, 15, PAL.dim, null, 700, 'mono');
  // Health bar preview (full at intro).
  const bw = 420;
  const bx = CX - bw / 2;
  const by = H / 2 + 78;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(bx, by, bw, 10);
  ctx.fillStyle = intro.color;
  ctx.shadowColor = intro.color;
  ctx.shadowBlur = 10;
  ctx.fillRect(bx, by, bw * (frac === null ? 1 : Math.max(0, Math.min(1, frac))), 10);
  ctx.restore();
}

/** "WAVE N CLEARED" beat: bonus breakdown, coins earned, shop hint. */
export function drawWaveClearBanner(ctx, state) {
  const s = state || {};
  const wave = Number(s.wave) || 1;
  const bonus = Math.max(0, wave) * 250;
  const coinsEarned = Number(s.waveCoinsEarned || s.coinsEarned) || 0;
  ctx.save();
  ctx.fillStyle = 'rgba(3, 4, 12, 0.55)';
  ctx.fillRect(0, 0, W, H);
  centerText(ctx, `WAVE ${wave} CLEARED`, CX, H / 2 - 70, 52, C('green'), C('green'), 900);
  divider(ctx, CX - 220, H / 2 - 30, 440, C('green'));
  const lines = [
    ['WAVE BONUS', `+${fmt(bonus)}`],
    ['COINS EARNED THIS WAVE', `+${fmt(coinsEarned)}`],
    ['TOTAL COINS', fmt(s.coins)],
  ];
  let y = H / 2 + 6;
  for (const [label, value] of lines) {
    leftText(ctx, label, CX - 200, y, 16, PAL.dim, 700, 'mono');
    rightText(ctx, value, CX + 200, y, 18, PAL.white, 800, 'mono');
    y += 34;
  }
  const blink = Math.floor((Number(s.time) || 0) * 2) % 2 === 0;
  if (blink) centerText(ctx, 'SHOP OPENING — SPEND YOUR COINS', CX, y + 22, 18, C('gold'), C('gold'), 800);
  ctx.restore();
}
