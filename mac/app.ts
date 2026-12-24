// Which Mac app belongs to this folder and branch, and how it's built. ship.ts, try.ts and check.ts use this.
//
//   node mac/app.ts     builds it, without checking, installing or opening it
//
// Only main, in the main folder, is the app in /Applications with your real cards. Any other branch or working tree gets an app
// of its own, with its own name, data, port and log, so that all of them can be open at the same time.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

export const installed = '/Applications/Drey.app';

export interface MacApp {
  /** Where it's built. */
  path: string;
  name: string;
  /** What macOS knows it by. The settings and the browser's data of an app are kept under this. */
  id: string;
  data: string;
  /** The app in /Applications doesn't have these. It uses the ones in Server.swift. */
  trial?: { port: number; log: string };
}

const git = (folder: string, ...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
/** The working tree that a folder is in. */
export const treeOf = (folder: string) => git(folder, 'rev-parse', '--show-toplevel');
/** The one that all others belong to. */
export const mainTreeOf = (project: string) => dirname(resolve(project, git(project, 'rev-parse', '--git-common-dir')));
const branchOf = (project: string) => git(project, 'branch', '--show-current');

export function plist(app: string, key: string) {
  try {
    return execFileSync('plutil', ['-extract', key, 'raw', join(app, 'Contents/Info.plist')], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return undefined;
  }
}

/** The installed app keeps the data it has. */
function realApp(project: string): MacApp {
  const current = plist(installed, 'DreyData');
  const data = process.env.DREY_DATA ? resolve(process.env.DREY_DATA) : current && existsSync(current) ? current : join(project, 'data');
  return { path: join(project, 'mac/build/Drey.app'), name: 'Drey', id: 'local.drey', data };
}

/** An app for trying out what's in this folder. Everything it has is in one folder, which goes away together with the working tree. */
export function trialApp(project: string): MacApp & Required<Pick<MacApp, 'trial'>> {
  // Claude Code puts “worktree-” in front of the names of its branches.
  const name = (branchOf(project) || basename(project)).replace(/^worktree-/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 40);
  const folder = join(project, 'mac/build/try', name);
  const hash = createHash('sha256').update(folder).digest();
  return {
    path: join(folder, `Drey ${name}.app`), name: `Drey ${name}`, id: `local.drey.try.${hash.toString('hex').slice(0, 8)}`, data: join(folder, 'data'),
    // Always the same one, because the page's own storage belongs to it. The ports below 4500 are for drey itself and the tests.
    trial: { port: 4500 + hash.readUInt16BE() % 400, log: join(folder, 'drey.log') },
  };
}

export const appOf = (project: string): MacApp =>
  (project === mainTreeOf(project) && branchOf(project) === 'main' ? realApp(project) : trialApp(project));

/** Everything that the app or its checks are made from. */
const SOURCES = ['src', 'server', 'shared', 'test', 'mac', 'index.html', 'package.json', 'pnpm-lock.yaml', 'tsconfig.json', '*.config.ts', ':(exclude)*.md'];

/** Changes whenever something in the sources does. The app remembers the one it was built from. */
export function fingerprint(project: string, app: MacApp) {
  const hash = createHash('sha256').update(`${process.execPath}\0${JSON.stringify(app)}\0`);
  for (const file of new Set(git(project, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...SOURCES).split('\0').sort())) {
    // Git still lists files that were deleted but not committed yet.
    if (file && existsSync(join(project, file))) hash.update(`${file}\0`).update(readFileSync(join(project, file))).update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

/** Waits until no other program has this lock. It goes away with this program, even if it crashes. */
export async function takeTurns(file: string, onWait?: () => void) {
  mkdirSync(dirname(file), { recursive: true });
  const lock = new DatabaseSync(file);
  for (let waiting = false; ; waiting = true) {
    try {
      lock.exec('BEGIN EXCLUSIVE');
      return lock;
    } catch (error) {
      if (!/locked/.test((error as Error).message)) throw error;
      if (!waiting) onWait?.();
      await sleep(200);
    }
  }
}

/** Runs something that only matters to people if it fails. */
async function quietly(project: string, command: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  const child = spawn(command, args, {
    cwd: project, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter), ...env },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { output += text; });
  const code = await new Promise((done, failed) => child.on('error', failed).on('close', done));
  if (code !== 0) throw new Error(`“${[command, ...args].join(' ')}” failed.\n\n${stripVTControlCharacters(output).trim()}`);
}

/** A new working tree doesn't have the packages yet. */
export async function installPackages(project: string) {
  if (!existsSync(join(project, 'node_modules/.bin/playwright'))) await quietly(project, 'pnpm', ['install', '--frozen-lockfile']);
}

/** Builds the app, unless the one that's there is the same and that's good enough. */
export async function build(project: string, app: MacApp, { always = false } = {}) {
  const lock = await takeTurns(join(project, 'mac/build/build.lock'));
  try {
    const now = fingerprint(project, app);
    if (!always && plist(app.path, 'DreyFingerprint') === now) return;
    await installPackages(project);
    await quietly(project, 'sh', ['mac/build.sh'], {
      DREY_APP: app.path, DREY_NAME: app.name, DREY_ID: app.id, DREY_DATA: app.data, DREY_FINGERPRINT: now,
      DREY_PORT: String(app.trial?.port ?? ''), DREY_LOG: app.trial?.log ?? '', DREY_ICON: app.trial ? 'trial' : 'Drey',
    });
  } finally {
    lock.close();
  }
}

if (import.meta.main) {
  const project = resolve(import.meta.dirname, '..');
  const app = appOf(project);
  try {
    await build(project, app, { always: true });
    console.log(`Built ${app.path}`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
