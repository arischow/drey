import { defineConfig, devices } from '@playwright/test';

// Every time Chrome starts, it gives its program file a second name in a temporary folder (“Google Chrome.app.bundle”). When many
// start at once, macOS mixes these names up now and then, and one of them crashes, which could also be the Chrome of whoever uses
// this computer. The first feature is what does that. The others are the ones Playwright turns off, because only one list counts.
const withoutFeatures = ['MacAppCodeSignClone',
  'AvoidUnnecessaryBeforeUnloadCheckSync', 'DestroyProfileOnBrowserClose', 'HttpsUpgrades', 'HttpsFirstBalancedModeAutoEnable',
  'LensOverlay', 'MediaRouter', 'PaintHolding', 'SuppressFullscreenFromUnfocusedView', 'ThirdPartyStoragePartitioning',
  'AvoidCorsURLLoaderRestartOnRedirect', 'OptimizationHints', 'NetworkTimeServiceQuerying', 'AimEnabled', 'PreconnectToSearch'];

const window = { viewport: { width: 1400, height: 900 } };

export default defineConfig({
  testDir: 'test/ui',
  // Is emptied at every run. The pictures next to it stay until there are newer ones.
  outputDir: 'test-results/tests',
  fullyParallel: true,
  forbidOnly: true,
  // GitHub's Intel Macs are several times slower than a Mac of today, most of all in their first minutes.
  timeout: process.env.CI ? 60_000 : 20_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  // On GitHub, every test gets a line in the log, and those that fail are shown next to the code.
  reporter: process.env.CI ? [['list'], ['github']] : 'line',
  use: { screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    // What the Mac app uses to show the page.
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...window } },
    // The one that's already installed.
    {
      name: 'chrome',
      use: { ...devices['Desktop Chrome'], ...window, channel: 'chrome', launchOptions: { args: [`--disable-features=${withoutFeatures.join()}`] } },
    },
  ],
});
