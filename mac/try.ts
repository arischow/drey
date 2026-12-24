// Builds what's in this folder as an app of its own and opens it, next to the one in /Applications and those of other branches.
// It has its own cards, so nothing that isn't finished yet gets near the real ones. Nothing is checked here. `pnpm ship` does that.
//
//   pnpm try
//   DREY_DATA=/some/folder pnpm try     with the cards in that folder, this time
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { build, installed, mainTreeOf, plist, trialApp } from './app.ts';

const project = resolve(import.meta.dirname, '..');
const app = trialApp(project);
const data = process.env.DREY_DATA ? resolve(process.env.DREY_DATA) : app.data;
const port = Number(process.env.PORT ?? app.trial.port);
const url = `http://localhost:${port}`;

const real = (folder: string) => (existsSync(folder) ? realpathSync(folder) : folder);
const answers = () => fetch(`${url}/api/boards`).then((r) => r.ok, () => false);
async function until(happened: () => unknown, seconds: number) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(100)) if (await happened()) return true;
  return false;
}

/** How many of this app are open. Usually none or one. */
const openNow = (andQuit = false) => Number(execFileSync('osascript', ['-l', 'JavaScript', '-e', `
  ObjC.import('AppKit');
  const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('${app.id}');
  if (${andQuit}) for (let i = 0; i < apps.count; i++) apps.objectAtIndex(i).terminate;
  apps.count`], { encoding: 'utf8' }));

async function tryOut() {
  if ([plist(installed, 'DreyData'), join(mainTreeOf(project), 'data')].some((folder) => folder && real(folder) === real(data))) {
    throw new Error(`Your real cards are in ${data}. Make a copy of that folder and use the copy.`);
  }
  console.log(`Getting ${app.name} ready. The first time takes a while…`);
  await build(project, app);

  // The one that's open has the version before this. It saves everything first, the way ⌘Q does.
  if (openNow(true) && !await until(() => !openNow(), 10)) {
    throw new Error(`${app.name} is still open. If it asks you something, answer that, and then run “pnpm try” again.`);
  }
  if (!await until(async () => !await answers(), 5)) throw new Error(`Something else uses port ${port}. PORT=4600 pnpm try uses another one.`);
  execFileSync('open', ['--env', `DREY_DATA=${data}`, '--env', `PORT=${port}`, app.path]);
  if (!await until(answers, 20)) {
    const { log } = app.trial;
    throw new Error(`${app.name} was opened, but its server doesn’t answer.\n\n${existsSync(log) ? readFileSync(log, 'utf8') : 'It has no log.'}`);
  }
  console.log(`${app.name} is open. The same page is at ${url} while it is.\nIts cards are in ${data}`);
}

try {
  await tryOut();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
