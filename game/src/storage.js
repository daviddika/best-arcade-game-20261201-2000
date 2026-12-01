/**
 * Neon Vault Arcade — storage.js (Builder A, core engine slice)
 *
 * Every localStorage touch in the game goes through this module, and
 * every touch is wrapped in try/catch. Rationale: storage can be
 * unavailable (private mode, quota, file:// restrictions, user
 * settings), and a game must never crash because a high score could
 * not be written. All functions degrade to in-memory fallbacks, so the
 * game plays identically with or without a working localStorage.
 *
 * Shape of the persisted data:
 *  - BEST_KEY ('neon-vault-best'): a single number, the best score.
 *  - SCORES_KEY ('neon-vault-scores'): { survival: [], chase: [],
 *    boss: [], total: [] } — each entry { score, wave, date, mode }.
 *    Each list is capped at 10, sorted best-first.
 *  - MUTE_KEY ('neon-vault-muted'): '1' or '0'.
 *  - UPGRADES_KEY ('neon-vault-upgrades'): { [upgradeId]: level }.
 *  - VAULT_KEY ('neon-vault-coins'): banked coin total (number).
 *  - LAST_MODE_KEY ('neon-vault-last-mode'): mode id string.
 *  - RELICS_KEY ('neon-vault-relics'): array of relic ids found.
 *
 * Validation: every read validates the shape before trusting it. A
 * corrupt value (edited by hand, written by an older build, truncated
 * by quota) is treated as "no data" and the sane default is returned —
 * never thrown, never half-applied. Writes validate too: saveBest()
 * ignores NaN/negative values rather than poisoning the record.
 */

// Import the keys from config so the two modules can never disagree
// about a key name. (config.js is pure data; importing it is side-effect
// free, so this module stays safe to import anywhere.)
import {
  BEST_KEY,
  SCORES_KEY,
  MUTE_KEY,
  UPGRADES_KEY,
  VAULT_KEY,
  LAST_MODE_KEY,
  RELICS_KEY,
  MODES,
  UPGRADES,
  RELICS,
  migrateSaveData,
} from './config.js';

// ---------------------------------------------------------------------------
// Low-level safe access — the only two places that touch localStorage.
// ---------------------------------------------------------------------------

/** In-memory fallback store, used when localStorage is unavailable. */
const memoryFallback = new Map();

/** True when window.localStorage exists and round-trips a probe value. */
function storageAvailable() {
  try {
    if (typeof localStorage === 'undefined') return false;
    const probe = '__neon_vault_probe__';
    localStorage.setItem(probe, '1');
    const ok = localStorage.getItem(probe) === '1';
    localStorage.removeItem(probe);
    return ok;
  } catch (err) {
    return false;
  }
}

let _available = null;
function available() {
  if (_available === null) _available = storageAvailable();
  return _available;
}

function rawGet(key) {
  try {
    if (available()) {
      const v = localStorage.getItem(key);
      if (v !== null && v !== undefined) return v;
    }
  } catch (err) {
    /* fall through to the memory fallback */
  }
  return memoryFallback.has(key) ? memoryFallback.get(key) : null;
}

function rawSet(key, value) {
  const str = String(value);
  try {
    if (available()) localStorage.setItem(key, str);
  } catch (err) {
    /* quota or denied — the memory fallback below still records it */
  }
  memoryFallback.set(key, str);
}

function rawRemove(key) {
  try {
    if (available()) localStorage.removeItem(key);
  } catch (err) {
    /* ignore */
  }
  memoryFallback.delete(key);
}

// ---------------------------------------------------------------------------
// Best score
// ---------------------------------------------------------------------------

/** Read the all-modes best score (0 when nothing is recorded). */
export function readBest() {
  const raw = rawGet(BEST_KEY);
  if (raw === null) return 0;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * Save a new best score. Only ever raises the stored value: calling
 * saveBest with a lower score is a no-op. Returns the stored best.
 */
export function saveBest(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return readBest();
  const current = readBest();
  if (Math.floor(n) > current) {
    rawSet(BEST_KEY, String(Math.floor(n)));
    return Math.floor(n);
  }
  return current;
}

/** True when `score` beats the stored best. */
export function isNewBest(score) {
  return Number(score) > readBest();
}

// ---------------------------------------------------------------------------
// Per-mode score tables
// ---------------------------------------------------------------------------

/** Empty score-table shape (fresh install / corrupt data). */
export function emptyScores() {
  return { survival: [], chase: [], boss: [], total: [] };
}

/** Validate one score entry; returns a clean copy or null. */
function cleanEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const score = Number(entry.score);
  if (!Number.isFinite(score) || score < 0) return null;
  const wave = Number(entry.wave);
  const date = typeof entry.date === 'string' ? entry.date : '';
  const mode = typeof entry.mode === 'string' ? entry.mode : '';
  return {
    score: Math.floor(score),
    wave: Number.isFinite(wave) && wave > 0 ? Math.floor(wave) : 0,
    date: date || new Date().toISOString().slice(0, 10),
    mode,
  };
}

/** Read the whole score table (always returns a valid shape). */
export function readScores() {
  const raw = rawGet(SCORES_KEY);
  const out = emptyScores();
  if (raw === null) return out;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return out; // corrupt JSON → fresh table, never a crash
  }
  if (!parsed || typeof parsed !== 'object') return out;
  for (const mode of ['survival', 'chase', 'boss', 'total']) {
    const list = parsed[mode];
    if (!Array.isArray(list)) continue;
    out[mode] = list.map(cleanEntry).filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  }
  return out;
}

function writeScores(table) {
  try {
    rawSet(SCORES_KEY, JSON.stringify(table));
  } catch (err) {
    /* serialisation of a validated table cannot realistically fail */
  }
}

/**
 * Record one run's result. `mode` is 'survival' | 'chase' | 'boss';
 * the entry lands in that mode's table AND in the 'total' table.
 * Each table keeps its top 10. Returns { table, rank, isTop } where
 * rank is the 1-based position in the mode table (0 = did not place).
 *
 * @param {string} mode
 * @param {object} entry - { score, wave, date? }
 */
export function saveScore(mode, entry) {
  const table = readScores();
  const clean = cleanEntry({ ...entry, mode });
  if (!clean) return { table, rank: 0, isTop: false };
  const key = MODES[mode] ? mode : 'total';
  const place = (list) => {
    const next = list.concat([clean]).sort((a, b) => b.score - a.score).slice(0, 10);
    return { next, rank: next.indexOf(clean) + 1 };
  };
  const modePlaced = place(table[key]);
  table[key] = modePlaced.next;
  const totalPlaced = place(table.total);
  table.total = totalPlaced.next;
  writeScores(table);
  return {
    table,
    rank: modePlaced.rank,
    isTop: modePlaced.rank > 0 && modePlaced.rank <= 3,
    totalRank: totalPlaced.rank,
  };
}

/** Best score recorded for one mode (0 when unplayed). */
export function readModeBest(mode) {
  const table = readScores();
  const list = table[MODES[mode] ? mode : 'total'] || [];
  return list.length > 0 ? list[0].score : 0;
}

/** Remove every recorded score (settings screen "reset records"). */
export function clearScores() {
  rawRemove(SCORES_KEY);
}

// ---------------------------------------------------------------------------
// Mute preference
// ---------------------------------------------------------------------------

/** True when the player muted audio in a previous session. */
export function readMuted() {
  const raw = rawGet(MUTE_KEY);
  return raw === '1' || raw === 'true';
}

/** Persist the mute preference. */
export function saveMuted(m) {
  rawSet(MUTE_KEY, m ? '1' : '0');
  return !!m;
}

// ---------------------------------------------------------------------------
// Vault coins (banked meta currency) and upgrades
// ---------------------------------------------------------------------------

/** Coins banked in the vault across runs (0 when nothing banked). */
export function readVaultCoins() {
  const raw = rawGet(VAULT_KEY);
  if (raw === null) return 0;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * Add coins to the vault (positive only) and return the new balance.
 * Negative / non-finite amounts are ignored — the vault never goes
 * backwards through this function; spending uses spendVaultCoins().
 */
export function addVaultCoins(n) {
  const amount = Math.floor(Number(n));
  if (!Number.isFinite(amount) || amount <= 0) return readVaultCoins();
  const next = readVaultCoins() + amount;
  rawSet(VAULT_KEY, String(next));
  return next;
}

/**
 * Spend coins from the vault. Returns true and deducts when the
 * balance covers `cost`; otherwise returns false and changes nothing.
 */
export function spendVaultCoins(cost) {
  const c = Math.floor(Number(cost));
  if (!Number.isFinite(c) || c <= 0) return false;
  const balance = readVaultCoins();
  if (balance < c) return false;
  rawSet(VAULT_KEY, String(balance - c));
  return true;
}

/** Owned upgrade levels: { [upgradeId]: level }. Unknown ids dropped. */
export function readUpgrades() {
  const raw = rawGet(UPGRADES_KEY);
  const out = {};
  if (raw === null) return out;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return out;
  }
  if (!parsed || typeof parsed !== 'object') return out;
  for (const u of UPGRADES) {
    const lvl = Number(parsed[u.id]);
    if (Number.isFinite(lvl) && lvl > 0) {
      out[u.id] = Math.min(u.maxLevel, Math.floor(lvl));
    }
  }
  return out;
}

/** Persist an upgrade-level map (validated through readUpgrades). */
export function saveUpgrades(map) {
  const clean = {};
  const src = map && typeof map === 'object' ? map : {};
  for (const u of UPGRADES) {
    const lvl = Number(src[u.id]);
    if (Number.isFinite(lvl) && lvl > 0) {
      clean[u.id] = Math.min(u.maxLevel, Math.floor(lvl));
    }
  }
  rawSet(UPGRADES_KEY, JSON.stringify(clean));
  return clean;
}

/** Level owned of one upgrade (0 when unowned). */
export function upgradeLevel(id) {
  return readUpgrades()[id] || 0;
}

/**
 * Buy the next level of an upgrade: checks the vault, deducts the
 * cost and bumps the level. Returns { ok, level, balance, cost }.
 */
export function buyUpgrade(id) {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) return { ok: false, reason: 'unknown-upgrade', level: 0, balance: readVaultCoins(), cost: 0 };
  const owned = readUpgrades();
  const level = owned[id] || 0;
  if (level >= u.maxLevel) {
    return { ok: false, reason: 'maxed', level, balance: readVaultCoins(), cost: 0 };
  }
  const cost = u.costs[level];
  if (!spendVaultCoins(cost)) {
    return { ok: false, reason: 'not-enough-coins', level, balance: readVaultCoins(), cost };
  }
  owned[id] = level + 1;
  saveUpgrades(owned);
  return { ok: true, level: level + 1, balance: readVaultCoins(), cost };
}

// ---------------------------------------------------------------------------
// Last mode, relics, and full reset
// ---------------------------------------------------------------------------

/** Last mode played (for the title screen preselect). */
export function readLastMode() {
  const raw = rawGet(LAST_MODE_KEY);
  return MODES[raw] ? raw : 'survival';
}

export function saveLastMode(mode) {
  if (MODES[mode]) rawSet(LAST_MODE_KEY, mode);
  return readLastMode();
}

/** Relic ids found so far (persistent collection). */
export function readRelics() {
  const raw = rawGet(RELICS_KEY);
  if (raw === null) return [];
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const known = new Set(RELICS.map((r) => r.id));
  return parsed.filter((id) => typeof id === 'string' && known.has(id));
}

/** Record a relic find. Returns true when it was new to the collection. */
export function addRelic(id) {
  if (!RELICS.some((r) => r.id === id)) return false;
  const found = readRelics();
  if (found.includes(id)) return false;
  found.push(id);
  rawSet(RELICS_KEY, JSON.stringify(found));
  return true;
}

/** Wipe every Neon Vault record (fresh-install state). */
export function clearAllData() {
  for (const key of [BEST_KEY, SCORES_KEY, MUTE_KEY, UPGRADES_KEY, VAULT_KEY, LAST_MODE_KEY, RELICS_KEY]) {
    rawRemove(key);
  }
  _available = null;
}

// ---------------------------------------------------------------------------
// Run history — the last 20 runs, for the game-over screen's "recent
// runs" list and for the player's own sense of progress. Each entry is
// { mode, score, wave, coins, kills, date }. Capped at 20, newest
// first. Like everything else here: validated, try/catch, in-memory
// fallback when storage is unavailable.
// ---------------------------------------------------------------------------

const HISTORY_KEY = 'neon-vault-history';
const HISTORY_CAP = 20;

/** Read the run history (newest first, always a valid array). */
export function readHistory() {
  const raw = rawGet(HISTORY_KEY);
  if (raw === null) return [];
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((e) => {
      if (!e || typeof e !== 'object') return null;
      const score = Number(e.score);
      if (!Number.isFinite(score) || score < 0) return null;
      return {
        mode: typeof e.mode === 'string' && MODES[e.mode] ? e.mode : 'survival',
        score: Math.floor(score),
        wave: Number.isFinite(Number(e.wave)) ? Math.floor(Number(e.wave)) : 0,
        coins: Number.isFinite(Number(e.coins)) ? Math.floor(Number(e.coins)) : 0,
        kills: Number.isFinite(Number(e.kills)) ? Math.floor(Number(e.kills)) : 0,
        date: typeof e.date === 'string' ? e.date : '',
      };
    })
    .filter(Boolean)
    .slice(0, HISTORY_CAP);
}

/** Append one run to the history. Returns the new history array. */
export function addHistory(entry) {
  const history = readHistory();
  const clean = {
    mode: typeof entry.mode === 'string' && MODES[entry.mode] ? entry.mode : 'survival',
    score: Math.floor(Number(entry.score) || 0),
    wave: Math.floor(Number(entry.wave) || 0),
    coins: Math.floor(Number(entry.coins) || 0),
    kills: Math.floor(Number(entry.kills) || 0),
    date: new Date().toISOString().slice(0, 10),
  };
  history.unshift(clean);
  const trimmed = history.slice(0, HISTORY_CAP);
  try {
    rawSet(HISTORY_KEY, JSON.stringify(trimmed));
  } catch (err) {
    /* ignore */
  }
  return trimmed;
}

/** Clear the run history (keeps scores, best and upgrades). */
export function clearHistory() {
  rawRemove(HISTORY_KEY);
}

// ---------------------------------------------------------------------------
// Settings — small player preferences (shake, scanlines, difficulty).
// Same safe-storage discipline as everything else in this module.
// ---------------------------------------------------------------------------

const SETTINGS_KEY = 'neon-vault-settings';

/** Default settings (a fresh install plays with these). */
export function defaultSettings() {
  return {
    screenShake: true,
    scanlines: true,
    difficulty: 'standard',
    showFps: false,
    reduceFlash: false,
  };
}

/** Read settings, merged over the defaults (unknown keys dropped). */
export function readSettings() {
  const out = defaultSettings();
  const raw = rawGet(SETTINGS_KEY);
  if (raw === null) return out;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return out;
  }
  if (!parsed || typeof parsed !== 'object') return out;
  if (typeof parsed.screenShake === 'boolean') out.screenShake = parsed.screenShake;
  if (typeof parsed.scanlines === 'boolean') out.scanlines = parsed.scanlines;
  if (typeof parsed.showFps === 'boolean') out.showFps = parsed.showFps;
  if (typeof parsed.reduceFlash === 'boolean') out.reduceFlash = parsed.reduceFlash;
  if (parsed.difficulty === 'rookie' || parsed.difficulty === 'veteran' || parsed.difficulty === 'standard') {
    out.difficulty = parsed.difficulty;
  }
  return out;
}

/** Persist a settings patch (only known keys, merged over current). */
export function saveSettings(patch) {
  const current = readSettings();
  const next = { ...current };
  if (patch && typeof patch === 'object') {
    for (const key of ['screenShake', 'scanlines', 'showFps', 'reduceFlash']) {
      if (typeof patch[key] === 'boolean') next[key] = patch[key];
    }
    if (patch.difficulty === 'rookie' || patch.difficulty === 'veteran' || patch.difficulty === 'standard') {
      next.difficulty = patch.difficulty;
    }
  }
  try {
    rawSet(SETTINGS_KEY, JSON.stringify(next));
  } catch (err) {
    /* ignore */
  }
  return next;
}

// ---------------------------------------------------------------------------
// Save-data export / import — a JSON backup of every Neon Vault record.
// The game-over / settings screen can offer "copy save" for players who
// switch browsers. Import validates every field through the same
// cleaners the readers use, so a hand-edited blob cannot corrupt a
// table: bad fields are dropped, good fields apply.
// ---------------------------------------------------------------------------

/** Serialise all records into one JSON string (for copy/backup). */
export function exportSaveData() {
  try {
    const data = {
      version: 1,
      best: readBest(),
      scores: readScores(),
      muted: readMuted(),
      upgrades: readUpgrades(),
      vaultCoins: readVaultCoins(),
      lastMode: readLastMode(),
      relics: readRelics(),
      history: readHistory(),
      settings: readSettings(),
    };
    return JSON.stringify(data);
  } catch (err) {
    return null;
  }
}

/**
 * Import a save-data JSON string. Returns { ok, applied: string[] } —
 * `applied` lists the record names that were accepted. Unknown or
 * invalid fields are skipped, never applied, never thrown.
 */
export function importSaveData(json) {
  const applied = [];
  let data = null;
  try {
    data = JSON.parse(json);
  } catch (err) {
    return { ok: false, applied, reason: 'invalid-json' };
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, applied, reason: 'not-an-object' };
  }
  // Migrate old save shapes before applying anything (see config.js).
  try {
    data = migrateSaveData(data);
  } catch (err) { /* migration is best-effort */ }
  try {
    if (Number.isFinite(Number(data.best)) && Number(data.best) > 0) {
      saveBest(Number(data.best));
      applied.push('best');
    }
    if (data.scores && typeof data.scores === 'object') {
      const table = emptyScores();
      for (const mode of ['survival', 'chase', 'boss', 'total']) {
        const list = data.scores[mode];
        if (Array.isArray(list)) {
          table[mode] = list.map(cleanEntry).filter(Boolean)
            .sort((a, b) => b.score - a.score).slice(0, 10);
        }
      }
      writeScores(table);
      applied.push('scores');
    }
    if (typeof data.muted === 'boolean') {
      saveMuted(data.muted);
      applied.push('muted');
    }
    if (data.upgrades && typeof data.upgrades === 'object') {
      saveUpgrades(data.upgrades);
      applied.push('upgrades');
    }
    if (Number.isFinite(Number(data.vaultCoins)) && Number(data.vaultCoins) >= 0) {
      rawSet(VAULT_KEY, String(Math.floor(Number(data.vaultCoins))));
      applied.push('vaultCoins');
    }
    if (typeof data.lastMode === 'string' && MODES[data.lastMode]) {
      saveLastMode(data.lastMode);
      applied.push('lastMode');
    }
    if (Array.isArray(data.relics)) {
      const known = new Set(RELICS.map((r) => r.id));
      const clean = data.relics.filter((id) => typeof id === 'string' && known.has(id));
      rawSet(RELICS_KEY, JSON.stringify(clean));
      applied.push('relics');
    }
    if (Array.isArray(data.history)) {
      const clean = data.history
        .map((e) => {
          if (!e || typeof e !== 'object') return null;
          const score = Number(e.score);
          if (!Number.isFinite(score) || score < 0) return null;
          return {
            mode: MODES[e.mode] ? e.mode : 'survival',
            score: Math.floor(score),
            wave: Math.floor(Number(e.wave) || 0),
            coins: Math.floor(Number(e.coins) || 0),
            kills: Math.floor(Number(e.kills) || 0),
            date: typeof e.date === 'string' ? e.date : '',
          };
        })
        .filter(Boolean)
        .slice(0, 20);
      rawSet(HISTORY_KEY, JSON.stringify(clean));
      applied.push('history');
    }
    if (data.settings && typeof data.settings === 'object') {
      saveSettings(data.settings);
      applied.push('settings');
    }
  } catch (err) {
    return { ok: applied.length > 0, applied, reason: 'partial' };
  }
  return { ok: true, applied };
}

// ---------------------------------------------------------------------------
// Daily streak — consecutive calendar days with at least one finished
// run. Stored as { count, lastDate }. The game-over screen can show
// it ("3-day streak") as a soft retention hook; it never gates play.
// ---------------------------------------------------------------------------

const STREAK_KEY = 'neon-vault-streak';

/** Read the streak record (always a valid shape). */
export function readStreak() {
  const raw = rawGet(STREAK_KEY);
  if (raw === null) return { count: 0, lastDate: '' };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { count: 0, lastDate: '' };
    return {
      count: Number.isFinite(Number(parsed.count)) ? Math.max(0, Math.floor(Number(parsed.count))) : 0,
      lastDate: typeof parsed.lastDate === 'string' ? parsed.lastDate : '',
    };
  } catch (err) {
    return { count: 0, lastDate: '' };
  }
}

/**
 * Record a finished run on `dateISO` (defaults to today). Returns the
 * new streak: +1 when yesterday was the last date, 1 when the streak
 * lapsed, unchanged when today was already recorded.
 */
export function recordStreakDay(dateISO) {
  const today = dateISO || new Date().toISOString().slice(0, 10);
  const streak = readStreak();
  if (streak.lastDate === today) return streak;
  let count = 1;
  if (streak.lastDate) {
    try {
      const last = new Date(streak.lastDate + 'T00:00:00Z');
      const now = new Date(today + 'T00:00:00Z');
      const diffDays = Math.round((now - last) / 86400000);
      if (diffDays === 1) count = streak.count + 1;
    } catch (err) {
      count = 1;
    }
  }
  const next = { count, lastDate: today };
  try {
    rawSet(STREAK_KEY, JSON.stringify(next));
  } catch (err) { /* ignore */ }
  return next;
}

// ---------------------------------------------------------------------------
// Career totals — aggregates over the run history for the title screen's
// "career" line (total runs, total score, total coins, best run).
// ---------------------------------------------------------------------------

/** Sum the run history into career totals (zeros when unplayed). */
export function readCareerTotals() {
  const history = readHistory();
  const totals = { runs: 0, totalScore: 0, totalCoins: 0, totalKills: 0, bestRun: 0 };
  for (const run of history) {
    totals.runs += 1;
    totals.totalScore += run.score || 0;
    totals.totalCoins += run.coins || 0;
    totals.totalKills += run.kills || 0;
    if ((run.score || 0) > totals.bestRun) totals.bestRun = run.score;
  }
  return totals;
}
