// Checks drey, builds the Mac app, and puts it into /Applications. If any check fails, the installed app stays as it is.
// Only main gets installed. On other branches and in other working trees, this checks the app that `pnpm try` opens.
// `pnpm ship` runs this. So does Claude Code whenever it finishes something, with --hook (see .claude/settings.json).
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cp, rename, rm } from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { stripVTControlCharacters } from 'node:util';
import { appOf, fingerprint, installed, installPackages, mainTreeOf, plist, takeTurns, treeOf } from './app.ts';

const project = resolve(import.meta.dirname, '..');
const work = join(project, 'mac/build');
const app = appOf(project);
const log = join(work, 'ship.log');
const hook = process.argv.includes('--hook');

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

async function buildAndCheck() {
  await installPackages(project);
  const node = ['--disable-warning=ExperimentalWarning'];
  await together(
    step('Types', 'node_modules/.bin/tsc', ['--noEmit']),
    step('Unit tests', process.execPath, [...node, '--test', 'test/unit.test.ts']),
    step('Building the app', process.execPath, [...node, 'mac/app.ts']),
  );
  // These use the app that was just built, or the code inside it, so what gets installed is what was tested.
  const code = { DREY_CODE: join(app.path, 'Contents/Resources/app') };
  await together(
    step('Page tests', 'node_modules/.bin/playwright', ['test'], code),
    step('Mac app tests', 'swift', ['test', '--package-path', 'mac'], code),
    step('Using the finished app', process.execPath, [...node, 'mac/check.ts']),
  );
}

async function install() {
  const [next, old] = ['/Applications/.Drey-next.app', '/Applications/.Drey-old.app'];
  try {
    await rm(next, { recursive: true, force: true });
    await cp(app.path, next, { recursive: true, preserveTimestamps: true });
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

/** Returns what there is to tell, or nothing if there was nothing to do. */
async function ship(): Promise<string | undefined> {
  for (let round = 0; round < 3; round++) {
    const now = fingerprint(project, app);
    const last = lastResult();
    const known = last?.fingerprint === now ? last : undefined;
    if (app.trial ? known?.passed : plist(installed, 'DreyFingerprint') === now) return;
    // Trying again is up to whoever runs `pnpm ship`. Otherwise Claude Code could never finish.
    if (hook && known && !known.passed) return `The checks of ${app.name} still fail${app.trial ? '' : ', so the installed app wasn’t updated'}. Run “pnpm ship” to see why.`;

    if (!known?.passed || plist(app.path, 'DreyFingerprint') !== now) {
      let failure: unknown;
      try {
        await buildAndCheck();
      } catch (error) {
        failure = error;
      }
      if (fingerprint(project, app) !== now) {
        say('Something changed in the meantime. Starting over…');
        continue;
      }
      if (!failure || failure instanceof Failed) writeFileSync(resultFile, JSON.stringify({ fingerprint: now, passed: !failure } satisfies Result));
      if (failure) throw failure;
    }
    if (app.trial) return `All checks of ${app.name} passed. Nothing was installed, because this isn’t main. “pnpm try” opens it.`;
    await install();
    return `All checks passed, and the new version is in Applications.${isOpen() ? ' Drey is still open with the version before it. You get the new one the next time you open it.' : ''}`;
  }
  return 'The code kept changing during the checks, so nothing was installed. Run “pnpm ship” once it’s done.';
}

/** Playwright reports every test it starts, which would hide the ones that matter. */
const readable = (output: string) => output.replace(/^\[\d+\/\d+\] .*\n/gm, '').replace(/\n{3,}/g, '\n\n');
/** Leaves out the middle of something long. What went wrong first is at the start, and the list of everything that did is at the end. */
const shorten = (output: string) => (output.length > 6000 ? `${output.slice(0, 4000)}\n\n[…] All of it is in ${log}\n\n${output.slice(-2000)}` : output);

/** Claude Code always starts the hook of the folder it was opened in, even while it works in another working tree. That one has its own. */
async function handOver() {
  const input = await text(process.stdin);
  let tree: string;
  try {
    tree = treeOf(JSON.parse(input).cwd);
    if (tree === project || mainTreeOf(tree) !== mainTreeOf(project) || !existsSync(join(tree, 'mac/ship.ts'))) return false;
  } catch {
    return false;
  }
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(tree, 'mac/ship.ts'), '--hook'], { cwd: tree, stdio: ['pipe', 'inherit', 'inherit'] });
  running.add(child);
  child.stdin.end(input);
  process.exitCode = await new Promise<number>((done) => child.on('close', (code) => done(code ?? 1)));
  return true;
}
if (hook && !process.stdin.isTTY && await handOver()) process.exit();

// Two runs at once would use the same ports, also in another working tree, and slow each other down until something fails.
const lock = await takeTurns(join(mainTreeOf(project), 'mac/build/ship.lock'), () => say('Waiting for another run to finish…'));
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
      const reason = `The checks of ${app.name} failed${app.trial ? '' : ', so the app in Applications wasn’t updated'}. They run by themselves whenever you finish (mac/ship.ts).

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
