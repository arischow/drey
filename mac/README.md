# drey for Mac

A small Mac app around the same page and server you get with `pnpm start`. Opening it starts the server, and quitting it saves and stops the server.

## Build

Needs macOS 14.5 or newer, Xcode, and [`gh`](https://cli.github.com).

```sh
pnpm ship
```

On `main`, this waits until GitHub's checks of the last commit passed, makes `mac/build/Drey.app` and copies it into `/Applications`. What isn't committed and pushed doesn't get installed. `pnpm ship --here` doesn't ask GitHub: it runs all checks on this Mac, and installs what's in the folder if they pass. If Drey is open, it stays open, and you get the new version the next time you open it. `pnpm mac` only makes the app, without installing it.

The app has its own copy of the code, so changes here don't reach it until you ship them. It still uses the Node you built it with, so run `pnpm ship` again after updating Node.

A new app uses the same `data` folder as `pnpm start`. After that, `pnpm ship` keeps whichever folder the installed app has. To change it, run `DREY_DATA=/some/folder pnpm ship`.

## Try a branch

```sh
pnpm try
```

This makes an app from what's in the folder right now, and opens it. It checks nothing, so it's quick. If that app is already open, it saves and quits first. The app is separate from the installed one in every way:

| | Installed | From `pnpm try` |
| --- | --- | --- |
| Name and icon | Drey, green | Drey and the branch, orange |
| Place | `/Applications` | `mac/build/try/<branch>` |
| Cards | your `data` folder | `data` next to the app, with the sample board at first |
| Port | 4418 | one from 4500 to 4899, always the same for each branch and folder |
| Log | `~/Library/Logs/drey.log` | `drey.log` next to the app |

To start over with new cards, quit the app and delete that `data` folder. `DREY_DATA=/some/folder pnpm try` uses the cards in another folder until you quit. It refuses the folder with your real ones, so make a copy of that first.

On a branch, and in a separate Git working tree, `pnpm ship` installs nothing.

## How it works

| File | |
| --- | --- |
| `Sources/DreyKit/DreyApp.swift` | The app: its window, its menus, and what happens when it opens and quits |
| `Sources/DreyKit/Page.swift` | The web page in the window, and what a browser would do for it: saving downloads, opening links, zooming with a pinch |
| `Sources/DreyKit/Server.swift` | Starts the Node server, watches it, and stops it |
| `Sources/Drey/main.swift` | Only starts the app. The rest is in DreyKit so that the tests can reach it |
| `server.ts` | Runs the normal server, and stops it if the app disappears |
| `build.sh`, `Info.plist`, `icon.swift` | Put the app together. What AI assistants use (`server/mcp.ts`) becomes a single file, `mcp.js`, with its packages in it |
| `app.ts` | Knows which app belongs to which branch and folder, and has it built |
| `try.ts` | Opens the app of a branch |
| `ship.ts` | Builds and installs the app of `main`, once GitHub has checked it |
| `check.ts`, `check/` | Use the finished app the way a person would |

The installed app uses port 4418, so it can't be mistaken for `pnpm start` on 4417. The page keeps a few settings in the browser, and those are separate for each port.

Help > Show Server Log opens the app's log, which has whatever the server printed since the app opened.

## Test

```sh
swift test --package-path mac
```

The tests start real servers on ports 4480 to 4487 and 4491 to 4496, with temporary data. They use the code in this project, and its page has to be built first: `pnpm build`.

```sh
node mac/check.ts
```

This uses the finished app, the one that `pnpm mac` built, on port 4497 with temporary data. It checks that the page appears in the window, tries the menus, quits with ⌘Q in the middle of writing, and checks that the words are there after opening the app again. It looks for cards the way an AI assistant does, with the program in the app. It also makes the app crash, and quits it from the Dock. Each time, the server has to stop as well.

You won't see any of it, because the window stays behind the desktop picture. `mac/build/window.png` shows what was in it. The check uses a copy of the app with its own identity, `local.drey.check`, so the settings of your own app stay as they are.
