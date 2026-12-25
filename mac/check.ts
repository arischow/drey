// Uses the finished app: opens it, works with it, quits it, lets it crash, and opens it again. GitHub does this before anything gets installed.
//
//   node mac/check.ts     after building it with `pnpm mac`
//
// It's a copy that stays invisible, with its own data, log and port. It also has a name of its own for macOS, which keeps the settings
// and the browser's data of an app by that name. So the one you may have open doesn't notice, and the copy always starts like on a new Mac.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startAssistant } from '../test/assistant.ts';
import { appOf } from './app.ts';

const here = import.meta.dirname;
const finished = appOf(resolve(here, '..')).path;
const app = join(here, 'build/check/Drey.app');
const program = `${app}/Contents/MacOS/Drey`;
const port = 4497;
const home = await mkdtemp(join(tmpdir(), 'drey-app-'));

class Problem extends Error {}

const run = (command: string, ...args: string[]) => execFileSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });

/** What macOS keeps for the copy outside of its home folder. */
async function forget() {
  for (const kept of ['WebKit/local.drey.check', 'Caches/local.drey.check', 'HTTPStorages/local.drey.check', 'Saved Application State/local.drey.check.savedState']) {
    await rm(join(homedir(), 'Library', kept), { recursive: true, force: true, maxRetries: 5 });
  }
  try {
    execFileSync('defaults', ['delete', 'local.drey.check'], { stdio: 'ignore' });
  } catch { /* There weren't any settings. */ }
}

async function makeCopy() {
  // The copy gets a new signature, so this is the only look at the one that macOS checks when the app opens.
  run('codesign', '--verify', '--deep', '--strict', finished);
  await rm(dirname(app), { recursive: true, force: true });
  mkdirSync(dirname(app), { recursive: true });
  run('cp', '-Rc', finished, app);
  const set = (key: string, type: string, value: string) => run('plutil', '-replace', key, type, value, join(app, 'Contents/Info.plist'));
  set('CFBundleIdentifier', '-string', 'local.drey.check');
  set('DreyData', '-string', join(home, 'data'));
  set('DreyPort', '-integer', String(port));
  set('DreyLog', '-string', join(home, 'drey.log'));
  execFileSync('codesign', ['--force', '--sign', '-', app], { stdio: 'pipe' });
}

/** The part of this check that runs inside the app. */
function buildHelper() {
  const [helper, sources] = [join(here, 'build/check.dylib'), ['inside.swift', 'start.c'].map((file) => join(here, 'check', file))];
  if (existsSync(helper) && sources.every((file) => statSync(file).mtimeMs < statSync(helper).mtimeMs)) return helper;
  const start = join(home, 'start.o');
  execFileSync('clang', ['-c', sources[1], '-o', start], { stdio: 'inherit' });
  execFileSync('swiftc', ['-parse-as-library', '-swift-version', '6', '-emit-library', sources[0], start, '-o', helper], { stdio: 'inherit' });
  return helper;
}

function running(): number | undefined {
  try {
    return Number(execFileSync('pgrep', ['-f', `^${program}`], { encoding: 'utf8' }).split('\n')[0]);
  } catch {
    return undefined;
  }
}
const answers = () => fetch(`http://localhost:${port}/api/boards`).then((r) => r.ok, () => false);

async function until(what: string, happened: () => unknown, seconds = 10) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(30)) if (await happened()) return;
  throw new Problem(`${what} within ${seconds} seconds.`);
}
const gone = async (after: string) => {
  await until(`After ${after}, the app didn’t quit`, () => !running());
  await until(`After ${after}, the server didn’t stop`, async () => !(await answers()));
};

/** Opens the app without anyone noticing, and has it do one part of the check. */
async function open(part: string) {
  const answer = join(home, `${part}-${Date.now()}.txt`);
  const environment = {
    DYLD_INSERT_LIBRARIES: helper, DREY_CHECK: part, DREY_CHECK_ANSWER: answer, DREY_CHECK_PICTURE: join(here, 'build/window.png'),
    CFFIXED_USER_HOME: home,
  };
  execFileSync('open', ['-n', '-g', '-j', ...Object.entries(environment).flatMap(([name, value]) => ['--env', `${name}=${value}`]), app]);
  await until('The app was opened, but didn’t finish what it was asked to do', () => existsSync(answer), 60);
  const said = readFileSync(answer, 'utf8');
  if (said !== 'ok') throw new Problem(said);
}

/** Stops the copy, wherever it is. Its server notices and stops as well. */
function stop() {
  const left = running();
  if (left) process.kill(left, 'SIGKILL');
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    stop();
    process.exit(1);
  });
}

// One may be left if this program was stopped the hard way.
stop();
for (let i = 0; i < 50 && await answers(); i++) await sleep(100);
if (await answers()) throw new Error(`Something else uses port ${port}.`);
let helper: string;
try {
  helper = buildHelper();
  await makeCopy();
  await forget();
  await open('first');
  await gone('⌘Q');
  // Whatever happens to the app, its server can't stay behind: the next one to open would find its port taken.
  await open('again');
  const assistant = await startAssistant(await fetch(`http://localhost:${port}/api/assistant`).then((r) => r.json()));
  const found = await assistant.use('search_cards');
  await assistant.close();
  if (!found.includes('(card:')) throw new Problem(`An AI assistant can’t find the cards. It got this: ${found}`);
  process.kill(running()!, 'SIGKILL');
  await gone('a crash');
  await open('again');
  execFileSync('osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${running()!}).terminate`]);
  await gone('Quit in the Dock');
} catch (error) {
  if (!(error instanceof Problem)) throw error;
  const log = await readFile(join(home, 'drey.log'), 'utf8').catch(() => 'There is none.');
  console.error(`${error.message}\n\nThe server’s log:\n${log}`);
  process.exitCode = 1;
} finally {
  stop();
  for (let i = 0; i < 50 && await answers(); i++) await sleep(100);
  await rm(home, { recursive: true, force: true, maxRetries: 5 });
  await rm(dirname(app), { recursive: true, force: true });
  await forget();
}
