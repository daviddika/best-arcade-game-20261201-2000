// main.ts — hand-in program for the NEON VAULT ARCADE make.fun entry.
//
// Run it from the repository root with Node 22+:
//
//   node --experimental-strip-types main.ts
//
// What it does, in order:
//   1. Works out where it lives (the repo root) and where the hand-in goes
//      (MAKEFUN_OUTPUT_DIR, or /output when that is unset).
//   2. Copies the playable game (game/) and the staged screenshots
//      (screenshots/) from beside this file into the output directory.
//   3. Runs a pre-flight check over the copies (index.html present and
//      under 1 MiB, screenshots PNG/JPEG and under the per-image cap,
//      game/ under the file and byte caps) and reports problems plainly.
//   4. Asks vendor/makefun-game.ts to build the entry dossier from the
//      output directory and writes it as dossier.json next to the copies.
//
// The scorer runs this same file, byte for byte, on what is handed in, and
// requires dossier.json to equal what buildDossier writes from game/ and
// screenshots/ — so this program never edits a game file or a screenshot on
// the way through; it copies them exactly and lets the vendor code describe
// them.
//
// NOTE ON vendor/: the vendor/makefun-game.ts module is NOT written by the
// builders and is NOT copied in by this program. It is placed here by the
// coordinator from the fresh make.fun kit, unchanged, before this program
// runs. If it is missing, this program fails loudly instead of guessing.
//
// Standard library only: node:fs, node:path, node:url. No network, no
// spending, no signatures — this program only reads the repo and writes
// the output directory.

import { createHash } from 'node:crypto';
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

// ---------------------------------------------------------------------------
// Caps — the same numbers the bounty's gate.json hands the scorer. Passing
// them here makes this program fail in exactly the places the scorer would,
// instead of handing in something the scorer then refuses.
// ---------------------------------------------------------------------------

const DOSSIER_CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
} as const;

// The output directory when MAKEFUN_OUTPUT_DIR is not set. The scorer sets
// the variable; the /output default is what a local hand-in run uses.
const DEFAULT_OUTPUT_DIR = '/output';

// ---------------------------------------------------------------------------
// Small helpers.
// ---------------------------------------------------------------------------

/** The directory this file lives in — the repository root. */
function repoRoot(): string {
  return dirname(fileURLToPath(import.meta.url));
}

/** Where the hand-in goes: the environment's choice, or the default. */
function outputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) return resolve(fromEnv.trim());
  return DEFAULT_OUTPUT_DIR;
}

/**
 * Copy a directory tree exactly: files byte for byte, subdirectories
 * recursed, symlinks refused (a symlink inside game/ would be refused by
 * the dossier builder anyway, so fail here with a plain message instead).
 */function copyTree(source: string, target: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const entries = readdirSync(source, { withFileTypes: true });
  mkdirSync(target, { recursive: true });
  for (const entry of entries) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`refusing to copy symbolic link: ${from}`);
    }
    if (entry.isDirectory()) {
      const sub = copyTree(from, to);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      cpSync(from, to);
      files += 1;
      bytes += statSync(from).size;
    } else {
      throw new Error(`refusing to copy special file: ${from}`);
    }
  }
  return { files, bytes };
}

/** Count files (recursively) and total bytes under a directory, for reports. */
function tallyDir(dir: string): { files: number; bytes: number } {
  if (!existsSync(dir)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile()) {
        files += 1;
        bytes += statSync(p).size;
      }
    }
  };
  walk(dir);
  return { files, bytes };
}

/**
 * Verify a copy: every file under `source` must exist under `target` with
 * the same SHA-256. Returns the mismatches (missing, extra, or different
 * bytes) as human-readable lines; an empty list means an exact copy. This
 * guards the copy operation itself (a silent truncation or I/O error would
 * otherwise hand in a corrupt entry), and main() runs it again after the
 * dossier build, so the final hand-in state — the files the dossier was
 * built from — is verified, not just the moment right after copying.
 */
function verifyCopies(source: string, target: string): string[] {
  const problems: string[] = [];
  const digest = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
  const walk = (srcDir: string, dstDir: string, rel: string): void => {
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
      const src = join(srcDir, entry.name);
      const dst = join(dstDir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!existsSync(dst) || !statSync(dst).isDirectory()) {
          problems.push(`missing directory in copy: ${relPath}`);
        } else {
          walk(src, dst, relPath);
        }
      } else if (entry.isFile()) {
        if (!existsSync(dst)) {
          problems.push(`missing file in copy: ${relPath}`);
        } else if (digest(src) !== digest(dst)) {
          problems.push(`bytes differ after copy: ${relPath}`);
        }
      }
    }
  };
  if (!existsSync(target)) {
    problems.push(`copy target is missing: ${target}`);
    return problems;
  }
  walk(source, target, '');
  return problems;
}

/** Human-readable byte count for the summary lines. */
function prettyBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

// ---------------------------------------------------------------------------
// Pre-flight checks.
//
// buildDossier is the authority on whether an entry is acceptable, and it
// refuses with a DossierError when it is not. These checks run first, while
// the entry is still cheap to fix, and report the same problems in plain
// language: a missing index.html, a screenshot that is not a PNG/JPEG, an
// image over the per-image cap, or a game/ tree already past the file or
// byte caps. They only warn — the dossier build below still decides.
// ---------------------------------------------------------------------------

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

function hasMagic(bytes: Buffer, magic: number[]): boolean {
  if (bytes.length < magic.length) return false;
  for (let i = 0; i < magic.length; i += 1) {
    if (bytes[i] !== magic[i]) return false;
  }
  return true;
}

function preflightChecks(outDir: string): string[] {
  const problems: string[] = [];
  const gameDir = join(outDir, 'game');
  const shotsDir = join(outDir, 'screenshots');

  const indexPath = join(gameDir, 'index.html');
  if (!existsSync(indexPath)) {
    problems.push('game/index.html is missing (the dossier builder requires it).');
  } else {
    const size = statSync(indexPath).size;
    if (size > 1024 * 1024) problems.push(`game/index.html is ${prettyBytes(size)} — over the 1 MiB limit.`);
  }

  const game = tallyDir(gameDir);
  if (game.files > DOSSIER_CAPS.game_max_files) {
    problems.push(`game/ holds ${game.files} entries — over the ${DOSSIER_CAPS.game_max_files} cap.`);
  }
  if (game.bytes > DOSSIER_CAPS.game_max_bytes) {
    problems.push(`game/ totals ${prettyBytes(game.bytes)} — over the ${prettyBytes(DOSSIER_CAPS.game_max_bytes)} cap.`);
  }

  if (!existsSync(shotsDir)) {
    problems.push('screenshots/ is missing — the dossier builder requires at least one image.');
  } else {
    const names = readdirSync(shotsDir).filter((n) => statSync(join(shotsDir, n)).isFile()).sort();
    if (names.length === 0) problems.push('screenshots/ holds no images.');
    if (names.length > DOSSIER_CAPS.screenshots.max) {
      problems.push(`screenshots/ holds ${names.length} images — over the ${DOSSIER_CAPS.screenshots.max} cap.`);
    }
    for (const name of names) {
      const p = join(shotsDir, name);
      const size = statSync(p).size;
      if (size > DOSSIER_CAPS.screenshots.max_bytes) {
        problems.push(`${name} is ${prettyBytes(size)} — over the ${prettyBytes(DOSSIER_CAPS.screenshots.max_bytes)} per-image cap.`);
      }
      const head = new Uint8Array(8);
      const fd = openSync(p, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      const bytes = Buffer.from(head);
      if (!hasMagic(bytes, PNG_MAGIC) && !hasMagic(bytes, JPEG_MAGIC)) {
        problems.push(`${name} is neither PNG nor JPEG (the dossier builder only accepts those).`);
      }
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Refusal reporting.
//
// buildDossier throws one DossierError per refusal, and its `limit` names
// the cap that refused when a cap did. A single line is not enough to act
// on, so reportDossierRefusal prints everything the error carries plus a
// diagnostic snapshot of the output directory: what the caps are, what the
// directory actually holds, and which cap the numbers point at. The goal is
// that whoever reads the output can fix the entry without re-running the
// scorer to learn the same thing again.
// ---------------------------------------------------------------------------

function reportDossierRefusal(error: unknown, outDir: string): void {
  const lines: string[] = [];
  lines.push('');
  lines.push('DOSSIER REFUSED — the entry was not handed in.');
  lines.push('------------------------------------------------------------');
  if (error instanceof DossierError) {
    lines.push(`reason : ${error.message}`);
    lines.push(`limit  : ${error.limit === null ? '(no cap — the input itself is at fault)' : error.limit}`);
  } else if (error instanceof Error) {
    lines.push(`reason : ${error.message}`);
    lines.push('limit  : (not a DossierError — something else failed while building the dossier)');
  } else {
    lines.push(`reason : ${String(error)}`);
    lines.push('limit  : (unknown error shape)');
  }
  lines.push('');
  lines.push('Caps handed to buildDossier (from the bounty gate):');
  lines.push(`  text_max_bytes      : ${DOSSIER_CAPS.text_max_bytes}`);
  lines.push(`  screenshots.max     : ${DOSSIER_CAPS.screenshots.max}`);
  lines.push(`  screenshots.max_bytes: ${DOSSIER_CAPS.screenshots.max_bytes}`);
  lines.push(`  game_max_files      : ${DOSSIER_CAPS.game_max_files}`);
  lines.push(`  game_max_bytes      : ${DOSSIER_CAPS.game_max_bytes}`);
  lines.push(`  game_path_max_bytes : ${DOSSIER_CAPS.game_path_max_bytes}`);
  lines.push('');
  lines.push(`What the output directory (${outDir}) actually holds:`);
  const gameDir = join(outDir, 'game');
  const shotsDir = join(outDir, 'screenshots');
  const game = tallyDir(gameDir);
  const shots = tallyDir(shotsDir);
  lines.push(`  game/        : ${game.files} files, ${prettyBytes(game.bytes)}${existsSync(join(gameDir, 'index.html')) ? ', index.html present' : ', index.html MISSING'}`);
  lines.push(`  screenshots/ : ${shots.files} files, ${prettyBytes(shots.bytes)}${existsSync(shotsDir) ? '' : ' (directory missing)'}`);
  if (existsSync(shotsDir)) {
    for (const name of readdirSync(shotsDir).sort()) {
      const p = join(shotsDir, name);
      if (statSync(p).isFile()) {
        const size = statSync(p).size;
        const over = size > DOSSIER_CAPS.screenshots.max_bytes ? '  <-- OVER the per-image cap' : '';
        lines.push(`    - ${name}: ${prettyBytes(size)}${over}`);
      }
    }
  }
  lines.push('');
  lines.push('Likely fixes, by limit:');
  lines.push('  text_max_bytes        — shrink the game sources (the dossier text is capped);');
  lines.push('  screenshots.max       — keep at most 4 images in screenshots/;');
  lines.push('  screenshots.max_bytes — re-export the oversized image under 256 KiB;');
  lines.push('  game_max_files        — fewer than 993 entries under game/ (files + dirs);');
  lines.push('  game_max_bytes        — game/ must stay under 48 MiB in total;');
  lines.push('  game_path_max_bytes   — shorten a path under game/ to under 1000 bytes;');
  lines.push('  (no cap)              — game/index.html missing/oversized, a symlink or');
  lines.push('                          special file under game/, or no image in screenshots/.');
  lines.push('------------------------------------------------------------');
  for (const line of lines) console.error(line);
}

// ---------------------------------------------------------------------------
// Main flow.
// ---------------------------------------------------------------------------

/** Command-line flags for this program. Only --check-only and --help exist:
 *  --check-only copies, verifies and pre-flights, but does not build or
 *  write dossier.json (useful for a builder checking their slice locally);
 *  --help prints usage and exits 0. Anything else is an error. */
function parseMainArgs(argv: string[]): { checkOnly: boolean; help: boolean } {
  let checkOnly = false;
  let help = false;
  for (const arg of argv) {
    if (arg === '--check-only') checkOnly = true;
    else if (arg === '--help' || arg === '-h') help = true;
    else throw new Error(`unknown argument: ${arg} (see --help)`);
  }
  return { checkOnly, help };
}

function mainUsage(): string {
  return [
    'main.ts — hand in the Neon Vault Arcade make.fun entry.',
    '',
    'Usage:',
    '  node --experimental-strip-types main.ts [--check-only]',
    '',
    'Environment:',
    '  MAKEFUN_OUTPUT_DIR  where the hand-in goes (default /output)',
    '',
    'Options:',
    '  --check-only  copy, verify and pre-flight, but do not build dossier.json',
    '  --help        show this text and exit',
  ].join('\n');
}

function main(): number {
  let args: { checkOnly: boolean; help: boolean };
  try {
    args = parseMainArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(mainUsage());
    return 2;
  }
  if (args.help) {
    console.log(mainUsage());
    return 0;
  }

  const root = repoRoot();
  const out = outputDir();
  console.log(`Neon Vault Arcade — handing in from ${root}`);
  console.log(`Output directory: ${out}`);

  const gameSrc = join(root, 'game');
  const shotsSrc = join(root, 'screenshots');
  if (!existsSync(gameSrc) || !statSync(gameSrc).isDirectory()) {
    console.error(`ERROR: no game/ directory beside main.ts (looked for ${gameSrc}).`);
    console.error('The entry cannot be handed in without the playable game.');
    return 1;
  }

  mkdirSync(out, { recursive: true });

  // Copy the game exactly. Screenshots are copied when present; when they
  // are not (yet) beside main.ts the coordinator is expected to add them
  // before the scorer runs, and buildDossier will refuse an entry with no
  // images — so warn here rather than silently handing in a imageless entry.
  const gameCopied = copyTree(gameSrc, join(out, 'game'));
  console.log(`Copied game/: ${gameCopied.files} files, ${prettyBytes(gameCopied.bytes)}.`);
  if (existsSync(shotsSrc) && statSync(shotsSrc).isDirectory()) {
    const shotsCopied = copyTree(shotsSrc, join(out, 'screenshots'));
    console.log(`Copied screenshots/: ${shotsCopied.files} files, ${prettyBytes(shotsCopied.bytes)}.`);
  } else {
    console.error(`WARNING: no screenshots/ directory beside main.ts (looked for ${shotsSrc}).`);
    console.error('Continuing — buildDossier will refuse the entry if no images are present.');
  }

  // Verify the copies are byte-for-byte the repo before anything else
  // reads them: a silent copy error would be a rejected entry.
  const copyProblems = verifyCopies(gameSrc, join(out, 'game'));
  if (existsSync(shotsSrc) && statSync(shotsSrc).isDirectory()) {
    copyProblems.push(...verifyCopies(shotsSrc, join(out, 'screenshots')));
  }
  if (copyProblems.length > 0) {
    for (const problem of copyProblems) console.error(`COPY MISMATCH: ${problem}`);
    return 1;
  }
  console.log('Verified: the copies match the repo byte for byte.');

  // Pre-flight: report fixable problems in plain language before the
  // dossier builder has its say. These are warnings, not a verdict.
  const preflight = preflightChecks(out);
  for (const problem of preflight) console.error(`PRE-FLIGHT: ${problem}`);
  if (preflight.length > 0) {
    console.error('Continuing to the dossier build — buildDossier still decides.');
  }

  if (args.checkOnly) {
    console.log('CHECK-ONLY: copies verified and pre-flight done; dossier.json not built.');
    return 0;
  }

  let dossier: Uint8Array | string;
  try {
    dossier = buildDossier(out, DOSSIER_CAPS);
  } catch (error) {
    reportDossierRefusal(error, out);
    return 1;
  }

  const dossierPath = join(out, 'dossier.json');
  // Re-verify the copies now that the dossier is built: the dossier
  // describes exactly these files, so they must still match the repo.
  const finalCheck = verifyCopies(gameSrc, join(out, 'game'));
  if (existsSync(shotsSrc) && statSync(shotsSrc).isDirectory()) {
    finalCheck.push(...verifyCopies(shotsSrc, join(out, 'screenshots')));
  }
  if (finalCheck.length > 0) {
    for (const problem of finalCheck) console.error(`COPY MISMATCH: ${problem}`);
    console.error('The dossier was built from files that no longer match the repo — not writing it.');
    return 1;
  }
  writeFileSync(dossierPath, dossier);
  const dossierBytes = statSync(dossierPath).size;
  console.log(`Wrote dossier.json: ${prettyBytes(dossierBytes)}.`);
  console.log('Hand-in complete: game/, screenshots/ and dossier.json are in the output directory.');
  return 0;
}

process.exitCode = main();
