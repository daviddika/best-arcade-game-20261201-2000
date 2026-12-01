// serve.ts — a tiny static file server for locally playtesting NEON VAULT ARCADE.
//
//   node --experimental-strip-types serve.ts [--port 8080] [--root ./game]
//
// Serves the repo's game/ directory at http://localhost:8080 (the game root
// is game/index.html). Standard library only: node:http, node:fs, node:path,
// node:url. No dependencies, no network calls, no directory listings —
// a request for a directory gets index.html when one exists there, and a
// 404 otherwise. Paths are resolved inside the served root, so a request
// cannot climb out of game/ with ".." segments or encoded separators.
//
// This server is a development convenience only. The entry itself is static
// files; the scorer loads game/index.html directly, and nothing in the game
// depends on this server existing.

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// Configuration.
// ---------------------------------------------------------------------------

const DEFAULT_PORT = 8080;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_ROOT = 'game';

/** MIME types for the file kinds the game serves. Anything else is refused
 *  rather than guessed, so a stray file never leaks with a wrong type. */
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/** Parse --port, --host, --root and --help out of argv. Unknown flags are an error. */
function parseArgs(argv: string[]): { port: number; host: string; root: string; help: boolean } {
  let port = DEFAULT_PORT;
  let host = DEFAULT_HOST;
  let root = DEFAULT_ROOT;
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--host') {
      if (argv[i + 1] === undefined) throw new Error('--host needs an address');
      host = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length);
    } else if (arg === '--port') {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value < 1 || value > 65535) {
        throw new Error(`--port needs a port number 1-65535 (got ${argv[i + 1] ?? '(nothing)'})`);
      }
      port = value;
      i += 1;
    } else if (arg.startsWith('--port=')) {
      const value = Number(arg.slice('--port='.length));
      if (!Number.isInteger(value) || value < 1 || value > 65535) {
        throw new Error(`--port needs a port number 1-65535 (got ${arg})`);
      }
      port = value;
    } else if (arg === '--root') {
      if (argv[i + 1] === undefined) throw new Error('--root needs a directory');
      root = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--root=')) {
      root = arg.slice('--root='.length);
    } else {
      throw new Error(`unknown argument: ${arg} (see --help)`);
    }
  }
  return { port, host, root, help };
}

function usage(): string {
  return [
    'serve.ts — serve the Neon Vault Arcade game/ directory for local playtesting.',
    '',
    'Usage:',
    '  node --experimental-strip-types serve.ts [--port 8080] [--host 127.0.0.1] [--root ./game]',
    '',
    'Options:',
    '  --port N    listen on port N (default 8080)',
    '  --host ADDR listen on ADDR (default 127.0.0.1 — local only; pass 0.0.0.0',
    '              only if you mean to expose the game on your network)',
    '  --root DIR  serve DIR instead of ./game (relative to the repo root)',
    '  --help      show this text and exit',
    '',
    'Then open http://localhost:8080/ in a browser. The game runs offline;',
    'this server only hands it files.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Request handling.
// ---------------------------------------------------------------------------

/**
 * Resolve a request path to a file inside `rootDir`, or null when the path
 * escapes the root, names a directory without an index, or does not exist.
 * Percent-decoding happens once, before any check, so %2e%2e cannot smuggle
 * a ".." past the containment test.
 */
function resolveFile(rootDir: string, requestPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }
  const cleaned = normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const candidate = resolve(rootDir, `.${sep}${cleaned}`);
  if (candidate !== rootDir && !candidate.startsWith(rootDir + sep)) return null;
  if (!existsSync(candidate)) return null;
  const info = statSync(candidate);
  if (info.isDirectory()) {
    const index = join(candidate, 'index.html');
    return existsSync(index) && statSync(index).isFile() ? index : null;
  }
  return info.isFile() ? candidate : null;
}

function main(): void {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    console.log(usage());
    return;
  }

  const repoRoot = dirname(fileURLToPath(import.meta.url));
  const rootDir = resolve(repoRoot, args.root);
  if (!existsSync(rootDir) || !statSync(rootDir).isDirectory()) {
    console.error(`ERROR: nothing to serve — ${rootDir} is not a directory.`);
    console.error('Run serve.ts from the repo root, or pass --root to a game directory.');
    process.exitCode = 1;
    return;
  }
  const indexPath = join(rootDir, 'index.html');
  if (!existsSync(indexPath)) {
    console.error(`WARNING: ${indexPath} does not exist — the game root will 404 until it does.`);
  }

  const server = createServer((req, res) => {
    const started = Date.now();
    const url = new URL(req.url ?? '/', 'http://localhost');
    const log = (status: number, bytes: number): void => {
      const ms = Date.now() - started;
      console.log(`${new Date().toISOString()} ${req.method ?? 'GET'} ${url.pathname} -> ${status} (${bytes} B, ${ms} ms)`);
    };
    const file = resolveFile(rootDir, url.pathname);
    if (file === null) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('404 — no such file (directory listings are disabled)\n');
      log(404, 0);
      return;
    }
    const type = MIME_TYPES[extname(file).toLowerCase()];
    if (type === undefined) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('403 — file type is not served\n');
      log(403, 0);
      return;
    }
    let body: Buffer;
    try {
      body = readFileSync(file);
    } catch {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('500 — could not read the file\n');
      log(500, 0);
      return;
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': body.length,
      // The game is fully local; never let a stale copy hide a fresh edit
      // during playtesting.
      'cache-control': 'no-store',
    });
    // HEAD answers with headers only (handy for checking a file exists
    // without downloading it); anything else gets the body.
    if (req.method === 'HEAD') {
      res.end();
    } else {
      res.end(body);
    }
    log(200, body.length);
  });

  server.on('error', (error) => {
    console.error(`ERROR: could not listen on port ${args.port}: ${error.message}`);
    process.exitCode = 1;
  });

  server.listen(args.port, args.host, () => {
    console.log(`Neon Vault Arcade — serving ${rootDir}`);
    console.log(`Open http://${args.host === '0.0.0.0' ? 'localhost' : args.host}:${args.port}/ to play.`);
    console.log('Press Ctrl+C to stop.');
  });
}

main();
