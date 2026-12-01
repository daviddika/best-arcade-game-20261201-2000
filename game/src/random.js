/**
 * Neon Vault Arcade — random.js (Builder A, core engine slice)
 *
 * Deterministic randomness for the whole game. Every system that needs
 * chance — spawning, drops, starfields, particle scatter, music humanise —
 * takes its numbers from a `createRandom(seed)` instance instead of
 * Math.random(), so a run (and a screenshot staged with ?seed=N) is
 * reproducible from its seed alone.
 *
 * The generator is mulberry32: tiny, fast, well-distributed, and easy to
 * reason about. State is a single uint32, so a run can be saved and
 * resumed by storing one number. All methods are pure functions of that
 * state — no hidden globals, no Date.now() inside the generator.
 *
 * Usage:
 *   import { createRandom, hashSeed } from './random.js';
 *   const rng = createRandom(hashSeed('neon-vault-1'));
 *   const x = rng.range(0, FIELD.width);   // float in [0, width)
 *   const kind = rng.pick(['drone', 'weaver', 'tank']);
 *
 * The module also exports small helpers that games reach for constantly:
 * seeded shuffles, weighted picks, gaussian-ish jitter, string seeds and
 * a tiny "bag" sampler (draw without replacement until the bag empties,
 * then refill — the classic way to keep spawns feeling varied without
 * long runs of the same enemy).
 */

/**
 * Turn an arbitrary string into a uint32 seed. FNV-1a hash: short,
 * deterministic, and avalanches well enough that 'seed-1' and 'seed-2'
 * produce unrelated streams. Any string works — mode names, dates,
 * player handles. Non-string input is coerced with String().
 *
 * @param {string} str - anything seed-like
 * @returns {number} uint32 seed (never 0; 0 would degenerate mulberry32)
 */
export function hashSeed(str) {
  const s = String(str);
  let h = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    // FNV prime, kept in 32-bit land with Math.imul.
    h = Math.imul(h, 0x01000193);
  }
  // Never return 0: mulberry32 with state 0 still works, but a zero seed
  // is a classic "forgot to seed" smell — map it to a fixed nonzero.
  return (h >>> 0) || 0x9e3779b9;
}

/**
 * Normalise any seed-like value (number, string, undefined) to a uint32.
 * Numbers are truncated to uint32; strings are hashed; anything else
 * falls back to a fixed default so behaviour stays deterministic.
 *
 * @param {*} seed
 * @returns {number} uint32
 */
export function normaliseSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  if (typeof seed === 'string') return hashSeed(seed);
  if (seed == null) return 0x9e3779b9;
  return hashSeed(String(seed));
}

/**
 * mulberry32 core. Kept internal: callers use createRandom() so the
 * state lives behind methods and cannot be corrupted by accident.
 *
 * @param {number} state - uint32
 * @returns {function(): number} next float in [0, 1)
 */
function mulberry32(state) {
  let a = state >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a seeded random source.
 *
 * @param {*} seed - number, string, or anything normaliseSeed accepts
 * @returns {object} rng with next/range/int/pick/chance/shuffle and more
 */
export function createRandom(seed) {
  const seedValue = normaliseSeed(seed);
  const nextFloat = mulberry32(seedValue);

  // The returned object is a plain bag of closures over one float source.
  // Every method is documented at its definition; together they cover
  // everything world.js, render.js (starfield) and audio.js (humanise)
  // need, so no other module ever calls Math.random() for gameplay.
  const rng = {
    /** The uint32 this stream was seeded with (for save/debug display). */
    seed: seedValue,

    /** Next float in [0, 1). The primitive everything else is built on. */
    next() {
      return nextFloat();
    },

    /** Float in [a, b). Works when a > b too (range is swapped). */
    range(a, b) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      return lo + nextFloat() * (hi - lo);
    },

    /**
     * Integer in [a, b] inclusive. The inclusive upper bound is the
     * arcade convention (a d6 is int(1, 6)); callers that want [a, b)
     * should use Math.floor(rng.range(a, b)) explicitly.
     */
    int(a, b) {
      const lo = Math.ceil(Math.min(a, b));
      const hi = Math.floor(Math.max(a, b));
      if (hi < lo) return lo;
      return lo + Math.floor(nextFloat() * (hi - lo + 1));
    },

    /** Random element of a non-empty array (undefined for empty arrays). */
    pick(arr) {
      if (!arr || arr.length === 0) return undefined;
      return arr[Math.floor(nextFloat() * arr.length)];
    },

    /** True with probability p (0..1). chance(0) is never, chance(1) always. */
    chance(p) {
      if (p <= 0) return false;
      if (p >= 1) return true;
      return nextFloat() < p;
    },

    /**
     * In-place Fisher-Yates shuffle. Returns the same array for chaining.
     * Pass arr.slice() first when the original order must survive.
     */
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(nextFloat() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    },

    /** Random boolean, optionally weighted: sign(0.7) is true 70%. */
    bool(p = 0.5) {
      return nextFloat() < p;
    },

    /** -1 or +1, uniformly. Handy for "left or right" spawn choices. */
    sign() {
      return nextFloat() < 0.5 ? -1 : 1;
    },

    /**
     * Float in [-spread, +spread]. Jitter for positions, angles, timers.
     * angle jitter of ±0.1 rad on a bullet fan reads as "hand-tuned".
     */
    jitter(spread) {
      return (nextFloat() * 2 - 1) * spread;
    },

    /**
     * Approximately gaussian value in [-1, 1] (mean 0) by averaging three
     * uniform draws. Used for particle scatter and spawn clustering so
     * bursts look organic instead of uniformly random.
     */
    gaussian() {
      return (nextFloat() + nextFloat() + nextFloat() - 1.5) / 1.5;
    },

    /**
     * Weighted pick from an array of [value, weight] pairs (or objects
     * with a `weight` field). Weights need not sum to 1; zero/negative
     * weights are skipped. Returns the value, or undefined when the
     * table is empty / all weights are zero.
     */
    weighted(table) {
      let total = 0;
      for (const entry of table) {
        const w = Array.isArray(entry) ? entry[1] : entry.weight;
        if (w > 0) total += w;
      }
      if (total <= 0) return undefined;
      let roll = nextFloat() * total;
      for (const entry of table) {
        const w = Array.isArray(entry) ? entry[1] : entry.weight;
        if (w <= 0) continue;
        roll -= w;
        if (roll <= 0) return Array.isArray(entry) ? entry[0] : entry.value;
      }
      // Floating-point dust: return the last positive entry.
      for (let i = table.length - 1; i >= 0; i--) {
        const entry = table[i];
        const w = Array.isArray(entry) ? entry[1] : entry.weight;
        if (w > 0) return Array.isArray(entry) ? entry[0] : entry.value;
      }
      return undefined;
    },

    /**
     * Weighted pick from an object map { key: weight } — the shape the
     * wave-composition tables in config.js use. Returns the key.
     */
    weightedKeys(map) {
      const entries = [];
      for (const key of Object.keys(map)) {
        const w = map[key];
        if (typeof w === 'number' && w > 0) entries.push([key, w]);
      }
      return rng.weighted(entries);
    },

    /**
     * Random angle in radians, [0, 2π). For radial bursts and spawns.
     */
    angle() {
      return nextFloat() * Math.PI * 2;
    },

    /**
     * Random point inside a circle: { x, y } with uniform area density
     * (sqrt distribution on radius — naive linear radius clusters at
     * the centre, which looks wrong for explosions).
     */
    inCircle(cx, cy, radius) {
      const a = rng.angle();
      const r = Math.sqrt(nextFloat()) * radius;
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
    },

    /**
     * Random point on the border of a rectangle (spawn just off-screen).
     * Returns { x, y, side } where side is 'top' | 'bottom' | 'left' |
     * 'right'. The spawner picks a side first, then a point along it.
     */
    onRectBorder(x, y, w, h, margin = 40) {
      const side = rng.pick(['top', 'bottom', 'left', 'right']);
      if (side === 'top') return { x: rng.range(x, x + w), y: y - margin, side };
      if (side === 'bottom') return { x: rng.range(x, x + w), y: y + h + margin, side };
      if (side === 'left') return { x: x - margin, y: rng.range(y, y + h), side };
      return { x: x + w + margin, y: rng.range(y, y + h), side };
    },

    /**
     * Pick `n` distinct elements from an array (order randomised).
     * Returns fewer than n when the array is shorter. Never mutates.
     */
    sample(arr, n) {
      if (!arr || arr.length === 0 || n <= 0) return [];
      const copy = arr.slice();
      rng.shuffle(copy);
      return copy.slice(0, Math.min(n, copy.length));
    },

    /**
     * Fork a child stream: a new rng seeded from this stream's next
     * output. The parent keeps its own sequence; the child is
     * independent. Used when a subsystem (e.g. the starfield) wants a
     * stable sub-stream that does not disturb spawn ordering.
     */
    fork() {
      return createRandom(Math.floor(nextFloat() * 0xffffffff));
    },

    /**
     * Advance the stream by n draws without using the values. Lets a
     * system skip ahead (e.g. fast-forwarding a staged screenshot) while
     * staying deterministic.
     */
    skip(n) {
      for (let i = 0; i < n; i++) nextFloat();
      return rng;
    },
  };

  return rng;
}

/**
 * A "bag" sampler: draws items without replacement until the bag is
 * empty, then refills and reshuffles. Spawners use this for enemy
 * variety — the player never sees five drones in a row, but over a
 * long run every family appears at its configured rate.
 *
 * @param {*} seed - seed for the bag's internal rng
 * @param {Array} items - the items to cycle through
 * @returns {object} bag with draw() and remaining()
 */
export function createBag(seed, items) {
  const rng = createRandom(seed);
  const source = (items || []).slice();
  let bag = [];
  function refill() {
    bag = source.slice();
    rng.shuffle(bag);
  }
  refill();
  return {
    draw() {
      if (source.length === 0) return undefined;
      if (bag.length === 0) refill();
      return bag.pop();
    },
    remaining() {
      return bag.length;
    },
    reset() {
      refill();
    },
  };
}

/**
 * Deterministic pick of one item per call, cycling through a shuffled
 * deck: like createBag but the deck order is fixed at construction and
 * reshuffles only when exhausted. Convenience wrapper for screens that
 * want a stable rotation (tips on the title screen, for example).
 */
export function createDeck(seed, items) {
  const bag = createBag(seed, items);
  return { next: () => bag.draw(), remaining: () => bag.remaining() };
}

// ---------------------------------------------------------------------------
// Extra helpers — small, pure, and used across the engine.
// ---------------------------------------------------------------------------

/**
 * Roll `count` dice with `sides` faces and sum them (2d6 = rollDice(2, 6)).
 * Classic tabletop notation, handy for damage variance and loot rolls.
 */
export function rollDice(rng, count, sides) {
  let total = 0;
  for (let i = 0; i < count; i++) total += rng.int(1, sides);
  return total;
}

/**
 * Return the INDEX of a weighted pick (rather than the value). Useful
 * when the caller owns parallel arrays (e.g. names[] and weights[]).
 */
export function weightedIndex(rng, weights) {
  let total = 0;
  for (const w of weights) if (w > 0) total += w;
  if (total <= 0) return -1;
  let roll = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] <= 0) continue;
    roll -= weights[i];
    if (roll <= 0) return i;
  }
  return weights.length - 1;
}

/**
 * Generate a deterministic starfield: `count` stars inside a rectangle,
 * each with position, size, brightness phase and drift speed. The
 * renderer seeds one of these at boot and one per shot, so the title
 * background is identical for the same seed — screenshots stay stable.
 *
 * @param {*} seed - seed for the field
 * @param {number} width - field width (px)
 * @param {number} height - field height (px)
 * @param {number} count - how many stars
 * @param {object} [opts] - { layers } depth layers for parallax
 * @returns {Array<{x,y,r,tw,phase,speed,layer,bright}>}
 */
export function generateStarfield(seed, width, height, count, opts = {}) {
  const rng = createRandom(seed);
  const layers = opts.layers || 3;
  const stars = [];
  for (let i = 0; i < count; i++) {
    const layer = rng.int(1, layers);
    // Deeper layers are dimmer, smaller and slower — parallax depth.
    const depth = layer / layers;
    stars.push({
      x: rng.range(0, width),
      y: rng.range(0, height),
      r: 0.6 + depth * 1.7 + (rng.chance(0.06) ? 1.2 : 0),
      tw: rng.range(0.4, 2.2),          // twinkle speed (rad/s)
      phase: rng.range(0, Math.PI * 2), // twinkle phase offset
      speed: 6 + depth * 34,            // downward drift px/s
      layer,
      bright: 0.35 + depth * 0.65,
    });
  }
  return stars;
}

/**
 * Generate deterministic nebula blobs: soft coloured ellipses the
 * renderer draws additively behind the grid. Same seed → same sky.
 */
export function generateNebulae(seed, width, height, count = 5) {
  const rng = createRandom(seed);
  const hues = ['cyan', 'magenta', 'violet', 'blue'];
  const blobs = [];
  for (let i = 0; i < count; i++) {
    blobs.push({
      x: rng.range(0, width),
      y: rng.range(0, height),
      rx: rng.range(160, 420),
      ry: rng.range(90, 260),
      hue: rng.pick(hues),
      alpha: rng.range(0.03, 0.08),
      drift: rng.range(-6, 6),
    });
  }
  return blobs;
}

/**
 * A short, human-readable run id from a seed, e.g. "NV-7F3A-91C2".
 * Shown on the game-over screen so a player can quote their run.
 */
export function runIdFromSeed(seed) {
  const n = normaliseSeed(seed);
  const part = (v) => v.toString(16).toUpperCase().padStart(4, '0');
  return 'NV-' + part((n >>> 16) & 0xffff) + '-' + part(n & 0xffff);
}

/**
 * Clamp a number into [min, max]. Included here (rather than in config)
 * because the rng helpers and the spawner both reach for it constantly.
 */
export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** Linear interpolation: lerp(0, 10, 0.5) === 5. */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Smoothstep easing (0..1 → 0..1) for banner and overlay animation. */
export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

// ---------------------------------------------------------------------------
// Value noise (1D) — smooth deterministic wobble for enemy drift,
// thruster flicker and boss hover. A seeded lattice with smoothstep
// interpolation: noise(0), noise(1), noise(2)... are fixed random
// values; between them the curve is smooth, so motion never jitters.
// ---------------------------------------------------------------------------

/**
 * Create a 1D value-noise sampler from a seed.
 * @param {*} seed
 * @returns {function(number): number} noise(t) in [-1, 1]
 */
export function createNoise1D(seed) {
  const rng = createRandom(seed);
  // A small lattice of random values, cycled — 64 cells is plenty for
  // wobble; the period keeps the function bounded and repeatable.
  const lattice = [];
  for (let i = 0; i < 64; i++) lattice.push(rng.range(-1, 1));
  return function noise(t) {
    const x = ((t % 64) + 64) % 64;
    const i = Math.floor(x);
    const f = x - i;
    const a = lattice[i];
    const b = lattice[(i + 1) % 64];
    const u = f * f * (3 - 2 * f); // smoothstep
    return a + (b - a) * u;
  };
}

/**
 * Spawn-point helper: pick a point on the arena border that is at
 * least `minDist` from (px, py), retrying up to 8 times. Keeps the
 * spawner from dropping an enemy on the player's head.
 */
export function spawnPointAway(rng, px, py, width, height, margin, minDist) {
  let best = null;
  let bestD = -1;
  for (let i = 0; i < 8; i++) {
    const p = rng.onRectBorder(0, 0, width, height, margin);
    const d = Math.hypot(p.x - px, p.y - py);
    if (d > bestD) {
      bestD = d;
      best = p;
    }
    if (d >= minDist) return p;
  }
  return best || { x: width / 2, y: -margin, side: 'top' };
}

// ---------------------------------------------------------------------------
// Deterministic shuffle queue — cycles through a list in seeded order,
// reshuffling only when exhausted. The music sequencer uses it to
// rotate patterns without immediate repeats; the title screen uses it
// to rotate tips.
// ---------------------------------------------------------------------------

/**
 * @param {*} seed
 * @param {Array} items
 * @returns {object} queue with next(), peek(), remaining(), reset()
 */
export function createShuffleQueue(seed, items) {
  const bag = createBag(seed, items);
  let last = undefined;
  return {
    next() {
      const v = bag.draw();
      last = v;
      return v;
    },
    peek() {
      return last;
    },
    remaining() {
      return bag.remaining();
    },
    reset() {
      bag.reset();
      last = undefined;
    },
  };
}

// ---------------------------------------------------------------------------
// Enemy callsigns — deterministic flavour names for the kill feed and
// the debug overlay (e.g. "DRN-042", "WVR-117"). Pure decoration: the
// world may attach one at spawn; nothing in gameplay reads it.
// ---------------------------------------------------------------------------

const CALLSIGN_PREFIX = Object.freeze({
  drone: 'DRN', weaver: 'WVR', tank: 'TNK', sniper: 'SNP',
  mine: 'MNE', sweeper: 'SWP', bossMinion: 'MNN',
});

/** Deterministic callsign for an enemy kind (e.g. 'DRN-042'). */
export function callsign(rng, kind) {
  const prefix = CALLSIGN_PREFIX[kind] || 'ENM';
  return prefix + '-' + String(rng.int(0, 999)).padStart(3, '0');
}
