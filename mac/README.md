# drey for Mac

A small Mac app around the same page and server you get with `pnpm start`. Opening it starts the server, and quitting it saves and stops the server.

## Build

Needs macOS 14.5 or newer, and Xcode.

```sh
pnpm ship
```

This runs all checks, makes `mac/build/Drey.app` and copies it into `/Applications`. If Drey is open, it stays open, and you get the new version the next time you open it. `pnpm mac` only makes the app, without checking or installing it.

The app has its own copy of the code, so changes here don't reach it until you ship them. It still uses the Node you built it with, so run `pnpm ship` again after updating Node.

A new app uses the same `data` folder as `pnpm start`. After that, `pnpm ship` keeps whichever folder the installed app has. To change it, run `DREY_DATA=/some/folder pnpm ship`.

In a separate Git working tree, `pnpm ship` runs the checks but installs nothing.

## How it works

| File | |
| --- | --- |
| `Sources/DreyKit/DreyApp.swift` | The app: its window, its menus, and what happens when it opens and quits |
| `Sources/DreyKit/Page.swift` | The web page in the window, and what a browser would do for it: saving downloads, opening links, zooming with a pinch |
| `Sources/DreyKit/Server.swift` | Starts the Node server, watches it, and stops it |
| `Sources/Drey/main.swift` | Only starts the app. The rest is in DreyKit so that the tests can reach it |
| `server.ts` | Runs the normal server, and stops it if the app disappears |
| `build.sh`, `Info.plist`, `icon.swift` | Put the app together |
| `ship.ts` | Checks everything, then builds and installs the app |
| `check.ts`, `check/` | Use the finished app the way a person would |

The app uses port 4418, so it can't be mistaken for `pnpm start` on 4417. The page keeps a few settings in the browser, and those are separate for each port.

Help > Show Server Log opens `~/Library/Logs/drey.log`, which has whatever the server printed since the app opened.

## Test

```sh
swift test --package-path mac
```

The tests start real servers on ports 4480 to 4486 and 4491 to 4496, with temporary data. They use the code in this project, or in the folder in `DREY_CODE`, which `pnpm ship` sets to the code inside the app it built.

```sh
node mac/check.ts
```

This uses the finished app in `mac/build`, on port 4497 with temporary data. It checks that the page appears in the window, tries the menus, quits with ⌘Q in the middle of writing, and checks that the words are there after opening the app again. It also makes the app crash, and quits it from the Dock. Each time, the server has to stop as well.

You won't see any of it, because the window stays behind the desktop picture. `mac/build/window.png` shows what was in it. The check uses a copy of the app with its own identity, `local.drey.check`, so the settings of your own app stay as they are.
