// ============================================================================
// NEON VAULT ARCADE — relics.js (Builder B slice)
// Relic lore / flavor catalog + effect hooks consumed by shop.js.
// A relic is a permanent run modifier. Rarity drives drop weight:
//   common 100 | uncommon 55 | rare 26 | epic 12 | legendary 5
// apply(state) mutates state.player / state.flags. Optional hooks:
//   onKill(state, enemy) | onPlayerHit(state) | onWaveClear(state)
// are dispatched by world.js when the owning relic is held.
// No network, no external assets. All data lives in this file.
// ============================================================================

export const RARITY = {
  common:    { label: 'COMMON',    color: '#9be7ff', weight: 100, glow: 'rgba(155,231,255,0.55)' },
  uncommon:  { label: 'UNCOMMON',  color: '#7dff9e', weight: 55,  glow: 'rgba(125,255,158,0.55)' },
  rare:      { label: 'RARE',      color: '#7aa8ff', weight: 26,  glow: 'rgba(122,168,255,0.60)' },
  epic:      { label: 'EPIC',      color: '#c07bff', weight: 12,  glow: 'rgba(192,123,255,0.65)' },
  legendary: { label: 'LEGENDARY', color: '#ffd23e', weight: 5,   glow: 'rgba(255,210,62,0.70)' },
};

export function rarityColor(rarity) {
  return (RARITY[rarity] || RARITY.common).color;
}

export function rarityGlow(rarity) {
  return (RARITY[rarity] || RARITY.common).glow;
}

export function rarityWeight(rarity) {
  return (RARITY[rarity] || RARITY.common).weight;
}

// ---------------------------------------------------------------------------
// RELIC_POOL — the 20 relics of the Vault. Order is stable; ids are the key.
// ---------------------------------------------------------------------------
export const RELIC_POOL = [
  {
    id: 'twin-core',
    name: 'Twin Core',
    rarity: 'uncommon',
    desc: '+1 projectile on every shot. Two hearts beat as one inside the hull.',
    flavor: 'Salvaged from a courier drone that refused to fly alone. Its second core still hums in harmony with the first, splitting every bolt you fire into a matched pair.',
    lore: 'Vault Log 011 — "The drone came back with two cores and one pilot. We stopped asking which was which."',
    apply(state) {
      const p = state.player;
      p.multishot = Math.min(5, (p.multishot || 1) + 1);
      state.flags = state.flags || {};
      state.flags.twinCore = true;
    },
  },
  {
    id: 'nova-bomb',
    name: 'Nova Bomb',
    rarity: 'legendary',
    desc: 'When hull drops to 25% or below, unleash a screen-clearing nova. Rearms each wave.',
    flavor: 'A captured star, bottled at the moment of collapse. It waits patiently for your worst moment — and then it answers.',
    lore: 'Vault Log 002 — "Do not shake the bottle. Do not drop the bottle. Do not, under any circumstances, thank the bottle."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.novaBomb = true;
      state.flags.novaArmed = true;
    },
  },
  {
    id: 'time-dilation',
    name: 'Time Dilation',
    rarity: 'rare',
    desc: 'Enemy bullets fly 35% slower. The Vault bends; you do not.',
    flavor: 'A lens ground from frozen lightning. Through it, the whole arcade runs a third of a second behind you.',
    lore: 'Vault Log 017 — "The shooter swears the bullets slowed down. The bullets decline to comment."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.slowBullets = 0.65;
    },
  },
  {
    id: 'coin-fountain',
    name: 'Coin Fountain',
    rarity: 'uncommon',
    desc: 'Every coin you collect is worth double. The Vault pays interest.',
    flavor: 'A mint that never stopped printing. Each coin that passes through it comes out with a twin clinging to its edge.',
    lore: 'Vault Log 023 — "We audited the fountain. The fountain audited us back. We both passed."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.coinMul = (state.flags.coinMul || 1) * 2;
    },
  },
  {
    id: 'vampiric-hull',
    name: 'Vampiric Hull',
    rarity: 'rare',
    desc: '12% chance to repair 1 hull on every kill. The wreck feeds the living.',
    flavor: 'Plating grown, not built — a living alloy that drinks the sparks of whatever you destroy and knits them into your hull.',
    lore: 'Vault Log 008 — "It only eats wrecks. We checked. Twice. It only eats wrecks."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.vampiric = true;
    },
    onKill(state) {
      const rng = state._rng;
      const roll = rng ? rng() : Math.random();
      if (roll < 0.12 && state.player.hp < state.player.maxHp) {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 1);
        addText(state, state.player.x, state.player.y - 30, '+1 HULL', '#7dff9e');
      }
    },
  },
  {
    id: 'overdrive',
    name: 'Overdrive Core',
    rarity: 'rare',
    desc: 'Fire rate +35%. The guns run hot and love it.',
    flavor: 'A governor chip with the governor filed off. Your cannons spin up past the red line and hold there, singing.',
    lore: 'Vault Log 031 — "Rated for 400 rounds a minute. We stopped counting at 900. It has not stopped yet."',
    apply(state) {
      const p = state.player;
      p.fireRate = (p.fireRate || 6) * 1.35;
      state.flags = state.flags || {};
      state.flags.overdrive = true;
    },
  },
  {
    id: 'aegis-shard',
    name: 'Aegis Shard',
    rarity: 'uncommon',
    desc: '+1 max shield and restore a shield charge at the start of every wave.',
    flavor: 'A splinter of the first Vault door. It remembers being unbreakable, and insists you remember too.',
    lore: 'Vault Log 005 — "The door is gone. The shard remains. The shard is, technically, still on duty."',
    apply(state) {
      const p = state.player;
      p.shield = (p.shield || 0) + 1;
      p.maxShield = Math.max(p.maxShield || 0, p.shield);
      state.flags = state.flags || {};
      state.flags.aegis = true;
    },
    onWaveClear(state) {
      const p = state.player;
      if (state.flags.aegis && p.shield < (p.maxShield || 1)) {
        p.shield += 1;
        addText(state, p.x, p.y - 30, '+1 SHIELD', '#7aa8ff');
      }
    },
  },
  {
    id: 'magnet-heart',
    name: 'Magnet Heart',
    rarity: 'common',
    desc: 'Coin magnet radius x2.5. Loose change comes home.',
    flavor: 'A lodestone heart that never learned to let go. Coins across the whole grid feel its pull and drift your way.',
    lore: 'Vault Log 014 — "It collects coins. It collects screws. It collected my wedding ring. We keep it anyway."',
    apply(state) {
      const p = state.player;
      p.magnet = (p.magnet || 90) * 2.5;
      state.flags = state.flags || {};
      state.flags.magnetHeart = true;
    },
  },
  {
    id: 'phoenix-feather',
    name: 'Phoenix Feather',
    rarity: 'legendary',
    desc: 'Once per run, survive a fatal blow: return with 1 life and half hull.',
    flavor: 'A single feather, still warm, from a bird that never learned how to stay dead. It burns once — and only once — for you.',
    lore: 'Vault Log 001 — "The feather has been used four times. It has never been used up. We do not understand. We do not ask."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.phoenix = true;
      state.flags.phoenixUsed = false;
    },
  },
  {
    id: 'ricochet-lens',
    name: 'Ricochet Lens',
    rarity: 'rare',
    desc: 'Your shots pierce +1 enemy. One bolt, two wrecks.',
    flavor: 'A lens that disagrees with the concept of stopping. Bolts pass through the first hull, the second hull, and — on a good day — the wall behind them.',
    lore: 'Vault Log 019 — "The lens does not bounce. The lens refuses. There is a difference."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.pierce = (state.flags.pierce || 0) + 1;
    },
  },
  {
    id: 'plasma-coils',
    name: 'Plasma Coils',
    rarity: 'uncommon',
    desc: '+25% bullet damage. Every hit lands heavier.',
    flavor: 'Copper coils wound around a captured sunspot. Your bolts leave the barrel white-hot and twice as rude.',
    lore: 'Vault Log 027 — "The coils hum in B-flat. The guns hum in B-flat. The pilots hum in B-flat. It is a whole thing now."',
    apply(state) {
      const p = state.player;
      p.damage = (p.damage || 1) * 1.25;
      state.flags = state.flags || {};
      state.flags.plasma = true;
    },
  },
  {
    id: 'ghost-phase',
    name: 'Ghost Phase',
    rarity: 'rare',
    desc: 'Every kill grants 0.6s of invulnerability. Death cannot catch a ghost.',
    flavor: 'A phase shroud stitched from static. For a heartbeat after each kill you are not quite here — and nothing here can touch you.',
    lore: 'Vault Log 012 — "The pilot reports being ‘mostly present’ during combat. Medical has cleared this as fine."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.ghostPhase = true;
    },
    onKill(state) {
      if (state.flags.ghostPhase) {
        state.invulnTimer = Math.max(state.invulnTimer || 0, 0.6);
      }
    },
  },
  {
    id: 'jackpot-circuit',
    name: 'Jackpot Circuit',
    rarity: 'common',
    desc: '+25% score from all sources. The machine likes you.',
    flavor: 'A slot-machine circuit that got loose and now pays out on everything: kills, coins, waves, even near misses it finds stylish.',
    lore: 'Vault Log 033 — "The circuit paid out on a Tuesday. It has paid out every Tuesday since. We have stopped questioning Tuesdays."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.scoreMul = (state.flags.scoreMul || 1) * 1.25;
    },
  },
  {
    id: 'swarm-protocol',
    name: 'Swarm Protocol',
    rarity: 'legendary',
    desc: 'Gain an orbiting drone that auto-fires at the nearest enemy. Stacks.',
    flavor: 'A decommissioned hive-mind, one node at a time. Each drone remembers the swarm it lost and fights like it means to get it back.',
    lore: 'Vault Log 004 — "The drone follows the pilot. The pilot follows the drone. Nobody leads. Everybody wins."',
    apply(state) {
      state.drones = (state.drones || 0) + 1;
      state.droneTimers = state.droneTimers || [];
    },
  },
  {
    id: 'cryo-vent',
    name: 'Cryo Vent',
    rarity: 'uncommon',
    desc: 'Enemies within 170px of you move 30% slower. Winter follows you.',
    flavor: 'A vent that breathes deep-space cold. Anything that gets close to you finds its servos icing over mid-lunge.',
    lore: 'Vault Log 021 — "The vent is cold. The pilot is warm. The enemies are, briefly, very cold."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.cryo = true;
    },
  },
  {
    id: 'void-siphon',
    name: 'Void Siphon',
    rarity: 'epic',
    desc: 'Every kill pays +2 coins and +25 score. The dark pays dividends.',
    flavor: 'A siphon tuned to the gap between stars. Each wreck leaves a little more behind than it should — the void settles its debts promptly.',
    lore: 'Vault Log 009 — "We measured the siphon. It returns 104% of what goes in. The extra 4% is, officially, a mystery."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.voidSiphon = true;
    },
    onKill(state) {
      if (state.flags.voidSiphon) {
        state.coins += 2;
        addScore(state, 25, 'relic');
      }
    },
  },
  {
    id: 'lucky-magnet',
    name: 'Lucky Magnet',
    rarity: 'rare',
    desc: 'Coin magnet radius +60%. Fortune favors the well-equipped.',
    flavor: 'A magnet tuned to lucky frequencies. It does not find coins — it convinces them they were always yours.',
    lore: 'Vault Log 027 — "The magnet hums a little tune when coins are near. The tune is, unmistakably, in a major key."',
    apply(state) {
      const p = state.player;
      p.magnet = (p.magnet || 90) * 1.6;
      state.flags = state.flags || {};
      state.flags.luckyMagnet = true;
    },
  },
  {
    id: 'greed-circuit',
    name: 'Greed Circuit',
    rarity: 'uncommon',
    desc: 'Every coin you collect is worth +25%. The vault rewards greed.',
    flavor: 'A circuit that skims a little extra value off every coin that passes through your hull. The vault never notices. The vault never notices anything.',
    lore: 'Vault Log 031 — "We audited the circuit. It pays 25% over face value. We stopped auditing."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.coinMul = (state.flags.coinMul || 1) * 1.25;
    },
  },
  {
    id: 'overclocked-vents',
    name: 'Overclocked Vents',
    rarity: 'rare',
    desc: 'Fire rate +15%. Your cannons run hot and proud.',
    flavor: 'Vents bored out past the safety spec and polished until they sing. The cannons cycle faster; the hull just has to keep up.',
    lore: 'Vault Log 019 — "The vents glow when they fire. We asked engineering. Engineering asked us not to ask."',
    apply(state) {
      const p = state.player;
      p.fireRate = (p.fireRate || 6) * 1.15;
    },
  },
  {
    id: 'vault-key',
    name: 'Vault Key',
    rarity: 'legendary',
    desc: 'All score +25%. You hold a key to the vault — it pays to advertise it.',
    flavor: 'The master key, cut from a single piece of vault-grade starlight. Every point you score is worth a quarter more, because the vault is watching and it approves.',
    lore: 'Vault Log 001 — "There is only one key. It was never lost. It was waiting for a pilot worth handing it to."',
    apply(state) {
      state.flags = state.flags || {};
      state.flags.scoreMul = (state.flags.scoreMul || 1) * 1.25;
    },
  },
];

// ---------------------------------------------------------------------------
// Helpers shared by shop.js and world.js.
// ---------------------------------------------------------------------------

export function getRelic(id) {
  return RELIC_POOL.find((r) => r.id === id) || null;
}

export function relicIds() {
  return RELIC_POOL.map((r) => r.id);
}

export function relicsByRarity(rarity) {
  return RELIC_POOL.filter((r) => r.rarity === rarity);
}

/** Weighted roll over relics the run does not already own. Returns a relic or null. */
export function rollRelic(random, ownedIds) {
  const owned = new Set(ownedIds || []);
  const pool = RELIC_POOL.filter((r) => !owned.has(r.id));
  if (pool.length === 0) return null;
  const rnd = typeof random === 'function' ? random : (random && random.next ? () => random.next() : Math.random);
  let total = 0;
  for (const r of pool) total += rarityWeight(r.rarity);
  let roll = rnd() * total;
  for (const r of pool) {
    roll -= rarityWeight(r.rarity);
    if (roll <= 0) return r;
  }
  return pool[pool.length - 1];
}

/** Small local helpers used by relic hooks (kept here so relics stay self-contained). */
function addText(state, x, y, text, color) {
  if (!state.texts) state.texts = [];
  state.texts.push({ x, y, vy: -46, text, color: color || '#ffffff', t: 0, life: 1.1 });
}

function addScore(state, base, source) {
  const comboMul = 1 + (state.combo || 0) * 0.1;
  const flagMul = (state.flags && state.flags.scoreMul) || 1;
  const gained = Math.round(base * comboMul * flagMul);
  state.score += gained;
  state.scoreBySource = state.scoreBySource || {};
  const key = source || 'other';
  state.scoreBySource[key] = (state.scoreBySource[key] || 0) + gained;
  return gained;
}

// ---------------------------------------------------------------------------
// RELIC_LORE — the Vault archive: one entry per relic, for the codex screen
// and the shop's flavor panel. `dropWeight` mirrors RARITY weights so the
// codex can show honest odds without importing the roll logic.
// ---------------------------------------------------------------------------
export const RELIC_LORE = RELIC_POOL.map((r) => ({
  id: r.id,
  name: r.name,
  rarity: r.rarity,
  rarityLabel: (RARITY[r.rarity] || RARITY.common).label,
  color: rarityColor(r.rarity),
  desc: r.desc,
  flavor: r.flavor,
  lore: r.lore,
  dropWeight: rarityWeight(r.rarity),
}));

export const DROP_WEIGHTS = Object.fromEntries(
  Object.entries(RARITY).map(([k, v]) => [k, v.weight]),
);

export const RELIC_RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

/** Total weight of the pool (used by the shop to display drop odds). */
export function totalRelicWeight(ownedIds) {
  const owned = new Set(ownedIds || []);
  return RELIC_POOL.filter((r) => !owned.has(r.id))
    .reduce((sum, r) => sum + rarityWeight(r.rarity), 0);
}

// ============================================================================
// RELIC SETS + SYNERGIES + CODEX — the collection layer.
// A set completes when every listed relic is owned; the bonus applies
// immediately (and re-applies after reapplyUpgrades, which re-runs relics).
// ============================================================================

/**
 * RELIC_SETS — themed collections. `bonus(state)` runs once when the set
 * completes (guarded by state.flags['set:' + id] so it never double-fires).
 */
export const RELIC_SETS = [
  {
    id: 'set-twin-suns',
    name: 'Twin Suns',
    members: ['twin-core', 'plasma-coils'],
    desc: 'Twin Core + Plasma Coils: your bolts burn twice as bright.',
    bonusText: 'SET BONUS: +10% damage.',
    bonus(state) {
      const p = state.player;
      p.damage = (p.damage || 1) * 1.1;
      state.flags = state.flags || {};
      state.flags.twinSunsDamage = true;
    },
  },
  {
    id: 'set-undying',
    name: 'The Undying',
    members: ['phoenix-feather', 'vampiric-hull', 'aegis-shard'],
    desc: 'Phoenix Feather + Vampiric Hull + Aegis Shard: death keeps missing.',
    bonusText: 'SET BONUS: +1 max hull, shields restore on wave clear.',
    bonus(state) {
      const p = state.player;
      p.maxHp += 1;
      p.hp = Math.min(p.maxHp, p.hp + 1);
      state.flags = state.flags || {};
      state.flags.undying = true;
    },
  },
  {
    id: 'set-miser-king',
    name: "Miser's King",
    members: ['coin-fountain', 'jackpot-circuit', 'magnet-heart'],
    desc: 'Coin Fountain + Jackpot Circuit + Magnet Heart: the Vault pays tribute.',
    bonusText: 'SET BONUS: +25% score, coins worth +1 each.',
    bonus(state) {
      state.flags = state.flags || {};
      state.flags.scoreMul = (state.flags.scoreMul || 1) * 1.25;
      state.flags.miserKing = true;
    },
  },
  {
    id: 'set-ghost',
    name: 'Ghost in the Machine',
    members: ['ghost-phase', 'time-dilation', 'cryo-vent'],
    desc: 'Ghost Phase + Time Dilation + Cryo Vent: the grid slows down for you.',
    bonusText: 'SET BONUS: enemy bullets 15% slower still, +0.4s post-kill invulnerability.',
    bonus(state) {
      state.flags = state.flags || {};
      state.flags.slowBullets = (state.flags.slowBullets || 1) * 0.85;
      state.flags.ghostBonus = 0.4;
    },
  },
  {
    id: 'set-swarm',
    name: 'Swarm Sovereign',
    members: ['swarm-protocol', 'ricochet-lens', 'overdrive'],
    desc: 'Swarm Protocol + Ricochet Lens + Overdrive: the sky itself shoots back.',
    bonusText: 'SET BONUS: +1 drone, drones fire 25% faster.',
    bonus(state) {
      state.drones = (state.drones || 0) + 1;
      state.flags = state.flags || {};
      state.flags.swarmSovereign = true;
      if (state.droneTimers) state.droneTimers.push(0);
    },
  },
  {
    id: 'set-void',
    name: 'Void Bargain',
    members: ['void-siphon', 'nova-bomb'],
    desc: 'Void Siphon + Nova Bomb: the dark pays, and the dark protects.',
    bonusText: 'SET BONUS: nova re-arms on boss kill as well as wave clear.',
    bonus(state) {
      state.flags = state.flags || {};
      state.flags.voidBargain = true;
    },
  },
];

/** Check every set; apply the bonus for each newly completed one. Returns completed set ids. */
export function checkRelicSets(state) {
  const owned = new Set(state.relicsOwned || []);
  const completed = [];
  state.flags = state.flags || {};
  for (const set of RELIC_SETS) {
    if (state.flags[`set:${set.id}`]) continue;
    if (set.members.every((m) => owned.has(m))) {
      state.flags[`set:${set.id}`] = true;
      if (set.bonus) set.bonus(state);
      completed.push(set.id);
      if (state.texts) {
        state.texts.push({
          x: state.player.x, y: state.player.y - 60, vy: -40,
          text: `SET COMPLETE: ${set.name}`, color: '#ffd23e', t: 0, life: 2.2,
        });
        state.texts.push({
          x: state.player.x, y: state.player.y - 38, vy: -40,
          text: set.bonusText, color: '#ffffff', t: 0, life: 2.2,
        });
      }
    }
  }
  return completed;
}

export function completedRelicSets(state) {
  const owned = new Set(state.relicsOwned || []);
  return RELIC_SETS.filter((s) => s.members.every((m) => owned.has(m)));
}

export function relicSetProgress(state) {
  const owned = new Set(state.relicsOwned || []);
  return RELIC_SETS.map((s) => ({
    id: s.id,
    name: s.name,
    desc: s.desc,
    owned: s.members.filter((m) => owned.has(m)).length,
    total: s.members.length,
    complete: s.members.every((m) => owned.has(m)),
    bonusText: s.bonusText,
  }));
}

/**
 * RELIC_SYNERGIES — pairing notes shown in the codex: which upgrades and
 * relics each relic loves, and which enemy it answers.
 */
export const RELIC_SYNERGIES = {
  'twin-core': { pairsWith: ['split-shot', 'plasma-coils', 'heavy-rounds'], answers: 'tanker', note: 'More barrels make every damage upgrade worth more.' },
  'nova-bomb': { pairsWith: ['extra-hull', 'aegis-shard'], answers: 'void-keeper', note: 'A bigger hull means a lower trigger — the bomb waits longer and hits harder.' },
  'time-dilation': { pairsWith: ['thrusters', 'ghost-phase'], answers: 'shooter', note: 'Slow bullets plus fast feet is the closest thing to a fair fight the Vault offers.' },
  'coin-fountain': { pairsWith: ['coin-greed', 'magnet-coil'], answers: 'drifter', note: 'Farm drifters, bank double, buy the shop out by wave 6.' },
  'vampiric-hull': { pairsWith: ['rapid-fire', 'overdrive'], answers: 'splitter', note: 'More kills per second means more repair rolls per second.' },
  'overdrive': { pairsWith: ['heavy-rounds', 'twin-core'], answers: 'seeker', note: 'Fire rate is the answer to anything that moves fast at you.' },
  'aegis-shard': { pairsWith: ['extra-hull', 'phoenix-feather'], answers: 'dasher', note: 'A shield turns a dasher’s telegraphed lunge from a threat into a free hit.' },
  'magnet-heart': { pairsWith: ['coin-greed', 'coin-fountain'], answers: 'drifter', note: 'Coins you do not chase are coins you still collect.' },
  'phoenix-feather': { pairsWith: ['extra-hull', 'vampiric-hull'], answers: 'void-keeper', note: 'The feather is a second run hiding inside your first one.' },
  'ricochet-lens': { pairsWith: ['split-shot', 'twin-core'], answers: 'splitter', note: 'One bolt, two wrecks, and the minis behind them.' },
  'plasma-coils': { pairsWith: ['heavy-rounds', 'twin-core'], answers: 'tanker', note: 'Tankers stop being walls and start being scenery.' },
  'ghost-phase': { pairsWith: ['time-dilation', 'overdrive'], answers: 'seeker', note: 'Kill something, vanish for a heartbeat, kill the next thing.' },
  'jackpot-circuit': { pairsWith: ['coin-fountain', 'void-siphon'], answers: 'weaver', note: 'Every point source pays out — even the ones you forgot were paying.' },
  'swarm-protocol': { pairsWith: ['ricochet-lens', 'overdrive'], answers: 'shooter', note: 'Drones shoot the shooters while you shoot everything else.' },
  'cryo-vent': { pairsWith: ['thrusters', 'ghost-phase'], answers: 'dasher', note: 'A slowed dasher is a dasher you can walk away from.' },
  'void-siphon': { pairsWith: ['jackpot-circuit', 'rapid-fire'], answers: 'drifter', note: 'Every kill pays twice: once in points, once in coins.' },
};

export function relicSynergy(id) {
  return RELIC_SYNERGIES[id] || null;
}

/** Where each relic can drop (codex honesty: elites 25%, bosses 100%). */
export function relicDropSources(id) {
  return {
    id,
    eliteChance: 0.25,
    bossChance: 1.0,
    note: 'Drops from elite enemies (25% on kill) and from bosses (always). Pickups expire after 14s if ignored.',
  };
}

/** Full codex entry: lore + synergy + drop source, for the codex screen. */
export function codexEntry(id) {
  const relic = getRelic(id);
  if (!relic) return null;
  const lore = RELIC_LORE.find((l) => l.id === id);
  return {
    id: relic.id,
    name: relic.name,
    rarity: relic.rarity,
    rarityLabel: lore ? lore.rarityLabel : relic.rarity,
    color: rarityColor(relic.rarity),
    desc: relic.desc,
    flavor: relic.flavor,
    lore: relic.lore,
    synergy: relicSynergy(id),
    drop: relicDropSources(id),
    sets: RELIC_SETS.filter((s) => s.members.includes(id)).map((s) => ({ id: s.id, name: s.name, desc: s.desc })),
  };
}

export function fullCodex() {
  return RELIC_POOL.map((r) => codexEntry(r.id));
}

// ============================================================================
// RELIC DISCOVERY + DROP RATES — first-pickup callouts and honest odds.
// ============================================================================

/** First-pickup callouts: the line the game shows the first time a relic is ever collected. */
export const RELIC_FIRST_PICKUP = {
  'twin-core': 'TWO HEARTS BEAT AS ONE. YOUR GUNS JUST DOUBLED.',
  'nova-bomb': 'A CAPTURED STAR, BOTTLED. IT WAITS FOR YOUR WORST MOMENT.',
  'time-dilation': 'THE BULLETS SLOWED DOWN. THEY DECLINE TO COMMENT.',
  'coin-fountain': 'THE MINT NEVER STOPPED PRINTING. NEITHER DO YOU NOW.',
  'vampiric-hull': 'THE HULL DRINKS WRECKS NOW. DO NOT ASK WHAT ELSE IT DRINKS.',
  'overdrive': 'THE GOVERNOR IS OFF. THE GUNS ARE SINGING.',
  'aegis-shard': 'A SPLINTER OF THE FIRST VAULT DOOR. IT IS STILL ON DUTY.',
  'magnet-heart': 'LOOSE CHANGE COMES HOME NOW. ALL OF IT.',
  'phoenix-feather': 'A FEATHER, STILL WARM. IT BURNS ONCE — FOR YOU.',
  'ricochet-lens': 'THE LENS REFUSES TO STOP. THERE IS A DIFFERENCE.',
  'plasma-coils': 'YOUR BOLTS LEAVE THE BARREL WHITE-HOT AND TWICE AS RUDE.',
  'ghost-phase': 'YOU ARE NOT QUITE HERE ANYMORE. NOTHING HERE CAN TOUCH YOU.',
  'jackpot-circuit': 'THE MACHINE LIKES YOU. IT PAYS OUT ON EVERYTHING NOW.',
  'swarm-protocol': 'A DRONE JOINS THE SWARM. IT REMEMBERS WHAT IT LOST.',
  'cryo-vent': 'WINTER FOLLOWS YOU NOW. THE ENEMIES ARE VERY COLD.',
  'void-siphon': 'THE VOID SETTLES ITS DEBTS PROMPTLY. EVERY KILL PAYS TWICE.',
};

export function relicFirstPickupLine(id) {
  return RELIC_FIRST_PICKUP[id] || 'RELIC FOUND.';
}

/**
 * DROP_RATE_TABLE — honest odds, by source and rarity. Weights are the
 * RARITY weights; the table shows the share of the remaining pool each
 * rarity represents when the pool is full (16 relics unowned).
 */
export function dropRateTable(ownedIds) {
  const total = totalRelicWeight(ownedIds);
  return RELIC_RARITY_ORDER.map((rarity) => {
    const owned = new Set(ownedIds || []);
    const remaining = RELIC_POOL.filter((r) => r.rarity === rarity && !owned.has(r.id));
    const weight = remaining.reduce((sum, r) => sum + rarityWeight(r.rarity), 0);
    return {
      rarity,
      label: RARITY[rarity].label,
      color: RARITY[rarity].color,
      remaining: remaining.length,
      weight,
      chance: total > 0 ? Math.round((weight / total) * 1000) / 10 : 0,
      names: remaining.map((r) => r.name),
    };
  });
}

/** Drop odds by source: elite kill vs boss kill, in plain numbers. */
export const DROP_ODDS_BY_SOURCE = {
  elite: { chance: 0.25, note: 'Elite enemies drop a relic on 1 in 4 kills.' },
  boss: { chance: 1.0, note: 'Bosses always drop a relic.' },
  note: 'A drop rolls over the relics you do not own yet, weighted by rarity. When you own all 16, drops stop.',
};

/** Rarity showcase: one representative relic per tier for the codex header. */
export const RARITY_SHOWCASE = {
  common: 'magnet-heart',
  uncommon: 'twin-core',
  rare: 'time-dilation',
  epic: 'void-siphon',
  legendary: 'nova-bomb',
};

export function showcaseRelic(rarity) {
  return getRelic(RARITY_SHOWCASE[rarity]) || null;
}

// ============================================================================
// RELIC BUILDS + TIER EXPLAINER — recommended trios per mode and the
// rarity system explained in plain language for the codex.
// ============================================================================

/**
 * RELIC_BUILDS — recommended trios. `core` is the build-around relic,
 * `support` the two that complete it, `mode` where it shines, and `play`
 * the one-line game plan.
 */
export const RELIC_BUILDS = [
  {
    id: 'build-bullet-hose',
    name: 'Bullet Hose',
    core: 'overdrive',
    support: ['twin-core', 'ricochet-lens'],
    mode: 'survival',
    play: 'Fire rate plus extra barrels plus pierce: the grid stops being empty and starts being yours.',
  },
  {
    id: 'build-undying',
    name: 'Undying',
    core: 'phoenix-feather',
    support: ['vampiric-hull', 'aegis-shard'],
    mode: 'boss',
    play: 'Three layers of "not today": a shield, a heal-on-kill, and a second life. Bosses hate this build.',
  },
  {
    id: 'build-treasury',
    name: 'Treasury',
    core: 'coin-fountain',
    support: ['jackpot-circuit', 'magnet-heart'],
    mode: 'survival',
    play: 'Double coins, +25% score, and a magnet that never lets a coin escape. Buy the shop out by wave 8.',
  },
  {
    id: 'build-ghost',
    name: 'Ghost',
    core: 'ghost-phase',
    support: ['time-dilation', 'cryo-vent'],
    mode: 'boss',
    play: 'Slow bullets, slow enemies, and a heartbeat of invulnerability after every kill. The grid moves around you.',
  },
  {
    id: 'build-swarm',
    name: 'Swarm',
    core: 'swarm-protocol',
    support: ['ricochet-lens', 'plasma-coils'],
    mode: 'survival',
    play: 'Drones shoot the shooters while your piercing plasma clears the lanes. You are a fleet now.',
  },
  {
    id: 'build-nova',
    name: 'Nova Gambit',
    core: 'nova-bomb',
    support: ['void-siphon', 'extra-hull'],
    mode: 'boss',
    play: 'Ride at low hull on purpose: the bomb clears the screen, the siphon pays you for it, and the extra hull keeps you alive to do it again.',
  },
];

export function relicBuildsForMode(mode) {
  return RELIC_BUILDS.filter((b) => b.mode === mode);
}

export function relicBuild(id) {
  return RELIC_BUILDS.find((b) => b.id === id) || null;
}

/** Rarity system, explained for the codex header. */
export const RARITY_EXPLAINER = {
  intro: 'Relics roll weighted by rarity. Common relics are the backbone of a run; legendaries are the stories you tell afterward.',
  tiers: [
    { rarity: 'common', weight: 100, note: 'Workhorse relics. You will see these most, and you will be glad of them.' },
    { rarity: 'uncommon', weight: 55, note: 'Solid run-definers. Twin Core and Coin Fountain live here.' },
    { rarity: 'rare', weight: 26, note: 'Build-around relics. Time Dilation changes how the whole game feels.' },
    { rarity: 'epic', weight: 12, note: 'Void Siphon: rare enough to be exciting, common enough to plan around.' },
    { rarity: 'legendary', weight: 5, note: 'Nova Bomb, Phoenix Feather, Swarm Protocol. A legendary drop is a run-defining moment.' },
  ],
};

// ============================================================================
// DROP SIMULATOR — pure balancing/testing helper: roll n relic drops
// against the current pool and report what came out. No game state is
// touched; the results screen and the test suite use this to verify odds.
// ============================================================================

/**
 * simulateDrops(random, ownedIds, n) — roll n drops and return the relic
 * ids in order. Uses the same weighted roll as the live game.
 */
export function simulateDrops(random, ownedIds, n) {
  const owned = [...(ownedIds || [])];
  const out = [];
  for (let i = 0; i < n; i++) {
    const relic = rollRelic(random, owned);
    if (!relic) break;
    out.push(relic.id);
    owned.push(relic.id);
  }
  return out;
}

/**
 * simulateDropDistribution(random, ownedIds, trials) — roll `trials` drops
 * from a fresh pool each time and count how often each rarity appears.
 * Returns { rarity: { count, pct } } for balancing checks.
 */
export function simulateDropDistribution(random, ownedIds, trials) {
  const counts = {};
  for (const r of RELIC_RARITY_ORDER) counts[r] = 0;
  const rnd = typeof random === 'function' ? random : Math.random;
  for (let i = 0; i < trials; i++) {
    const relic = rollRelic(rnd, ownedIds);
    if (relic) counts[relic.rarity] += 1;
  }
  const out = {};
  for (const r of RELIC_RARITY_ORDER) {
    out[r] = { count: counts[r], pct: Math.round((counts[r] / trials) * 1000) / 10 };
  }
  return out;
}

// ============================================================================
// RELIC POWER RATINGS — a 1-10 power score per relic for tier lists and
// the "which relic should I hope for" question. Ratings assume a fresh
// run with no other relics; synergies can push a relic a tier higher.
// ============================================================================

export const RELIC_POWER = {
  'twin-core': { power: 8, note: 'A second barrel is a second damage source for everything else you buy.' },
  'nova-bomb': { power: 9, note: 'A full screen clear on demand, once a wave. The best panic button in the game.' },
  'time-dilation': { power: 9, note: 'Every bullet pattern in the game gets 35% easier. Boss fights transform.' },
  'coin-fountain': { power: 7, note: 'Doubles the economy. The shop loves this relic more than you do.' },
  'vampiric-hull': { power: 7, note: 'Sustain that scales with your kill rate. The longer the wave, the better it gets.' },
  'overdrive': { power: 8, note: '+35% fire rate is the biggest single DPS jump in the relic pool.' },
  'aegis-shard': { power: 6, note: 'A shield a wave is a mistake a wave. Quietly excellent in Boss Rush.' },
  'magnet-heart': { power: 6, note: 'Quality of life that pays for itself in coins you would otherwise leave behind.' },
  'phoenix-feather': { power: 10, note: 'A whole extra life, once a run. The highest-impact relic in the pool.' },
  'ricochet-lens': { power: 7, note: 'Pierce turns lanes into kill zones and splitters into free points.' },
  'plasma-coils': { power: 7, note: '+25% damage, no conditions. Tankers notice immediately.' },
  'ghost-phase': { power: 8, note: 'Invulnerability on every kill rewards aggressive play — and makes it safe.' },
  'jackpot-circuit': { power: 6, note: '+25% score from everything. Quiet, constant, and it adds up fast.' },
  'swarm-protocol': { power: 9, note: 'A second gun that aims itself. Stacks. The swarm is a fleet.' },
  'cryo-vent': { power: 6, note: 'A 30% slow in a 170px bubble around you. Dashers and seekers hate it.' },
  'void-siphon': { power: 7, note: 'Every kill pays twice. In survival, that is a second economy.' },
};

export function relicPower(id) {
  return RELIC_POWER[id] || { power: 5, note: '' };
}

export function relicsByPower() {
  return RELIC_POOL.map((r) => ({ ...r, power: (RELIC_POWER[r.id] || {}).power || 5 }))
    .sort((a, b) => b.power - a.power);
}

export function topRelics(n) {
  return relicsByPower().slice(0, n || 5);
}

// ============================================================================
// RELIC SPOTLIGHT — a deterministic daily pick (rotates through the pool
// by day index) for the codex header and the "relic of the day" panel.
// ============================================================================

/** Relic spotlight for a day index (days since epoch, or any integer). */
export function relicSpotlight(dayIndex) {
  const idx = ((dayIndex % RELIC_POOL.length) + RELIC_POOL.length) % RELIC_POOL.length;
  return RELIC_POOL[idx];
}

/** Spotlight for a Date (defaults to today, local time). */
export function relicSpotlightToday(date) {
  const d = date || new Date();
  const dayIndex = Math.floor(d.getTime() / 86400000);
  return relicSpotlight(dayIndex);
}
