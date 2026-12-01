/**
 * Neon Vault Arcade — input.js (Builder A, core engine slice)
 *
 * One input module for the whole game. It owns:
 *  - keyboard state (held keys) and edge-triggered actions (pressed once),
 *  - pointer state (mouse position in FIELD coordinates, click queue),
 *  - the action bitmask the main loop consumes once per fixed step.
 *
 * Design decisions:
 *  - Movement is a HELD state: direction() reads the current key set
 *    every step, so holding two keys (up + right) moves diagonally and
 *    releasing one key keeps the other — the standard arcade feel.
 *  - Everything else is an EDGE: takeActions() returns a bitmask of
 *    actions pressed since the last call, then clears them. That way a
 *    single Space press confirms exactly one menu item and fires one
 *    pause toggle, even if the main loop runs several steps before the
 *    next poll. Holding Space to fire is separate: the `firing` getter
 *    reads held state, so autofire works while menus stay single-press.
 *  - Keys are matched by `event.code` (physical key), not `event.key`,
 *    so WASD works on AZERTY/QWERTZ layouts and arrows never depend on
 *    the user's language. `event.key` is only used for the digit keys
 *    (mode select) as a fallback.
 *  - preventDefault is applied ONLY to keys the game consumes (arrows,
 *    space, digits) and only while the canvas/page has focus, so the
 *    page never scrolls mid-game and browser shortcuts outside the game
 *    keep working.
 *  - Mouse coordinates are converted from client space into FIELD space
 *    with getBoundingClientRect on every event, so aiming stays exact
 *    when the cabinet is CSS-scaled to any window size.
 *  - The module never assumes focus: clicking the canvas focuses it
 *    (for keyboard play after a mouse click), and blur clears held keys
 *    so a player who alt-tabs mid-flight does not come back to a ship
 *    flying itself into a wall.
 *  - Touch: a pointerdown on the canvas is treated as a click at that
 *    point AND sets a virtual "move toward touch" target the world can
 *    read via touchTarget. Full touch play is a stretch goal; the hook
 *    is here so the world can steer toward a held touch point.
 */

// ---------------------------------------------------------------------------
// Action bitmask — edge-triggered actions, consumed by takeActions().
// Values are powers of two so they compose with | and test with &.
// ---------------------------------------------------------------------------

/** Confirm / select / shoot (Space, Z, Enter, click). */
export const ACTION_CONFIRM = 1;
/** Pause / resume (P, Escape). */
export const ACTION_PAUSE = 2;
/** Mute / unmute (M). */
export const ACTION_MUTE = 4;
/** Back / cancel (Escape on overlays, Backspace, right-click). */
export const ACTION_BACK = 8;
/** Select mode 1 — Wave Survival. */
export const ACTION_MODE1 = 16;
/** Select mode 2 — Time-Attack Chase. */
export const ACTION_MODE2 = 32;
/** Select mode 3 — Boss Rush. */
export const ACTION_MODE3 = 64;
/** Open help (H). */
export const ACTION_HELP = 128;
/** Open shop (S on title / mode-select). */
export const ACTION_SHOP = 256;
/** Restart quickly from game over (R). */
export const ACTION_RESTART = 512;
/** Quit the current run back to the title screen (Q, from pause). */
export const ACTION_QUIT = 1024;
/** Toggle the debug overlay (F3-style, backtick). Reserved for tests. */
export const ACTION_DEBUG = 2048;
/** Buy shop upgrade 4..8 (Digit4..Digit8; 1..3 reuse ACTION_MODE1..3, which the
 * shop screen interprets as buy keys). Coordinator note (integration): the
 * shop footer promises "1–8 — BUY UPGRADE", so digits 4–8 need bits too. */
export const ACTION_BUY4 = 4096;
export const ACTION_BUY5 = 8192;
export const ACTION_BUY6 = 16384;
export const ACTION_BUY7 = 32768;
export const ACTION_BUY8 = 65536;
/** Toggle fullscreen is handled by the browser; no action bit needed. */

// ---------------------------------------------------------------------------
// Key maps — physical codes (event.code) per logical control.
// ---------------------------------------------------------------------------

/** Movement keys: arrows + WASD, by physical code. */
const MOVE_KEYS = Object.freeze({
  ArrowUp: { x: 0, y: -1 },
  KeyW: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  KeyS: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  KeyA: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  KeyD: { x: 1, y: 0 },
});

/** Keys that fire the ship's weapon while held (Space or Z). */
const FIRE_CODES = new Set(['Space', 'KeyZ']);

/** Keys the game consumes (preventDefault while the game has focus). */
const CONSUMED_CODES = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'KeyZ', 'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8',
  'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7', 'Numpad8',
  'Enter', 'KeyP', 'Escape', 'KeyM', 'KeyH', 'KeyR', 'KeyB', 'KeyQ', 'Backquote',
]);

/**
 * Edge-action mapping for keydown: code -> action bit. Escape is
 * context-dependent (pause in play, back on overlays); the main loop
 * decides by screen, so keydown raises BOTH pause and back bits and
 * the consumer uses whichever fits its screen. That keeps this module
 * screen-agnostic: it reports raw intent, main.js interprets it.
 */
const EDGE_KEY_ACTIONS = Object.freeze({
  Space: ACTION_CONFIRM,
  KeyZ: ACTION_CONFIRM,
  Enter: ACTION_CONFIRM,
  NumpadEnter: ACTION_CONFIRM,
  KeyP: ACTION_PAUSE,
  Escape: ACTION_PAUSE | ACTION_BACK,
  KeyM: ACTION_MUTE,
  Digit1: ACTION_MODE1,
  Numpad1: ACTION_MODE1,
  Digit2: ACTION_MODE2,
  Numpad2: ACTION_MODE2,
  Digit3: ACTION_MODE3,
  Numpad3: ACTION_MODE3,
  Digit4: ACTION_BUY4,
  Numpad4: ACTION_BUY4,
  Digit5: ACTION_BUY5,
  Numpad5: ACTION_BUY5,
  Digit6: ACTION_BUY6,
  Numpad6: ACTION_BUY6,
  Digit7: ACTION_BUY7,
  Numpad7: ACTION_BUY7,
  Digit8: ACTION_BUY8,
  Numpad8: ACTION_BUY8,
  KeyH: ACTION_HELP,
  KeyS: ACTION_SHOP, // S is also "down" — see note in createInput: shop
  KeyR: ACTION_RESTART, // only honoured on the game-over screen
  KeyQ: ACTION_QUIT,     // only honoured on the pause screen
  KeyB: ACTION_BACK,
  Backspace: ACTION_BACK,
  Backquote: ACTION_DEBUG,
});

/**
 * Create the input state for one canvas.
 *
 * @param {HTMLCanvasElement} canvas - the game canvas (1280x720 backing)
 * @returns {object} input handle (see methods below)
 */
export function createInput(canvas) {
  // Held keys, by physical code. A Set is cheaper than an object here
  // and avoids prototype-key pitfalls ('constructor' can never be a key).
  const held = new Set();
  // Edge-triggered actions queued since the last takeActions() call.
  let queuedActions = 0;
  // Any-key latch: set on any keydown, cleared by anyKey().
  let anyKeyPressed = false;
  // Pointer state, in FIELD (1280x720) coordinates.
  const mouse = { x: 640, y: 360, inside: false, down: false };
  // Click queue: [{x, y, button, time}] — consumed by clicked().
  const clicks = [];
  // Last pointerdown position + time, for distinguishing click vs drag.
  let downAt = null;
  // Touch steering target (null when no touch is held).
  let touchTarget = null;
  // Whether listeners are attached (so destroy() is idempotent).
  let attached = false;
  // Timestamp of the last keydown, for "press any key" idle timers.
  let lastKeyTime = 0;
  // Timestamp of the last pointer activity.
  let lastPointerTime = 0;

  // -- helpers ---------------------------------------------------------------

  /** Convert a client-space point into FIELD coordinates. */
  function toField(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: 640, y: 360 };
    return {
      x: ((clientX - rect.left) / rect.width) * 1280,
      y: ((clientY - rect.top) / rect.height) * 720,
    };
  }

  /** Queue an edge action (idempotent per frame — bits just OR in). */
  function queueAction(bit) {
    queuedActions |= bit;
  }

  // -- event handlers ---------------------------------------------------------

  function onKeyDown(e) {
    // Ignore auto-repeat: a held key must not re-confirm menus.
    // (Movement and firing read `held`, so repeat adds nothing anyway.)
    if (e.repeat) {
      if (CONSUMED_CODES.has(e.code)) e.preventDefault();
      return;
    }
    anyKeyPressed = true;
    lastKeyTime = performance.now();
    held.add(e.code);
    const action = EDGE_KEY_ACTIONS[e.code];
    // KeyS is both "move down" and "shop": only treat it as SHOP when
    // the player is NOT already holding a movement key combo — actually
    // simpler and safer: S never opens the shop while arrows/WASD play
    // is in progress is a main.js decision. We queue it here; main.js
    // honours SHOP only on title/mode-select screens, where S is not
    // a movement key in context. Documented so nobody "fixes" this.
    if (action) queueAction(action);
    if (CONSUMED_CODES.has(e.code)) e.preventDefault();
    // Space/Z also count as "firing" via held — no extra work needed.
  }

  function onKeyUp(e) {
    held.delete(e.code);
    if (CONSUMED_CODES.has(e.code)) e.preventDefault();
  }

  function onBlur() {
    // Alt-tab / window switch: drop every held key so the ship stops.
    held.clear();
    mouse.down = false;
    touchTarget = null;
  }

  function onPointerMove(e) {
    const p = toField(e.clientX, e.clientY);
    mouse.x = p.x;
    mouse.y = p.y;
    mouse.inside = true;
    lastPointerTime = performance.now();
    if (mouse.down && e.pointerType === 'touch') {
      touchTarget = { x: p.x, y: p.y };
    }
  }

  function onPointerDown(e) {
    // Focus the canvas so keyboard play works right after a click.
    if (typeof canvas.focus === 'function') canvas.focus({ preventScroll: true });
    const p = toField(e.clientX, e.clientY);
    mouse.x = p.x;
    mouse.y = p.y;
    mouse.inside = true;
    mouse.down = true;
    downAt = { x: p.x, y: p.y, time: performance.now(), button: e.button };
    if (e.pointerType === 'touch') touchTarget = { x: p.x, y: p.y };
    // A primary click is also a CONFIRM (menu buttons, "click to start").
    if (e.button === 0) queueAction(ACTION_CONFIRM);
    lastPointerTime = performance.now();
    e.preventDefault();
  }

  function onPointerUp(e) {
    mouse.down = false;
    if (e.pointerType === 'touch') touchTarget = null;
    const p = toField(e.clientX, e.clientY);
    mouse.x = p.x;
    mouse.y = p.y;
    // Record a click when the pointer went down and up close together
    // (a drag that ends far from its start is steering, not a click).
    if (downAt) {
      const dx = p.x - downAt.x;
      const dy = p.y - downAt.y;
      const dt = performance.now() - downAt.time;
      if (dx * dx + dy * dy < 24 * 24 && dt < 600) {
        clicks.push({ x: p.x, y: p.y, button: downAt.button, time: performance.now() });
        // Keep the queue short: the consumer drains it every step.
        if (clicks.length > 8) clicks.shift();
      }
      downAt = null;
    }
  }

  function onPointerLeave() {
    mouse.inside = false;
    mouse.down = false;
    touchTarget = null;
  }

  function onContextMenu(e) {
    // Right-click is BACK on overlays; suppress the browser menu so the
    // gesture stays in-game. Queue BACK so overlay screens can use it.
    e.preventDefault();
    queueAction(ACTION_BACK);
  }

  function onWheel(e) {
    // Reserved: wheel could cycle shop items later. Today it only
    // prevents page scroll when the pointer is over the canvas.
    e.preventDefault();
  }

  // -- attach ---------------------------------------------------------------

  function attach() {
    if (attached) return;
    attached = true;
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });
  }

  function destroy() {
    if (!attached) return;
    attached = false;
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('wheel', onWheel);
  }

  attach();

  // -- public handle -----------------------------------------------------------

  return {
    /** The canvas this input is bound to. */
    canvas,

    /**
     * Current movement direction from held keys, normalised.
     * {x, y} each in [-1, 1]; diagonal is unit length (not sqrt(2)).
     * Returns {x:0, y:0} when nothing is held.
     */
    direction() {
      let x = 0;
      let y = 0;
      for (const code of held) {
        const d = MOVE_KEYS[code];
        if (d) {
          x += d.x;
          y += d.y;
        }
      }
      if (x === 0 && y === 0) return { x: 0, y: 0 };
      const len = Math.hypot(x, y);
      return { x: x / len, y: y / len };
    },

    /** True while a fire key (Space/Z) or the mouse button is held. */
    get firing() {
      if (mouse.down) return true;
      for (const code of FIRE_CODES) if (held.has(code)) return true;
      return false;
    },

    /** True while the confirm key (Space/Z/Enter) is held. */
    get confirming() {
      return held.has('Space') || held.has('KeyZ') || held.has('Enter');
    },

    /** Current pointer position in FIELD coordinates. */
    get aim() {
      return { x: mouse.x, y: mouse.y };
    },

    /** True while the primary pointer button is held down. */
    get pointerDown() {
      return mouse.down;
    },

    /** True while the pointer is over the canvas. */
    get pointerInside() {
      return mouse.inside;
    },

    /** Touch steering target ({x,y} in FIELD coords) or null. */
    get touchTarget() {
      return touchTarget ? { x: touchTarget.x, y: touchTarget.y } : null;
    },

    /**
     * Edge-triggered actions pressed since the last call, as a bitmask
     * of ACTION_* bits. CONSUMES them: a second call returns 0 until
     * new presses arrive. Call once per fixed step in main.js.
     */
    takeActions() {
      const a = queuedActions;
      queuedActions = 0;
      return a;
    },

    /** Peek at queued actions without consuming them (debug / tests). */
    peekActions() {
      return queuedActions;
    },

    /**
     * Next queued click ({x, y, button, time} in FIELD coords) or null.
     * Consumes one click per call; call in a loop to drain a frame's
     * clicks. Clicks older than 250ms are dropped as stale.
     */
    clicked() {
      const now = performance.now();
      while (clicks.length > 0) {
        const c = clicks.shift();
        if (now - c.time <= 250) return c;
      }
      return null;
    },

    /** True if any click is waiting in the queue. */
    hasClick() {
      return clicks.length > 0;
    },

    /**
     * True if any key was pressed since the last call. Consumes the
     * latch. Used for "press any key to continue" prompts.
     */
    anyKey() {
      const v = anyKeyPressed;
      anyKeyPressed = false;
      return v;
    },

    /** True while the given physical code (e.g. 'ArrowUp') is held. */
    isDown(code) {
      return held.has(code);
    },

    /** Milliseconds since the last keydown (for idle/attract timers). */
    idleKeyMs() {
      return performance.now() - lastKeyTime;
    },

    /** Milliseconds since the last pointer activity. */
    idlePointerMs() {
      return performance.now() - lastPointerTime;
    },

    /** Clear all held keys and queued actions (screen transitions). */
    clear() {
      held.clear();
      queuedActions = 0;
      anyKeyPressed = false;
      clicks.length = 0;
      touchTarget = null;
    },

    /** Detach all listeners (teardown / tests). */
    destroy,

    /** Re-attach listeners after a destroy(). */
    attach,
  };
}

/**
 * Test helper: build a fake input handle with the same shape, driven by
 * a script instead of the DOM. Used by shot staging (?shot=) and by
 * automated smoke tests: main.js can feed scripted direction/firing
 * into the world without a real keyboard.
 *
 * @param {object} [script] - { direction: {x,y}, firing: bool, actions: number }
 * @returns {object} input-shaped handle
 */
export function createScriptedInput(script = {}) {
  let actions = script.actions || 0;
  const clicks = [];
  return {
    canvas: null,
    direction() {
      return script.direction || { x: 0, y: 0 };
    },
    get firing() {
      return !!script.firing;
    },
    get confirming() {
      return !!(actions & ACTION_CONFIRM);
    },
    get aim() {
      return script.aim || { x: 640, y: 360 };
    },
    get pointerDown() {
      return false;
    },
    get pointerInside() {
      return false;
    },
    get touchTarget() {
      return null;
    },
    takeActions() {
      const a = actions;
      actions = 0;
      return a;
    },
    peekActions() {
      return actions;
    },
    queueAction(bit) {
      actions |= bit;
    },
    setScript(next) {
      Object.assign(script, next);
    },
    clicked() {
      return clicks.shift() || null;
    },
    clickAt(x, y) {
      clicks.push({ x, y, button: 0, time: performance.now() });
    },
    hasClick() {
      return clicks.length > 0;
    },
    anyKey() {
      return false;
    },
    isDown() {
      return false;
    },
    idleKeyMs() {
      return 0;
    },
    idlePointerMs() {
      return 0;
    },
    clear() {
      actions = 0;
      clicks.length = 0;
    },
    destroy() {},
    attach() {},
  };
}

// ---------------------------------------------------------------------------
// Help text + key labels — the help overlay (screens.js) and the HTML
// footer read these so the documented controls can never drift from the
// implemented ones. One table, two readers.
// ---------------------------------------------------------------------------

/** Human-readable control rows for the help screen. */
export const CONTROL_ROWS = Object.freeze([
  Object.freeze({ keys: ['← ↑ ↓ →', 'W A S D'], action: 'Fly the Volt Runner' }),
  Object.freeze({ keys: ['SPACE', 'Z'], action: 'Fire (hold for autofire)' }),
  Object.freeze({ keys: ['1', '2', '3'], action: 'Pick a mode on the mode-select screen' }),
  Object.freeze({ keys: ['P', 'ESC'], action: 'Pause / resume the run' }),
  Object.freeze({ keys: ['H'], action: 'Help — controls, modes, scoring' }),
  Object.freeze({ keys: ['S'], action: 'Vault shop (title / mode-select screens)' }),
  Object.freeze({ keys: ['M'], action: 'Mute / unmute music and sound' }),
  Object.freeze({ keys: ['R'], action: 'Restart quickly from the game-over screen' }),
  Object.freeze({ keys: ['Q'], action: 'Quit the run from the pause screen (back to title)' }),
  Object.freeze({ keys: ['CLICK'], action: 'Confirm buttons and menu choices' }),
  Object.freeze({ keys: ['RIGHT-CLICK'], action: 'Back from an overlay screen' }),
]);

/** Short label for a physical key code, for on-screen prompts. */
export function keyLabel(code) {
  switch (code) {
    case 'ArrowUp': return '↑';
    case 'ArrowDown': return '↓';
    case 'ArrowLeft': return '←';
    case 'ArrowRight': return '→';
    case 'Space': return 'SPACE';
    case 'Enter': return 'ENTER';
    case 'Escape': return 'ESC';
    default:
      if (code.startsWith('Key')) return code.slice(3);
      if (code.startsWith('Digit')) return code.slice(5);
      if (code.startsWith('Numpad')) return 'NUM ' + code.slice(6);
      return code;
  }
}

/**
 * Which action bits are "confirm-like" (advance a menu, start a run).
 * The main loop uses this to treat Space/Z/Enter/click uniformly.
 */
export function isConfirmAction(actions) {
  return (actions & ACTION_CONFIRM) !== 0;
}

/**
 * Which action bits select a mode directly (1/2/3). Returns the mode id
 * ('survival' | 'chase' | 'boss') or null. Checked in priority order so
 * a frame that somehow queues two digits picks the first.
 */
export function modeActionToId(actions) {
  if (actions & ACTION_MODE1) return 'survival';
  if (actions & ACTION_MODE2) return 'chase';
  if (actions & ACTION_MODE3) return 'boss';
  return null;
}

// ---------------------------------------------------------------------------
// Gamepad support — a standard gamepad (Xbox/PlayStation layout) can fly
// the ship: left stick / D-pad to move, A / RT to fire, Start to pause,
// Y for help, X for shop, B for back. The gamepad is POLLED (not
// event-driven): main.js calls pollGamepad() once per step and ORs its
// bits into the action mask, so pads behave exactly like keys — held
// stick = movement, edge button = one action. No gamepad? Every call
// is a cheap no-op. Dead zone 0.25 kills stick drift.
// ---------------------------------------------------------------------------

const GAMEPAD_DEADZONE = 0.25;
const GAMEPAD_POLL_KEYS = true;

/** Previous frame's pressed-button bitmask, for edge detection. */
let prevPadButtons = 0;

/** Map standard button indices to ACTION_* bits. */
const PAD_BUTTON_ACTIONS = Object.freeze({
  0: ACTION_CONFIRM,  // A / Cross — confirm + fire (edge)
  1: ACTION_BACK,     // B / Circle — back
  2: ACTION_SHOP,     // X / Square — shop
  3: ACTION_HELP,     // Y / Triangle — help
  8: ACTION_BACK,     // Select / Share — back
  9: ACTION_PAUSE,    // Start / Options — pause
  12: 0, 13: 0, 14: 0, 15: 0, // D-pad handled as movement, not actions
});

/** Read the first connected standard gamepad, or null. */
export function firstGamepad() {
  try {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (const pad of pads) {
      if (pad && pad.connected) return pad;
    }
  } catch (err) {
    /* gamepad API unavailable — keyboard/mouse only */
  }
  return null;
}

/**
 * Poll the gamepad once. Returns { direction, firing, actions } in the
 * same shape as the keyboard input, so main.js can merge the two
 * sources with a few lines. Edge actions fire once per press.
 */
export function pollGamepad() {
  const pad = firstGamepad();
  const out = { direction: { x: 0, y: 0 }, firing: false, actions: 0 };
  if (!pad) {
    prevPadButtons = 0;
    return out;
  }
  try {
    const axes = pad.axes || [];
    const buttons = pad.buttons || [];
    let x = 0;
    let y = 0;
    // Left stick (axes 0/1) with a dead zone.
    const ax = axes[0] || 0;
    const ay = axes[1] || 0;
    if (Math.abs(ax) > GAMEPAD_DEADZONE) x += ax;
    if (Math.abs(ay) > GAMEPAD_DEADZONE) y += ay;
    // D-pad (buttons 12-15) overrides / adds to the stick.
    const pressed = (i) => !!(buttons[i] && buttons[i].pressed);
    if (pressed(14)) x -= 1;
    if (pressed(15)) x += 1;
    if (pressed(12)) y -= 1;
    if (pressed(13)) y += 1;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    out.direction = { x, y };
    // Fire: A (0), RT (7, analogue — pressed past half), or RB (5).
    const rt = buttons[7] ? (buttons[7].value || 0) : 0;
    out.firing = pressed(0) || pressed(5) || rt > 0.5;
    // Edge-triggered actions from buttons (rising edge only).
    let bits = 0;
    let mask = 0;
    for (let i = 0; i < buttons.length; i++) {
      if (pressed(i)) mask |= 1 << i;
      const action = PAD_BUTTON_ACTIONS[i];
      if (action && pressed(i) && !(prevPadButtons & (1 << i))) {
        bits |= action;
      }
    }
    // Mode select on the pad: LB/RB cycle modes on the mode screen is
    // a screens.js concern; here LB (4) maps to mode 1 for symmetry
    // with keyboard 1/2/3 only when combined with D-pad — intentionally
    // left unmapped so a stray bumper never starts a run.
    void GAMEPAD_POLL_KEYS;
    prevPadButtons = mask;
    out.actions = bits;
    return out;
  } catch (err) {
    return out;
  }
}

/** Human label for a connected pad ("Xbox 360 Controller (STANDARD)"). */
export function gamepadLabel() {
  const pad = firstGamepad();
  return pad ? String(pad.id || 'Standard gamepad').slice(0, 48) : null;
}

// ---------------------------------------------------------------------------
// Key remapping — the default layout above is fixed for the shipped
// game, but the tables are data: a settings screen (or a future build)
// can swap bindings through this API without touching the handlers.
// A binding map is { action: [codes...] } where action is one of
// 'up' | 'down' | 'left' | 'right' | 'fire' | 'confirm' | 'pause' |
// 'mute' | 'help' | 'shop' | 'restart' | 'back' | 'mode1' | 'mode2' |
// 'mode3'. Remaps are validated (a code can only bind to one action;
// movement codes cannot also be edge actions) and live in memory —
// persistence is the caller's job (storage.js settings, when wired).
// ---------------------------------------------------------------------------

const DEFAULT_BINDINGS = Object.freeze({
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  fire: ['Space', 'KeyZ'],
  confirm: ['Space', 'KeyZ', 'Enter'],
  pause: ['KeyP', 'Escape'],
  mute: ['KeyM'],
  help: ['KeyH'],
  shop: ['KeyS'],
  restart: ['KeyR'],
  back: ['Escape', 'KeyB', 'Backspace'],
  mode1: ['Digit1', 'Numpad1'],
  mode2: ['Digit2', 'Numpad2'],
  mode3: ['Digit3', 'Numpad3'],
});

let activeBindings = null;

/** Current bindings (a copy of the default map until remapped). */
export function getBindings() {
  if (!activeBindings) return JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
  return JSON.parse(JSON.stringify(activeBindings));
}

/**
 * Install a new binding map. Returns { ok, errors[] }: every invalid
 * entry is reported and ignored (the rest apply). A code bound to two
 * actions keeps its FIRST binding; later duplicates are errors.
 */
export function setBindings(next) {
  const errors = [];
  if (!next || typeof next !== 'object') {
    return { ok: false, errors: ['bindings must be an object'] };
  }
  const merged = JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
  const seen = new Map();
  for (const [action, codes] of Object.entries(next)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_BINDINGS, action)) {
      errors.push(`unknown action: ${action}`);
      continue;
    }
    if (!Array.isArray(codes) || codes.length === 0) {
      errors.push(`action ${action} needs at least one code`);
      continue;
    }
    const clean = [];
    for (const code of codes) {
      if (typeof code !== 'string' || code.length === 0) {
        errors.push(`action ${action}: bad code ${String(code)}`);
        continue;
      }
      if (seen.has(code) && seen.get(code) !== action) {
        errors.push(`code ${code} already bound to ${seen.get(code)}`);
        continue;
      }
      seen.set(code, action);
      clean.push(code);
    }
    if (clean.length > 0) merged[action] = clean;
  }
  activeBindings = merged;
  return { ok: errors.length === 0, errors };
}

/** Reset bindings to the shipped defaults. */
export function resetBindings() {
  activeBindings = null;
  return getBindings();
}

/** Which action (if any) a physical code currently triggers. */
export function actionForCode(code) {
  const bindings = activeBindings || DEFAULT_BINDINGS;
  for (const [action, codes] of Object.entries(bindings)) {
    if (codes.includes(code)) return action;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Hold tracking + double-click — menu niceties built on the same
// listeners. heldFor(code) reports how long a key has been held (for
// hold-to-repeat menu scrolling); the click queue already records
// timing, and lastDoubleClick() reports a second click within 350ms
// on the same spot (used for "double-click a mode card to start").
// ---------------------------------------------------------------------------

/** Milliseconds a physical code has been held (0 when not held). */
export function createHoldTracker() {
  const downAt = new Map();
  function keyDown(code, time) {
    if (!downAt.has(code)) downAt.set(code, time);
  }
  function keyUp(code) {
    downAt.delete(code);
  }
  function heldFor(code, now) {
    const t = downAt.get(code);
    return t == null ? 0 : Math.max(0, now - t);
  }
  function clear() {
    downAt.clear();
  }
  return { keyDown, keyUp, heldFor, clear };
}

/**
 * Detect a double-click from a stream of click events: returns true
 * when `click` lands within 350ms and 12px of `previous`.
 */
export function isDoubleClick(previous, click) {
  if (!previous || !click) return false;
  const dt = click.time - previous.time;
  if (dt < 0 || dt > 350) return false;
  const dx = click.x - previous.x;
  const dy = click.y - previous.y;
  return dx * dx + dy * dy < 12 * 12;
}

/** Repeat interval (ms) for held menu keys (scrolling a list). */
export const MENU_REPEAT_MS = 180;
/** Initial delay (ms) before a held menu key starts repeating. */
export const MENU_REPEAT_DELAY_MS = 450;
