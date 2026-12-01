// ============================================================================
// NEON VAULT ARCADE — shop.js (Builder B slice)
// The Vault shop: 8 coin upgrades and the 16-relic system.
// Coins are the run currency (earned from kills, coins, wave bonuses).
// Upgrades are bought with coins between waves (state.shopOpen=true pauses
// the world). Relics drop from elites (25%) and bosses (100%) as pickups
// and apply permanent run modifiers from relics.js.
//   buyUpgrade(state, id) -> bool
//   dropRelic(state, x, y, force) -> relic pickup object or null
//   collectRelic(state, relic) -> applied relic or null
//   openShop(state) / closeShop(state)
// No network, no external assets.
// ============================================================================

import { FIELD, SCREEN_SHOP, SCREEN_PLAY } from './config.js';
import { RELIC_POOL, getRelic, rollRelic, rarityColor, checkRelicSets } from './relics.js';

export { RELIC_POOL, getRelic, rarityColor };

// ---------------------------------------------------------------------------
// UPGRADES — 8 tracks. `cost` is the base cost of level 1; each further
// level costs round(cost * 1.6^(level-1)) — see costFor(). `maxLevel` caps
// the track. apply(player, level) runs on every purchase with the new level.
// ---------------------------------------------------------------------------
export const UPGRADES = [
  {
    id: 'rapid-fire',
    name: 'Rapid Fire',
    desc: '+18% fire rate per level. More bolts, same trigger finger.',
    cost: 30,
    maxLevel: 5,
    icon: '»»',
    apply(player, level, state) {
      // Recompute from the base rate so repeated buys stack multiplicatively
      // without drifting: base 6 shots/s * 1.18^level.
      player.fireRate = 6 * Math.pow(1.18, level);
      if (state && state.flags && state.flags.overdrive) player.fireRate *= 1.35;
    },
  },
  {
    id: 'heavy-rounds',
    name: 'Heavy Rounds',
    desc: '+1 damage per level. Fewer hits to crack a tanker.',
    cost: 40,
    maxLevel: 5,
    icon: '◆',
    apply(player, level, state) {
      player.damage = 1 + level;
      if (state && state.flags && state.flags.plasma) player.damage *= 1.25;
    },
  },
  {
    id: 'thrusters',
    name: 'Thrusters',
    desc: '+12% move speed per level. Out-turn a seeker, outrun a dasher.',
    cost: 25,
    maxLevel: 5,
    icon: '≡',
    apply(player, level) {
      player.speed = 380 * Math.pow(1.12, level);
    },
  },
  {
    id: 'shield-plating',
    name: 'Shield Plating',
    desc: '+1 shield charge per level (max 3). A shield eats one hit free.',
    cost: 45,
    maxLevel: 3,
    icon: '⬡',
    apply(player, level) {
      player.shield = level;
      player.maxShield = Math.max(player.maxShield || 0, level);
    },
  },
  {
    id: 'magnet-coil',
    name: 'Magnet Coil',
    desc: '+70 magnet radius per level. Coins drift home from farther away.',
    cost: 20,
    maxLevel: 4,
    icon: '◉',
    apply(player, level, state) {
      player.magnet = 90 + level * 70;
      if (state && state.flags && state.flags.magnetHeart) player.magnet *= 2.5;
    },
  },
  {
    id: 'split-shot',
    name: 'Split Shot',
    desc: '+1 projectile per level (max 3 extra). Fan the grid with bolts.',
    cost: 60,
    maxLevel: 3,
    icon: '⋔',
    apply(player, level, state) {
      player.multishot = 1 + level;
      if (state && state.flags && state.flags.twinCore) player.multishot = Math.min(5, player.multishot + 1);
    },
  },
  {
    id: 'extra-hull',
    name: 'Extra Hull',
    desc: '+1 max hull and +1 life per level. The Vault forgives — twice.',
    cost: 80,
    maxLevel: 2,
    icon: '♥',
    apply(player, level) {
      // Level is cumulative: buying level 2 adds one more life on top.
      player.maxHp = 3 + level;
      player.hp = Math.min(player.maxHp, player.hp + 1);
    },
  },
  {
    id: 'coin-greed',
    name: 'Coin Greed',
    desc: '+25% coins from all sources per level. The Vault pays interest.',
    cost: 35,
    maxLevel: 4,
    icon: '$',
    apply(player, level) {
      player.coinMul = 1 + level * 0.25;
    },
  },
];

export function getUpgrade(id) {
  return UPGRADES.find((u) => u.id === id) || null;
}

export function upgradeIds() {
  return UPGRADES.map((u) => u.id);
}

/** Cost of buying the NEXT level of an upgrade given its current level. */
export function costFor(upgrade, level) {
  return Math.round(upgrade.cost * Math.pow(1.6, level));
}

/** Featured-deal price: 25% off when this upgrade is the visit's feature. */
export function featuredCost(state, upgrade, level) {
  const base = costFor(upgrade, level);
  if (state && state.shopFeatured === upgrade.id) return Math.max(1, Math.round(base * 0.75));
  return base;
}

/** Current level of an upgrade in this run (0 = not bought). */
export function upgradeLevel(state, id) {
  return (state.upgrades && state.upgrades[id]) || 0;
}

/** Can this upgrade be bought right now? (level cap + afford check) */
export function canBuy(state, id) {
  const u = getUpgrade(id);
  if (!u) return { ok: false, reason: 'unknown-upgrade' };
  const level = upgradeLevel(state, id);
  if (level >= u.maxLevel) return { ok: false, reason: 'maxed' };
  const cost = featuredCost(state, u, level);
  if (state.coins < cost) return { ok: false, reason: 'not-enough-coins', cost };
  return { ok: true, cost };
}

// ---------------------------------------------------------------------------
// buyUpgrade(state, id) -> bool. Deducts coins, bumps the level, applies.
// Returns false with state.shopError set when the purchase cannot happen.
// ---------------------------------------------------------------------------
export function buyUpgrade(state, id) {
  const check = canBuy(state, id);
  if (!check.ok) {
    state.shopError = check.reason;
    return false;
  }
  const u = getUpgrade(id);
  const level = upgradeLevel(state, id) + 1;
  state.coins -= check.cost;
  state.coinsSpent = (state.coinsSpent || 0) + check.cost;
  state.upgrades = state.upgrades || {};
  state.upgrades[id] = level;
  // Apply with the new level; pass state so relic synergies re-apply.
  if (u.apply) u.apply(state.player, level, state);
  state.shopError = null;
  state.shopMessage = `${u.name} → Lv${level}`;
  if (state.texts) {
    state.texts.push({
      x: state.player.x, y: state.player.y - 34, vy: -40,
      text: `${u.name} Lv${level}!`, color: '#7dff9e', t: 0, life: 1.2,
    });
  }
  return true;
}

/** Refund the last purchase of an upgrade (used by the shop's undo button). */
export function refundUpgrade(state, id) {
  const level = upgradeLevel(state, id);
  if (level <= 0) return false;
  const u = getUpgrade(id);
  const refund = Math.round(costFor(u, level - 1) * 0.8);
  state.coins += refund;
  state.upgrades[id] = level - 1;
  if (state.upgrades[id] === 0) delete state.upgrades[id];
  // Re-apply from base: reset the stat then re-run the apply at new level.
  reapplyUpgrades(state);
  return true;
}

/**
 * reapplyUpgrades(state) — rebuild player stats from base values, then
 * re-run every owned upgrade and every owned relic in a fixed order.
 * Used after refunds and after loading a run. Base values match world.js
 * reset(): fireRate 6, damage 1, speed 380, shield 0, magnet 90,
 * multishot 1, maxHp 3.
 */
export function reapplyUpgrades(state) {
  const p = state.player;
  p.fireRate = 6;
  p.damage = 1;
  p.speed = 380;
  p.shield = 0;
  p.maxShield = 0;
  p.magnet = 90;
  p.multishot = 1;
  p.maxHp = 3;
  p.hp = Math.min(p.hp, p.maxHp);
  p.coinMul = 1;
  // upgrades first, in catalog order
  for (const u of UPGRADES) {
    const level = upgradeLevel(state, u.id);
    if (level > 0 && u.apply) u.apply(p, level, state);
  }
  // then relics (they stack on top of upgrades)
  for (const rid of state.relicsOwned || []) {
    const r = getRelic(rid);
    if (r && r.apply) r.apply(state);
  }
}

// ---------------------------------------------------------------------------
// RELICS — drops, pickups, collection.
//   dropRelic(state, x, y, force): rolls a relic the run does not own yet
//     and drops it as a pickup entity in state.relicDrops. force=true
//     skips the roll-weighting edge cases (bosses always drop).
//     Returns the pickup object, or null when the pool is exhausted.
//   collectRelic(state, relic): applies the relic, records ownership,
//     fires the pickup text. Returns the relic or null.
// World.js decides WHEN to call dropRelic: elite kills 25%, boss kills 100%.
// ---------------------------------------------------------------------------
export function dropRelic(state, x, y, force) {
  const relic = rollRelic(state._rng || Math.random, state.relicsOwned || []);
  if (!relic) return null;
  state.relicDrops = state.relicDrops || [];
  const pickup = {
    x: Math.max(24, Math.min(FIELD.width - 24, x)),
    y: Math.max(24, Math.min(FIELD.height - 24, y)),
    r: 18,
    relicId: relic.id,
    name: relic.name,
    rarity: relic.rarity,
    color: rarityColor(relic.rarity),
    t: 0,
    life: 14, // pickup expires after 14s if ignored
    forced: !!force,
    vx: 0,
    vy: 18,
  };
  state.relicDrops.push(pickup);
  return pickup;
}

export function collectRelic(state, relicOrPickup) {
  const id = typeof relicOrPickup === 'string'
    ? relicOrPickup
    : (relicOrPickup.relicId || relicOrPickup.id);
  const relic = getRelic(id);
  if (!relic) return null;
  state.relicsOwned = state.relicsOwned || [];
  if (state.relicsOwned.includes(relic.id)) return null; // no duplicates
  state.relicsOwned.push(relic.id);
  if (relic.apply) relic.apply(state);
  // A new relic may complete a set — apply any set bonus immediately.
  checkRelicSets(state);
  if (state.texts) {
    state.texts.push({
      x: state.player.x, y: state.player.y - 44, vy: -42,
      text: `RELIC: ${relic.name}`, color: rarityColor(relic.rarity), t: 0, life: 1.8,
    });
    state.texts.push({
      x: state.player.x, y: state.player.y - 22, vy: -42,
      text: relic.desc, color: '#ffffff', t: 0, life: 1.8,
    });
  }
  // small celebration burst
  if (state.particles) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      state.particles.push({
        x: state.player.x, y: state.player.y,
        vx: Math.cos(a) * 160, vy: Math.sin(a) * 160,
        r: 3, color: rarityColor(relic.rarity), t: 0, life: 0.7,
      });
    }
  }
  return relic;
}

/** Update relic pickups: drift, bob, expire. Called from world.js. */
export function updateRelicDrops(state, dt) {
  const drops = state.relicDrops || [];
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.t += dt;
    d.life -= dt;
    d.y += d.vy * dt;
    d.vy = Math.max(0, d.vy - 30 * dt);
    if (d.life <= 0) drops.splice(i, 1);
  }
}

// ---------------------------------------------------------------------------
// Shop open/close. Opening pauses the world (world.js step() returns early
// while shopOpen) and switches the screen so Builder A's renderer draws the
// shop panel. Closing returns to play.
// ---------------------------------------------------------------------------
export function openShop(state) {
  state.shopOpen = true;
  // Sticky flag for the world's resume detector (see stepWorld): the shop
  // can open and close between two steps (screenshot staging closes it in
  // the same tick), which the old per-step sampling missed — the run then
  // sat in a cleared wave forever. Coordinator note (integration).
  state._shopOpened = true;
  state.prevScreen = state.screen;
  state.screen = SCREEN_SHOP;
  state.shopError = null;
  state.shopMessage = null;
  // Featured deal: each visit spotlights one upgrade at 25% off, rotating
  // through the catalog so every track gets its day in the sun.
  state.shopVisitCount = (state.shopVisitCount || 0) + 1;
  state.shopFeatured = UPGRADES[(state.shopVisitCount - 1) % UPGRADES.length].id;
  return true;
}

export function closeShop(state) {
  state.shopOpen = false;
  state.screen = SCREEN_PLAY;
  state.shopError = null;
  state.shopMessage = null;
  return true;
}

/** Is the shop open right now? */
export function isShopOpen(state) {
  return !!state.shopOpen;
}

/** Snapshot of the shop for the renderer: upgrades with levels/costs + coins. */
export function shopSnapshot(state) {
  return {
    coins: state.coins,
    upgrades: UPGRADES.map((u) => {
      const level = upgradeLevel(state, u.id);
      const featured = state.shopFeatured === u.id;
      return {
        id: u.id,
        name: u.name,
        desc: u.desc,
        icon: u.icon,
        level,
        maxLevel: u.maxLevel,
        cost: level >= u.maxLevel ? null : featuredCost(state, u, level),
        baseCost: level >= u.maxLevel ? null : costFor(u, level),
        featured,
        maxed: level >= u.maxLevel,
        affordable: level < u.maxLevel && state.coins >= featuredCost(state, u, level),
      };
    }),
    relicsOwned: (state.relicsOwned || []).map((id) => {
      const r = getRelic(id);
      return r ? { id: r.id, name: r.name, rarity: r.rarity, desc: r.desc } : null;
    }).filter(Boolean),
    error: state.shopError || null,
    message: state.shopMessage || null,
  };
}

// ============================================================================
// SHOP EXTRAS — bundles, keeper dialogue, upgrade lore, price tables.
// Bundles are themed loadouts the shop can offer as one-click purchases.
// ============================================================================

/**
 * BUNDLES — themed loadouts. A bundle buys one level of each listed
 * upgrade for a single price (10% off the sum of the individual costs).
 * `requires` gates the bundle until the pilot owns at least one of the
 * listed upgrades (so the shop never sells a bundle twice by accident).
 */
export const BUNDLES = [
  {
    id: 'bundle-storm',
    name: 'Storm Loadout',
    desc: 'Rapid Fire + Split Shot: fill the grid with bolts.',
    upgrades: ['rapid-fire', 'split-shot'],
    discount: 0.10,
    icon: '»»⋔',
  },
  {
    id: 'bundle-bastion',
    name: 'Bastion Loadout',
    desc: 'Shield Plating + Extra Hull: stop dying, start learning.',
    upgrades: ['shield-plating', 'extra-hull'],
    discount: 0.10,
    icon: '⬡♥',
  },
  {
    id: 'bundle-miser',
    name: "Miser's Loadout",
    desc: 'Magnet Coil + Coin Greed: every coin comes home, and brings friends.',
    upgrades: ['magnet-coil', 'coin-greed'],
    discount: 0.10,
    icon: '◉$',
  },
  {
    id: 'bundle-ace',
    name: 'Ace Loadout',
    desc: 'Heavy Rounds + Thrusters: hit harder, move faster, miss nothing.',
    upgrades: ['heavy-rounds', 'thrusters'],
    discount: 0.15,
    icon: '◆≡',
  },
];

/** Price of a bundle at the pilot's current upgrade levels. */
export function bundleCost(state, bundle) {
  let sum = 0;
  for (const id of bundle.upgrades) {
    const u = getUpgrade(id);
    if (!u) continue;
    const level = upgradeLevel(state, id);
    if (level >= u.maxLevel) return null; // a maxed track blocks the bundle
    sum += costFor(u, level);
  }
  return Math.round(sum * (1 - bundle.discount));
}

export function canBuyBundle(state, bundle) {
  const cost = bundleCost(state, bundle);
  if (cost === null) return { ok: false, reason: 'maxed' };
  if (state.coins < cost) return { ok: false, reason: 'not-enough-coins', cost };
  return { ok: true, cost };
}

export function buyBundle(state, bundleId) {
  const bundle = BUNDLES.find((b) => b.id === bundleId);
  if (!bundle) {
    state.shopError = 'unknown-bundle';
    return false;
  }
  const check = canBuyBundle(state, bundle);
  if (!check.ok) {
    state.shopError = check.reason;
    return false;
  }
  state.coins -= check.cost;
  state.coinsSpent = (state.coinsSpent || 0) + check.cost;
  for (const id of bundle.upgrades) {
    const u = getUpgrade(id);
    const level = upgradeLevel(state, id) + 1;
    state.upgrades = state.upgrades || {};
    state.upgrades[id] = level;
    if (u.apply) u.apply(state.player, level, state);
  }
  state.shopError = null;
  state.shopMessage = `${bundle.name} acquired!`;
  if (state.texts) {
    state.texts.push({
      x: state.player.x, y: state.player.y - 34, vy: -40,
      text: `${bundle.name}!`, color: '#ffd23e', t: 0, life: 1.4,
    });
  }
  return true;
}

/** Upgrade lore: the story behind each track, for the shop detail panel. */
export const UPGRADE_LORE = {
  'rapid-fire': 'The guns were rated for 400 rounds a minute. The Vault’s quartermaster filed the governor off in 2147 and nobody has filed it back on since.',
  'heavy-rounds': 'Each round is a depleted uranium love letter, hand-packed by a machine that has never once apologized.',
  'thrusters': 'Military surplus ion thrusters, slightly haunted, fully functional. They hum in B-flat when you strafe.',
  'shield-plating': 'Ablative hex-plate grown in the Vault’s own vats. It remembers being a door, and it still takes a hit like one.',
  'magnet-coil': 'A lodestone heart that never learned to let go. Coins across the grid feel its pull and come home.',
  'split-shot': 'One barrel, two bolts, zero apologies. The splitter array was banned in three sectors for being “unfair to the concept of dodging.”',
  'extra-hull': 'A second hull, welded on over the first by a crew that believes in redundancy the way other people believe in luck.',
  'coin-greed': 'A slot-machine circuit that got loose and now pays out on everything — kills, coins, waves, even near misses it finds stylish.',
};

export function upgradeLore(id) {
  return UPGRADE_LORE[id] || '';
}

/** Full level-by-level price table for one upgrade (for the shop UI). */
export function upgradePriceTable(id) {
  const u = getUpgrade(id);
  if (!u) return [];
  const rows = [];
  for (let level = 0; level < u.maxLevel; level++) {
    rows.push({ from: level, to: level + 1, cost: costFor(u, level) });
  }
  return rows;
}

/** Price table for every upgrade at once (shop reference). */
export function allPriceTables() {
  return UPGRADES.map((u) => ({ id: u.id, name: u.name, prices: upgradePriceTable(u.id) }));
}

/**
 * SHOP_KEEPER_LINES — the Vault keeper's rotating dialogue. The renderer
 * picks one per shop visit (by visit count) so the shop feels alive.
 */
export const SHOP_KEEPER_LINES = {
  greeting: [
    'Back so soon, pilot? The Vault missed you. It says so in bullets.',
    'Coins in, upgrades out. That is the whole religion here.',
    'Spend it all. The Vault prints more. Probably.',
    'You look like someone who needs more fire rate. Everyone does.',
    'The shop is open. The grid is waiting. No rush — except the bullets.',
  ],
  broke: [
    'Short on coins, pilot. Go shoot something valuable.',
    'The Vault accepts exact change only. And coins. Mostly coins.',
    'Come back richer. The guns will wait — they are very patient.',
  ],
  maxed: [
    'That track is maxed out, pilot. The Vault has nothing left to teach it.',
    'Fully upgraded. Even the Vault is impressed, and it is hard to impress.',
  ],
  bought: [
    'A fine purchase. The grid will notice.',
    'Sold! May your bolts fly true and your hull stay whole.',
    'Good choice. The next wave will regret meeting you.',
  ],
  relic: [
    'A relic! The Vault does not give those away. Except just now. To you.',
    'Take it. Relics choose their pilots, and this one chose you.',
  ],
};

export function keeperLine(kind, visitCount) {
  const lines = SHOP_KEEPER_LINES[kind] || SHOP_KEEPER_LINES.greeting;
  return lines[(visitCount || 0) % lines.length];
}

/** What the shop stocks on a boss-rush intermission (flavor + guidance). */
export const INTERMISSION_STOCK = {
  note: 'The intermission shop stocks everything — same prices, same tracks. The only difference is the urgency.',
  recommendedAfterCoil: ['rapid-fire', 'heavy-rounds', 'shield-plating'],
  recommendedAfterQueen: ['extra-hull', 'magnet-coil', 'split-shot'],
};

// ---------------------------------------------------------------------------
// UPGRADE COMBOS + SPENDING GUIDE — the shop's advice column. Combos are
// recommended pairs with the reason they work; the spending guide answers
// "I have N coins, what do I buy?" for the pilot who does not want to think.
// ---------------------------------------------------------------------------

/**
 * UPGRADE_COMBOS — recommended pairs. `why` is the one-line pitch the
 * shop shows under the pair; `modes` notes where the pair shines.
 */
export const UPGRADE_COMBOS = [
  {
    pair: ['rapid-fire', 'split-shot'],
    name: 'Bullet Hose',
    why: 'More barrels times more fire rate is multiplicative, not additive — the grid stops being empty.',
    modes: ['survival', 'boss'],
  },
  {
    pair: ['heavy-rounds', 'rapid-fire'],
    name: 'Heavy Hose',
    why: 'Damage per bullet times bullets per second is the whole damage formula. Max both and tankers melt.',
    modes: ['survival', 'boss'],
  },
  {
    pair: ['thrusters', 'magnet-coil'],
    name: 'Courier',
    why: 'Fast feet plus a wide magnet means you collect coins while dodging — the economy funds itself.',
    modes: ['chase', 'survival'],
  },
  {
    pair: ['shield-plating', 'extra-hull'],
    name: 'Bastion',
    why: 'Shields eat the first hit of every wave; hull eats the rest. Together they buy you three mistakes a wave.',
    modes: ['boss', 'survival'],
  },
  {
    pair: ['magnet-coil', 'coin-greed'],
    name: 'Treasury',
    why: 'Every coin is worth more and comes from farther away. By wave 8 you are buying an upgrade a wave.',
    modes: ['survival', 'chase'],
  },
  {
    pair: ['split-shot', 'heavy-rounds'],
    name: 'Fan of Pain',
    why: 'A wide fan of heavy bolts clears lanes instead of enemies — one volley, one empty column.',
    modes: ['survival'],
  },
  {
    pair: ['rapid-fire', 'thrusters'],
    name: 'Interceptor',
    why: 'Shoot fast, move faster. Seekers cannot lock what they cannot catch.',
    modes: ['chase', 'survival'],
  },
  {
    pair: ['extra-hull', 'coin-greed'],
    name: 'Long Game',
    why: 'Survive longer, earn more, buy more, survive longer. The loop only breaks when you do.',
    modes: ['boss', 'survival'],
  },
];

export function combosForUpgrade(id) {
  return UPGRADE_COMBOS.filter((c) => c.pair.includes(id));
}

export function combosForMode(mode) {
  return UPGRADE_COMBOS.filter((c) => c.modes.includes(mode));
}

/**
 * SPENDING_GUIDE — coin thresholds and the recommended buy at each one.
 * The shop shows the first row the pilot can afford.
 */
export const SPENDING_GUIDE = [
  { coins: 20, buy: 'magnet-coil', why: 'Cheapest upgrade in the shop. Coins start coming home immediately.' },
  { coins: 25, buy: 'thrusters', why: 'Speed is survival. A faster pilot dodges what a slower pilot tanks.' },
  { coins: 30, buy: 'rapid-fire', why: 'The single best first purchase: every other upgrade scales with fire rate.' },
  { coins: 35, buy: 'coin-greed', why: 'Buy the economy early and it pays for everything after it.' },
  { coins: 40, buy: 'heavy-rounds', why: 'Tankers arrive at wave 10. Be ready for them at wave 6.' },
  { coins: 45, buy: 'shield-plating', why: 'One free hit per wave is worth more than it looks — it is a mistake you get to keep.' },
  { coins: 60, buy: 'split-shot', why: 'A second barrel doubles your lane coverage. The grid gets smaller.' },
  { coins: 80, buy: 'extra-hull', why: 'A whole extra life. Nothing else in the shop is this honest.' },
];

export function spendingAdvice(coins) {
  let best = null;
  for (const row of SPENDING_GUIDE) {
    if (coins >= row.coins) best = row;
  }
  return best;
}

/** Recommended first three purchases for a new pilot, in order. */
export const NEW_PILOT_PATH = [
  { step: 1, buy: 'rapid-fire', why: 'Fire rate scales everything.' },
  { step: 2, buy: 'magnet-coil', why: 'Coins fund the rest of the run.' },
  { step: 3, buy: 'shield-plating', why: 'One free mistake per wave.' },
];

// ---------------------------------------------------------------------------
// EFFECT SUMMARIES — plain-language "what this level does" strings for the
// shop UI, generated from the catalog so they never go stale.
// ---------------------------------------------------------------------------

/** Human-readable effect of an upgrade at a given level (1-based). */
export function upgradeEffectSummary(id, level) {
  switch (id) {
    case 'rapid-fire': return `Fire rate ${(6 * Math.pow(1.18, level)).toFixed(1)} shots/s.`;
    case 'heavy-rounds': return `Bullet damage ${1 + level}.`;
    case 'thrusters': return `Move speed ${Math.round(380 * Math.pow(1.12, level))} px/s.`;
    case 'shield-plating': return `${level} shield charge${level > 1 ? 's' : ''} (absorbs one hit each).`;
    case 'magnet-coil': return `Magnet radius ${90 + level * 70}px.`;
    case 'split-shot': return `${1 + level} projectiles per shot.`;
    case 'extra-hull': return `Max hull ${3 + level}, +1 life.`;
    case 'coin-greed': return `Coins worth x${(1 + level * 0.25).toFixed(2)}.`;
    default: return '';
  }
}

/** Full upgrade card: everything the shop UI needs for one track. */
export function upgradeCard(state, id) {
  const u = getUpgrade(id);
  if (!u) return null;
  const level = upgradeLevel(state, id);
  return {
    id: u.id,
    name: u.name,
    desc: u.desc,
    lore: upgradeLore(id),
    icon: u.icon,
    level,
    maxLevel: u.maxLevel,
    maxed: level >= u.maxLevel,
    cost: level >= u.maxLevel ? null : featuredCost(state, u, level),
    baseCost: level >= u.maxLevel ? null : costFor(u, level),
    featured: state.shopFeatured === u.id,
    currentEffect: level > 0 ? upgradeEffectSummary(id, level) : 'Not purchased yet.',
    nextEffect: level < u.maxLevel ? upgradeEffectSummary(id, level + 1) : 'Maxed out.',
    combos: combosForUpgrade(id).map((c) => ({ name: c.name, with: c.pair.filter((p) => p !== id), why: c.why })),
  };
}

/** All upgrade cards at once (the shop's full stock list). */
export function allUpgradeCards(state) {
  return UPGRADES.map((u) => upgradeCard(state, u.id));
}

// ---------------------------------------------------------------------------
// SHOP TUTORIAL — first-visit guided tour lines. The shop shows one line
// per visit until the tour is done, then falls back to keeper lines.
// ---------------------------------------------------------------------------

export const SHOP_TOUR = [
  {
    step: 1,
    title: 'Welcome to the Vault Shop',
    text: 'Coins buy upgrades. Upgrades buy survival. This is the whole economy — spend boldly, the next wave pays you back.',
  },
  {
    step: 2,
    title: 'The Featured Deal',
    text: 'Every visit spotlights one upgrade at 25% off (gold border). Buy the feature when it is something you want — it rotates.',
  },
  {
    step: 3,
    title: 'Bundles',
    text: 'Themed loadouts cost 10-15% less than buying the tracks one by one. Storm, Bastion, Miser’s, Ace — pick a playstyle.',
  },
  {
    step: 4,
    title: 'Relics',
    text: 'Relics do not come from the shop — they drop from elites (25%) and bosses (always). Pick them up off the field before they expire.',
  },
  {
    step: 5,
    title: 'Refunds',
    text: 'Bought the wrong track? Refund it for 80% of what you paid. The Vault is generous like that. Once.',
  },
];

/** Next tour line for this visit, or null when the tour is done. */
export function shopTourLine(visitCount) {
  if (!visitCount || visitCount > SHOP_TOUR.length) return null;
  return SHOP_TOUR[visitCount - 1];
}

export function shopTourDone(visitCount) {
  return (visitCount || 0) >= SHOP_TOUR.length;
}

// ---------------------------------------------------------------------------
// UPGRADE TIERS — the tier list, with reasoning. For the shop's "meta" tab.
// ---------------------------------------------------------------------------

/**
 * UPGRADE_TIERS — S/A/B/C ranking of the 8 tracks by general value.
 * `why` is the reasoning; tiers assume a fresh run with no relics.
 */
export const UPGRADE_TIERS = [
  { tier: 'S', id: 'rapid-fire', why: 'Scales every other damage source multiplicatively. The best first buy in the game.' },
  { tier: 'S', id: 'heavy-rounds', why: 'Damage per bullet is the whole game against tankers and bosses.' },
  { tier: 'A', id: 'split-shot', why: 'Doubles lane coverage; turns the grid from a corridor into a kill zone.' },
  { tier: 'A', id: 'magnet-coil', why: 'Coins fund everything else. Cheap, and it pays for itself by wave 4.' },
  { tier: 'A', id: 'shield-plating', why: 'One free mistake per wave is worth more than it looks — especially in Boss Rush.' },
  { tier: 'B', id: 'thrusters', why: 'Speed is survival, but only up to a point — past level 3 you are paying for comfort.' },
  { tier: 'B', id: 'coin-greed', why: 'Great early, when coins are scarce. Falls off once the waves pay well on their own.' },
  { tier: 'B', id: 'extra-hull', why: 'A whole extra life is never bad — but it is the most expensive track in the shop.' },
];

export function upgradeTier(id) {
  const row = UPGRADE_TIERS.find((t) => t.id === id);
  return row ? row.tier : null;
}

export function upgradesByTier(tier) {
  return UPGRADE_TIERS.filter((t) => t.tier === tier).map((t) => t.id);
}

// ---------------------------------------------------------------------------
// UPGRADE PATHS — recommended purchase orders per mode. Each path is a
// sequence of upgrade ids; the shop can highlight "next in your path".
// ---------------------------------------------------------------------------

/**
 * UPGRADE_PATHS — one path per mode, plus the generalist path. `steps`
 * are upgrade ids in recommended buy order (repeat buys = next level).
 */
export const UPGRADE_PATHS = {
  survival: {
    id: 'survival',
    name: 'Survival Path',
    desc: 'Volume first, then damage, then staying alive.',
    steps: [
      'rapid-fire', 'magnet-coil', 'heavy-rounds', 'rapid-fire',
      'shield-plating', 'split-shot', 'coin-greed', 'heavy-rounds',
      'thrusters', 'rapid-fire', 'extra-hull', 'split-shot',
    ],
  },
  chase: {
    id: 'chase',
    name: 'Chase Path',
    desc: 'Speed and magnet first — the orbs will not wait.',
    steps: [
      'thrusters', 'magnet-coil', 'rapid-fire', 'coin-greed',
      'thrusters', 'magnet-coil', 'heavy-rounds', 'split-shot',
    ],
  },
  boss: {
    id: 'boss',
    name: 'Boss Path',
    desc: 'Damage and durability — bosses are DPS checks with bullets.',
    steps: [
      'heavy-rounds', 'rapid-fire', 'shield-plating', 'heavy-rounds',
      'rapid-fire', 'extra-hull', 'thrusters', 'split-shot',
    ],
  },
  generalist: {
    id: 'generalist',
    name: 'Generalist Path',
    desc: 'A little of everything, in the order it pays off.',
    steps: [
      'rapid-fire', 'thrusters', 'magnet-coil', 'heavy-rounds',
      'shield-plating', 'coin-greed', 'split-shot', 'extra-hull',
    ],
  },
};

export function upgradePath(mode) {
  return UPGRADE_PATHS[mode] || UPGRADE_PATHS.generalist;
}

/** Next recommended purchase for a pilot on a path, given current levels. */
export function nextInPath(state, mode) {
  const path = upgradePath(mode);
  for (const id of path.steps) {
    const u = getUpgrade(id);
    if (!u) continue;
    const level = upgradeLevel(state, id);
    if (level < u.maxLevel) return { id, name: u.name, cost: featuredCost(state, u, level) };
  }
  return null; // path complete: buy whatever is left
}

// ---------------------------------------------------------------------------
// ECONOMY REPORT — coins earned vs spent, for the results screen.
// `coinsSpent` is tracked by buyUpgrade/buyBundle; earned is derived
// from the stats ledger (coins held + coins spent).
// ---------------------------------------------------------------------------

/** Economy report: earned, spent, held, and the shop visit count. */
export function economyReport(state) {
  const spent = state.coinsSpent || 0;
  const held = state.coins || 0;
  return {
    earned: held + spent,
    spent,
    held,
    visits: state.shopVisitCount || 0,
    featured: state.shopFeatured || null,
    upgradesOwned: Object.keys(state.upgrades || {}).length,
    upgradeLevels: Object.values(state.upgrades || {}).reduce((a, b) => a + b, 0),
  };
}

// ---------------------------------------------------------------------------
// UPGRADE x RELIC SYNERGY MATRIX — which relics make each upgrade better.
// The shop's "goes well with" panel reads this.
// ---------------------------------------------------------------------------

/** Best relic partners per upgrade (relic id + why). */
export const UPGRADE_RELIC_SYNERGY = {
  'rapid-fire': [
    { relic: 'overdrive', why: 'Fire rate on fire rate: the guns never cool down.' },
    { relic: 'vampiric-hull', why: 'More kills per second means more repair rolls.' },
  ],
  'heavy-rounds': [
    { relic: 'plasma-coils', why: 'Damage on damage. Tankers stop being walls.' },
    { relic: 'twin-core', why: 'Every extra barrel carries the heavy rounds.' },
  ],
  'thrusters': [
    { relic: 'time-dilation', why: 'Slow bullets plus fast feet is the closest thing to fair.' },
    { relic: 'cryo-vent', why: 'Slowed enemies plus fast feet: you choose every engagement.' },
  ],
  'shield-plating': [
    { relic: 'aegis-shard', why: 'Shields that restore themselves every wave.' },
    { relic: 'phoenix-feather', why: 'Layers of "not today": shield, hull, feather.' },
  ],
  'magnet-coil': [
    { relic: 'magnet-heart', why: 'The magnet gets a magnet. Coins arrive from off-screen.' },
    { relic: 'coin-fountain', why: 'More coins collected, each worth double.' },
  ],
  'split-shot': [
    { relic: 'ricochet-lens', why: 'A fan of piercing bolts clears whole columns.' },
    { relic: 'twin-core', why: 'Barrels on barrels: the grid fills with your fire.' },
  ],
  'extra-hull': [
    { relic: 'nova-bomb', why: 'A bigger hull means a lower trigger — the bomb waits longer.' },
    { relic: 'vampiric-hull', why: 'More hull to repair, more kills to repair it with.' },
  ],
  'coin-greed': [
    { relic: 'jackpot-circuit', why: 'Coins and score both pay out more. The treasury grows itself.' },
    { relic: 'void-siphon', why: 'Every kill pays in coins twice over.' },
  ],
};

export function relicSynergyForUpgrade(id) {
  return UPGRADE_RELIC_SYNERGY[id] || [];
}
