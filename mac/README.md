# drey for Mac

A small Mac app around the same page and server you get with `pnpm start`. Opening it starts the server, and quitting it saves and stops the server.

## Build

Needs macOS 14.5 or newer, and Xcode.

```sh
pnpm mac
```

This makes `mac/build/Drey.app`. Drag it to Applications if you like.

The app isn't self-contained. It runs the server from this folder, with the Node you built it with, on the same `data` folder as `pnpm start`. Build it again after moving this folder or updating Node.

After changing the page, `pnpm build` and ⌘R in the app are enough. After changing `server` or `shared`, quit the app and open it again.

## How it works

| File | |
| --- | --- |
| `Sources/DreyKit/DreyApp.swift` | The app: its window, its menus, and what happens when it opens and quits |
| `Sources/DreyKit/Page.swift` | The web page in the window, and what a browser would do for it: saving downloads, opening links, zooming with a pinch |
| `Sources/DreyKit/Server.swift` | Starts the Node server, watches it, and stops it |
| `Sources/Drey/main.swift` | Only starts the app. The rest is in DreyKit so that the tests can reach it |
| `server.ts` | Runs the normal server, and stops it if the app disappears |
| `build.sh`, `Info.plist`, `icon.swift` | Put the app together |

The app uses port 4418, so it can't be mistaken for `pnpm start` on 4417. The page keeps a few settings in the browser, and those are separate for each port.

Help > Show Server Log opens `~/Library/Logs/drey.log`, which has whatever the server printed since the app opened.

## Test

```sh
swift test --package-path mac
```

The tests start real servers on ports 4491 to 4496, with temporary data.
