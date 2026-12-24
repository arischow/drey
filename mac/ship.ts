// Checks drey, builds the Mac app, and puts it into /Applications. If any check fails, the installed app stays as it is.
// `pnpm ship` runs this. So does Claude Code whenever it finishes something, with --hook (see .claude/settings.json).
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cp, rename, rm } from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

const project = resolve(import.meta.dirname, '..');
const work = join(project, 'mac/build');
const built = join(work, 'Drey.app');
const installed = '/Applications/Drey.app';
const log = join(work, 'ship.log');
const hook = process.argv.includes('--hook');

/** Everything that the app or its checks are made from. */
const SOURCES = ['src', 'server', 'shared', 'test', 'mac', 'index.html', 'package.json', 'pnpm-lock.yaml', 'tsconfig.json', '*.config.ts', ':(exclude)*.md'];

const git = (...args: string[]) => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim();
/** Another working tree of the project is for trying something out, so what's in it is only checked. */
const mainTree = dirname(resolve(project, git('rev-parse', '--git-common-dir')));
const isCopy = project !== mainTree;

function plist(app: string, key: string) {
  try {
    return execFileSync('plutil', ['-extract', key, 'raw', join(app, 'Contents/Info.plist')], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return undefined;
  }
}

/** The installed app keeps the data it has, whichever folder this is run from. */
function dataFolder() {
  const current = plist(installed, 'DreyData');
  return process.env.DREY_DATA ? resolve(process.env.DREY_DATA) : current && existsSync(current) ? current : join(project, 'data');
}
const data = dataFolder();

/** Changes whenever something in the sources does. The app remembers the one it was built from. */
function fingerprint() {
  const hash = createHash('sha256').update(`${process.execPath}\0${data}\0`);
  for (const file of new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...SOURCES).split('\0').sort())) {
    // Git still lists files that were deleted but not committed yet.
    if (file && existsSync(join(project, file))) hash.update(`${file}\0`).update(readFileSync(join(project, file))).update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

/** What the last run found out, so that the same code isn't checked over and over. */
const resultFile = join(work, 'ship.json');
interface Result { fingerprint: string; passed: boolean }
function lastResult(): Result | undefined {
  try {
    return JSON.parse(readFileSync(resultFile, 'utf8'));
  } catch {
    return undefined;
  }
}

class Failed extends Error {}
const say = (text: string) => { if (!hook) console.log(text); };

const running = new Set<ChildProcess>();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    for (const child of running) child.kill();
    process.exit(1);
  });
}

/** Runs one step and keeps what it prints, which only matters if it fails. */
async function step(name: string, command: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  const start = performance.now();
  const child = spawn(command, args, {
    cwd: project, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000,
    env: { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter), ...env },
  });
  running.add(child);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { output += text; });
  const problem = await new Promise<string | undefined>((done) => {
    child.on('error', (error) => done(error.message));
    child.on('close', (code, signal) => done(code === 0 ? undefined : signal ? `It was stopped (${signal}). Steps have 5 minutes at most.` : `It ended with code ${code}.`));
  });
  running.delete(child);
  say(`${problem ? '✗' : '✓'} ${name} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
  if (problem) throw new Failed(`${name} failed. ${problem}\n\n${stripVTControlCharacters(output).trim()}`);
}

/** Runs steps at the same time. If several fail, all of them are worth knowing about. */
async function together(...steps: Promise<void>[]) {
  const failures = (await Promise.allSettled(steps)).flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  const unexpected = failures.find((f) => !(f instanceof Failed));
  if (unexpected) throw unexpected;
  if (failures.length) throw new Failed(failures.map((f) => f.message).join('\n\n———\n\n'));
}

async function buildAndCheck(now: string) {
  if (!existsSync(join(project, 'node_modules/.bin/playwright'))) throw new Error('The packages aren’t installed. Run “pnpm install” first.');
  const node = ['--disable-warning=ExperimentalWarning'];
  await together(
    step('Types', 'node_modules/.bin/tsc', ['--noEmit']),
    step('Unit tests', process.execPath, [...node, '--test', 'test/unit.test.ts']),
    step('Building the app', 'sh', ['mac/build.sh'], { DREY_DATA: data, DREY_FINGERPRINT: now }),
  );
  // These use the app that was just built, or the code inside it, so what gets installed is what was tested.
  const code = { DREY_CODE: join(built, 'Contents/Resources/app') };
  await together(
    step('Page tests', 'node_modules/.bin/playwright', ['test'], code),
    step('Mac app tests', 'swift', ['test', '--package-path', 'mac'], code),
    step('Using the finished app', process.execPath, ['mac/check.ts']),
  );
}

async function install() {
  const [next, old] = ['/Applications/.Drey-next.app', '/Applications/.Drey-old.app'];
  try {
    await rm(next, { recursive: true, force: true });
    await cp(built, next, { recursive: true, preserveTimestamps: true });
    // From here on it's only a matter of names, and there is always at least one whole copy.
    const replaces = existsSync(installed);
    if (replaces) {
      await rm(old, { recursive: true, force: true });
      await rename(installed, old);
    }
    try {
      await rename(next, installed);
    } catch (error) {
      if (replaces) await rename(old, installed);
      throw error;
    }
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    throw new Error(`All checks passed, but the app couldn’t be copied into Applications: ${message}${
      code === 'EPERM' || code === 'EACCES' ? '\nAllow your terminal in System Settings > Privacy & Security > App Management, then run “pnpm ship”.' : ''}`);
  }
  await rm(old, { recursive: true, force: true }).catch(() => undefined);
}

function isOpen() {
  try {
    return !!execFileSync('pgrep', ['-f', `^${installed}/Contents/MacOS/Drey`]).length;
  } catch {
    return false;
  }
}

/** Two runs at once would use the same folders and ports, also in another working tree. The lock goes away with this program, even if it crashes. */
async function takeTurns() {
  const folder = join(mainTree, 'mac/build');
  for (const needed of [folder, work]) mkdirSync(needed, { recursive: true });
  const lock = new DatabaseSync(join(folder, 'ship.lock'));
  for (let waiting = false; ; waiting = true) {
    try {
      lock.exec('BEGIN EXCLUSIVE');
      return lock;
    } catch (error) {
      if (!/locked/.test((error as Error).message)) throw error;
      if (!waiting) say('Waiting for another run to finish…');
      await sleep(500);
    }
  }
}

/** Returns what there is to tell, or nothing if there was nothing to do. */
async function ship(): Promise<string | undefined> {
  for (let round = 0; round < 3; round++) {
    const now = fingerprint();
    const last = lastResult();
    const known = last?.fingerprint === now ? last : undefined;
    if (isCopy ? known?.passed : plist(installed, 'DreyFingerprint') === now) return;
    // Trying again is up to whoever runs `pnpm ship`. Otherwise Claude Code could never finish.
    if (hook && known && !known.passed) return 'The checks of drey still fail, so the installed app wasn’t updated. Run “pnpm ship” to see why.';

    if (!known?.passed || plist(built, 'DreyFingerprint') !== now) {
      let failure: unknown;
      try {
        await buildAndCheck(now);
      } catch (error) {
        failure = error;
      }
      if (fingerprint() !== now) {
        say('Something changed in the meantime. Starting over…');
        continue;
      }
      if (!failure || failure instanceof Failed) writeFileSync(resultFile, JSON.stringify({ fingerprint: now, passed: !failure } satisfies Result));
      if (failure) throw failure;
    }
    if (isCopy) return 'All checks passed. Nothing was installed, because this is a separate working tree.';
    await install();
    return `All checks passed, and the new version is in Applications.${isOpen() ? ' Drey is still open with the version before it. You get the new one the next time you open it.' : ''}`;
  }
  return 'The code kept changing during the checks, so nothing was installed. Run “pnpm ship” once it’s done.';
}

/** Playwright reports every test it starts, which would hide the ones that matter. */
const readable = (output: string) => output.replace(/^\[\d+\/\d+\] .*\n/gm, '').replace(/\n{3,}/g, '\n\n');
/** Leaves out the middle of something long. What went wrong first is at the start, and the list of everything that did is at the end. */
const shorten = (output: string) => (output.length > 6000 ? `${output.slice(0, 4000)}\n\n[…] All of it is in ${log}\n\n${output.slice(-2000)}` : output);

const lock = await takeTurns();
try {
  const news = await ship();
  if (!hook) console.log(news ?? 'Nothing changed since the last time.');
  else if (news) console.log(JSON.stringify({ systemMessage: `drey: ${news}` }));
} catch (error) {
  if (!(error instanceof Failed)) {
    // Nothing that a change to the code would fix.
    const message = (error as Error).message;
    if (hook) console.log(JSON.stringify({ systemMessage: `drey: ${message}` }));
    else console.error(message);
    process.exitCode = hook ? 0 : 1;
  } else {
    const output = readable(error.message);
    writeFileSync(log, output);
    if (!hook) {
      console.error(`\n${output}\n\nNothing was installed.`);
      process.exitCode = 1;
    } else {
      const reason = `drey’s checks failed, so the app in Applications wasn’t updated. They run by themselves whenever you finish (mac/ship.ts).

- If your change caused this, fix it. The checks run again when you finish.
- If a test expects something that was changed on purpose, update the test.
- If it looks like a fluke, find out why before running “pnpm ship” again. Tests that fail now and then have found real bugs here.
- If you only stopped to ask something, or this isn’t about anything you changed, tell the user about the failure instead of fixing it.

${shorten(output)}`;
      console.log(JSON.stringify({ decision: 'block', reason }));
    }
  }
} finally {
  lock.close();
}
