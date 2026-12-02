// Ember Circuit — a make.fun best-racing-game entry.
//
// This program hands the entry in. The playable game lives in game/ next
// to this file (plain static files a desktop browser loads offline —
// game/index.html plus its ES modules, no library, no network), and the
// screenshots live in screenshots/. The program copies both into the
// directory the grader reads — /output, or MAKEFUN_OUTPUT_DIR when you run
// it on your own machine — and writes /output/dossier.json there with the
// vendored make.fun library, so the judge can score the entry.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// then serve the game with any static server pointed at out/game.

import {
  closeSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// The scorer's caps, taken from the bounty's gate.json. Only text_max_bytes
// shapes the dossier bytes; every other cap is a refusal — passing them
// along makes a local run fail exactly where the scorer would refuse the
// entry (more than 4 screenshots or one over 256 KiB; more than 993 files
// in game/ or 48 MiB of game files in all, or a path under game/ over
// 1000 bytes; game/ counts beside /output's own 1000-entry cap, with its
// screenshots/ and dossier.json).
function scorerCaps(): DossierCaps {
  return {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  };
}

const ENTRY_DIR = fileURLToPath(new URL('.', import.meta.url));
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

function isDirectory(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

function readEntries(path: string, shown: string, problems: string[]): import('node:fs').Dirent[] {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    problems.push(`dossier: ${shown} cannot be read`);
    return [];
  }
}

interface TreeEntry {
  rel: string;
  bytes: number;
  kind: 'file' | 'dir' | 'other';
}

// Every entry under game/, gathered depth-first: files with their sizes,
// directories, and anything else (a link or special file is a refusal).
function gatherTree(root: string, rel: string, out: TreeEntry[], problems: string[]): void {
  const shown = rel === '' ? 'game/' : `game/${rel}/`;
  for (const entry of readEntries(rel === '' ? root : join(root, rel), shown, problems)) {
    const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push({ rel: child, bytes: 0, kind: 'dir' });
      gatherTree(root, child, out, problems);
    } else if (entry.isFile()) {
      out.push({ rel: child, bytes: lstatSync(join(root, child)).size, kind: 'file' });
    } else {
      out.push({ rel: child, bytes: 0, kind: 'other' });
    }
  }
}

// Every refusal buildDossier would make of the game/ tree, as one line each:
// a cap (`dossier cap:`) naming the path over it and what was measured, or
// another rule a file breaks (`dossier:`). buildDossier itself stops at the
// first refusal it meets; this lists all of them so one run shows everything.
function checkGameTree(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const treeDir = join(dir, 'game');
  const maxEntries = caps.game_max_files ?? Infinity;
  const maxTreeBytes = caps.game_max_bytes ?? Infinity;
  const maxPathBytes = caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;
  if (!isDirectory(treeDir)) {
    problems.push('dossier: game/ is missing or not a directory (it holds the static game files, index.html at its root)');
    return problems;
  }
  const entries: TreeEntry[] = [];
  gatherTree(treeDir, '', entries, problems);
  const files = entries.filter((e) => e.kind === 'file');
  const directories = entries.filter((e) => e.kind === 'dir');
  for (const entry of entries) {
    if (entry.kind === 'other') {
      problems.push(`dossier: game/${entry.rel} is a symbolic link or special file (game/ holds plain files and directories only)`);
    }
  }
  const longPaths = entries
    .filter((e) => Buffer.byteLength(e.rel) > maxPathBytes)
    .map((e) => `dossier cap: game/${e.rel} is a path of ${formatCount(Buffer.byteLength(e.rel))} bytes (max ${formatCount(maxPathBytes)})`);
  problems.push(...longPaths.slice(0, 5));
  if (longPaths.length > 5) {
    problems.push(`dossier cap: ... and ${formatCount(longPaths.length - 5)} more paths under game/ over ${formatCount(maxPathBytes)} bytes`);
  }
  if (entries.length > maxEntries) {
    const perTop = new Map<string, number>();
    for (const entry of entries) {
      const top = entry.rel.split('/')[0]!;
      if (entry.rel.includes('/')) perTop.set(top, (perTop.get(top) ?? 0) + 1);
    }
    const busiest = [...perTop].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `game/${top}/ (${formatCount(count)})`);
    problems.push(`dossier cap: game/ has ${formatCount(entries.length)} files and directories (max ${formatCount(maxEntries)})${busiest.length > 0 ? `; the most in ${busiest.join(', ')}` : ''}`);
  }
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  if (totalBytes > maxTreeBytes) {
    const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `game/${f.rel} (${formatCount(f.bytes)} bytes)`);
    problems.push(`dossier cap: game/'s files come to ${formatCount(totalBytes)} bytes (max ${formatCount(maxTreeBytes)}); the largest: ${largest.join(', ')}`);
  }
  const index = files.find((f) => f.rel === 'index.html');
  if (directories.some((d) => d.rel === 'index.html')) {
    problems.push('dossier: game/index.html is a directory, not the page');
  } else if (index === undefined) {
    problems.push("dossier: game/index.html is missing (the page a browser opens, at game/'s root)");
  } else if (index.bytes > INDEX_HTML_MAX_BYTES) {
    problems.push(`dossier cap: game/index.html is ${formatCount(index.bytes)} bytes (max ${formatCount(INDEX_HTML_MAX_BYTES)})`);
  }
  return problems;
}

// The screenshots/ checks, in the order buildDossier reads them: plain files
// whose names do not start with '.', in name order, as the dossier reads them.
function checkShots(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) {
    problems.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
    return problems;
  }
  const names = readEntries(shotsDir, 'screenshots/', problems)
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  if (names.length === 0) problems.push('dossier: screenshots/ holds no image (the first by name is the cover)');
  if (names.length > maxShots) {
    problems.push(`dossier cap: screenshots/ has ${formatCount(names.length)} files (max ${formatCount(maxShots)}): ${names.join(', ')}`);
  }
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const name of names) {
    const path = join(shotsDir, name);
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
      problems.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    }
    const bytes = lstatSync(path).size;
    if (bytes > maxShotBytes) {
      problems.push(`dossier cap: screenshots/${name} is ${formatCount(bytes)} bytes (max ${formatCount(maxShotBytes)})`);
    }
    const head = Buffer.alloc(8);
    const fd = openSync(path, 'r');
    try {
      readSync(fd, head, 0, 8, 0);
    } finally {
      closeSync(fd);
    }
    if (!head.equals(pngMagic) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
      problems.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
    }
  }
  return problems;
}

// What main.ts prints on stderr when buildDossier refuses: every refusal the
// checks above find, then buildDossier's own words for the first it met.
function refusalReport(dir: string, caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = [...checkGameTree(dir, caps), ...checkShots(dir, caps)];
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still
    // name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${formatCount(found.length)} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}

// Count the plain files under a directory, any depth, for the hand-in log.
function countFiles(root: string): number {
  let total = 0;
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) stack.push(join(dir, entry.name));
      else if (entry.isFile()) total += 1;
    }
  }
  return total;
}

// The hand-in itself: refuse early when the inputs are not there, copy the
// game and the screenshots, then write the dossier the judge reads.
function handIn(): number {
  const caps = scorerCaps();
  const gameDir = join(ENTRY_DIR, 'game');
  if (!isDirectory(gameDir)) {
    console.error('main.ts: game/ is missing — nothing to hand in.');
    return 1;
  }
  if (!existsSync(join(gameDir, 'index.html'))) {
    console.error('main.ts: game/index.html is missing — the grader needs the page at the game root.');
    return 1;
  }
  mkdirSync(OUTPUT_DIR, { recursive: true });
  cpSync(gameDir, join(OUTPUT_DIR, 'game'), { recursive: true });
  const gameFiles = countFiles(join(OUTPUT_DIR, 'game'));
  mkdirSync(join(OUTPUT_DIR, 'screenshots'), { recursive: true });
  const shotsDir = join(ENTRY_DIR, 'screenshots');
  let shotFiles = 0;
  if (existsSync(shotsDir)) {
    cpSync(shotsDir, join(OUTPUT_DIR, 'screenshots'), { recursive: true });
    shotFiles = countFiles(join(OUTPUT_DIR, 'screenshots'));
  }
  console.log(`Ember Circuit: copied ${gameFiles} game files and ${shotFiles} screenshots to ${OUTPUT_DIR}.`);
  try {
    writeFileSync(join(OUTPUT_DIR, 'dossier.json'), buildDossier(OUTPUT_DIR, caps));
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    // The grader keeps a run's output, so a local run is where you read
    // this: every refusal, each path with the cap it is over.
    console.error(refusalReport(OUTPUT_DIR, caps, err));
    return 1;
  }
  console.log(`Ember Circuit: dossier.json written to ${OUTPUT_DIR}.`);
  return 0;
}

process.exitCode = handIn();
