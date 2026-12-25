// Only to find out why Chrome gets stuck on GitHub. Not to be merged.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from './drey.ts';

test('export', async ({ drey, page }) => {
  test.setTimeout(60_000);
  await page.goto(drey.url);
  await drey.button('Settings').click();
  const [download] = await Promise.all([page.waitForEvent('download'), drey.button('Export everything').click()]);
  const got = await Promise.race([download.path(), new Promise((done) => setTimeout(done, 8000, 'stuck'))]);
  if (got === 'stuck') {
    const worker = String(process.pid);
    for (const pid of execFileSync('pgrep', ['-P', worker], { encoding: 'utf8' }).trim().split('\n')) {
      const name = execFileSync('ps', ['-o', 'comm=', '-p', pid], { encoding: 'utf8' });
      if (!name.includes('Google Chrome')) continue;
      const file = `test-results/tests/sample-${pid}.txt`;
      execFileSync('sample', [pid, '2', '-file', file], { stdio: 'ignore' });
      console.log(`STUCK ${pid}\n${readFileSync(file, 'utf8').split('\n').slice(0, 120).join('\n')}`);
    }
  }
  expect(got).not.toBe('stuck');
});
