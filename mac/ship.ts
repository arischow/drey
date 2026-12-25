// Puts drey into /Applications once GitHub has checked it (.github/workflows/checks.yml). This only builds it, and checks nothing.
// Only main gets installed, and only what is committed and pushed, because that's what GitHub checked. `pnpm try` opens anything else.
// `pnpm ship` runs this. So does Claude Code whenever it finishes something, in the background, with --hook (see .claude/settings.json).
// `pnpm ship --here` is for when GitHub can't: it runs the same checks on this Mac, and takes the folder as it is.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { appOf, build, fingerprint, git, installed, plist, SOURCES, takeTurns } from './app.ts';

const project = resolve(import.meta.dirname, '..');
const hook = process.argv.includes('--hook');
const here = process.argv.includes('--here');
const say = (text: string) => { if (!hook) console.log(text); };

/** Why there is nothing to install yet. Whoever runs `pnpm ship` wants to know, but it's no news each time Claude Code finishes something. */
class NotYet extends Error {}

interface Run { databaseId: number; status: string; conclusion: string; url: string }
const gh = (...args: string[]) => JSON.parse(execFileSync('gh', args, { cwd: project, encoding: 'utf8', stdio: 'pipe' }));
/** The checks of a commit on main. */
function checksOf(commit: string): Run | undefined {
  return gh('run', 'list', '--workflow', 'checks.yml', '--branch', 'main', '--commit', commit, '--limit', '1', '--json', 'databaseId,status,conclusion,url')[0];
}

/** GitHub also calls it a failure if it had no Mac for some of the checks and gave up on them. “All checks” only says that something is missing. */
function whyNot({ databaseId, url }: Run) {
  const { jobs } = gh('run', 'view', String(databaseId), '--json', 'jobs') as { jobs: { name: string; conclusion: string }[] };
  return jobs.some((job) => job.conclusion === 'failure' && job.name !== 'All checks') ? `The checks on GitHub failed, so nothing was installed: ${url}`
    : `GitHub didn’t finish the checks, maybe because it had no Mac for some of them, so nothing was installed: ${url}
“gh run rerun ${databaseId} --failed” lets it try again, and “pnpm ship --here” runs the checks on this Mac.`;
}

/** What .github/workflows/checks.yml does, one after the other, because they would slow each other down until something fails. */
function checkHere() {
  for (const check of ['pnpm install --frozen-lockfile', 'pnpm typecheck', 'pnpm test', 'pnpm mac', 'swift test --package-path mac', 'node mac/check.ts', 'pnpm test:ui']) {
    console.log(`\n→ ${check}`);
    const [command, ...args] = check.split(' ');
    try {
      execFileSync(command, args, { cwd: project, stdio: 'inherit' });
    } catch {
      throw new Error(`\n“${check}” failed, so nothing was installed.`);
    }
  }
}

async function install(app: string) {
  const lock = await takeTurns(join(project, 'mac/build/install.lock'));
  const [next, old] = ['/Applications/.Drey-next.app', '/Applications/.Drey-old.app'];
  try {
    await rm(next, { recursive: true, force: true });
    await cp(app, next, { recursive: true, preserveTimestamps: true });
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
    throw new Error(`The app is ready, but couldn’t be copied into Applications: ${message}${
      code === 'EPERM' || code === 'EACCES' ? '\nAllow your terminal in System Settings > Privacy & Security > App Management, then run “pnpm ship”.' : ''}`);
  }
  await rm(old, { recursive: true, force: true }).catch(() => undefined);
  lock.close();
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
  // Looks at everything again each time, because the folder may have another commit or branch in it by then.
  for (let missing = 0, waiting = ''; ; await sleep(15_000)) {
    const app = appOf(project);
    if (app.trial) throw new NotYet('Only main, in the main folder, gets installed. “pnpm try” opens what’s here, and GitHub checks it once it has a pull request.');
    const now = fingerprint(project, app);
    if (plist(installed, 'DreyFingerprint') === now) return;

    if (here) checkHere();
    else {
      const commit = git(project, 'rev-parse', 'HEAD');
      if (git(project, 'status', '--porcelain', '--', ...SOURCES)) throw new NotYet('There are changes that aren’t committed, so GitHub hasn’t checked them.');
      if (!git(project, 'branch', '--remotes', '--contains', commit, '--list', 'origin/main')) throw new NotYet('The last commit isn’t in main on GitHub yet. It gets there with a pull request.');

      const checks = checksOf(commit);
      if (!checks) {
        // They start a few seconds after a push. If several commits are pushed at once, only the last one gets checked.
        if (++missing > 4) throw new NotYet('GitHub has no checks for the last commit here. Pull main first, in case there is a newer one.');
        continue;
      }
      if (checks.status !== 'completed') {
        if (waiting !== checks.url) say(`Waiting for the checks on GitHub: ${checks.url}`);
        waiting = checks.url;
        continue;
      }
      if (checks.conclusion !== 'success') throw new Error(whyNot(checks));
      say('GitHub’s checks passed. Building the app…');
    }

    await build(project, app);
    if (fingerprint(project, appOf(project)) !== now) {
      say('Something changed in the meantime. Starting over…');
      continue;
    }
    await install(app.path);
    return `The new version is in Applications.${isOpen() ? ' Drey is still open with the version before it. You get the new one the next time you open it.' : ''}`;
  }
}

// Another run that is still waiting for GitHub will also install what's new by then. With --here, there is no need to wait for that one.
const lock = await takeTurns(join(project, `mac/build/${here ? 'here' : 'ship'}.lock`), () => {
  if (hook) process.exit();
  say('Waiting for another run to finish…');
});
try {
  const news = await ship();
  if (!hook) console.log(news ?? 'The newest version is already installed.');
  else if (news) console.log(JSON.stringify({ systemMessage: `drey: ${news}` }));
} catch (error) {
  const { message } = error as Error;
  if (!hook) {
    console.error(message);
    process.exitCode = 1;
  } else if (!(error instanceof NotYet)) console.log(JSON.stringify({ systemMessage: `drey: ${message}` }));
} finally {
  lock.close();
}
