# drey 🐿️

A local-first whiteboard for learning. Write cards, lay them out on boards, and draw the connections between them.

A drey is a squirrel's nest, woven from twigs. It rhymes with "day".

## Start

Needs Node 24 or newer and pnpm.

```sh
pnpm install
pnpm start
```

Then open <http://localhost:4417>. Stop it with Ctrl+C.

## How it works

- **A card is a piece of writing.** It doesn't belong to a board. *All cards* lists every card, including ones that aren't on any board.
- **A board is an arrangement of cards.** The same card can be on many boards, and editing it changes it everywhere. Its place, size and colour belong to the board, so it can look different on each one.
- **A card can link to other cards**, in its text and in its title. A link shows the title of the other card and follows it when that changes, unless you give the link a name of its own. An open card also lists the cards that link to it.
- Removing a card from a board, or deleting the board, keeps the card. Deleting a card moves it to the trash in Settings.

## Shortcuts

| Key | |
| --- | --- |
| N | New card |
| Double-click | New card on the board, or edit the card you click |
| Enter | Edit the selected card or label |
| Esc | Stop editing. In *All cards*, press it again to close the card |
| Delete | Remove from the board |
| ⌘Z, ⇧⌘Z | Undo and redo on the board |
| ⌘K | Add a card you already have, or find one on the board. Searches in *All cards* |
| ⌘K or `[[` while writing | Link to a card. Select words first to use them as the link's name |
| ⌘K on a link | Change its name. Move onto the link with the arrow keys, or hold ⌘ and click it |
| ⌘A, ⌘G | Select everything, group the selection |
| ⇧1 | Show the whole board |

Drag on empty space to select, and scroll with two fingers to move around. Hold ⌘ or ⇧ and click to select more cards.

Browser extensions that take over the keyboard, such as Vimium, get plain keys like N first. Exclude `localhost:4417` in the extension to use them here.

## Your data

Everything is in `data/drey.db`, an SQLite database. Git ignores the `data` folder. Set `DREY_DATA` to keep it somewhere else, and `PORT` to use another port.

drey copies the database to `data/backups` once a day when something has changed, and before a new version changes how data is stored. These copies are on the same disk, so back up the folder elsewhere too.

To go back to a backup:

1. Stop drey.
2. Move `drey.db`, `drey.db-wal` and `drey.db-shm` out of `data`. The last two may not exist.
3. Copy the backup into `data` and name it `drey.db`.
4. Start drey.

Settings can also export everything as Markdown files and [JSON Canvas](https://jsoncanvas.org) boards.

### From Heptabase

This brings over a board from a Heptabase backup, with its cards and all the cards they lead to:

    node server/heptabase.ts path/to/Heptabase-Data-Backup-… "Name of the board" data

The last part is the folder to put it into. Another folder is good for trying it out first. Cards that are already in drey stay as they are, and it says what it had to leave out. If there is something it doesn't know yet, it stops before it changes anything.

## Development

```sh
pnpm dev        # reloads as you edit
pnpm typecheck
pnpm test       # the parts without a page
pnpm test:ui    # the page, used the way a person would, in WebKit and Chrome
pnpm look       # takes pictures of the page, light and dark, for you to look at
pnpm ship       # all checks, then builds the Mac app and puts it into /Applications
```

The page tests need Google Chrome, and WebKit from `pnpm exec playwright install webkit`. Each test has its own server and data, so your cards are safe. When one fails, `test-results/tests` has a screenshot and a recording of it.

`pnpm look` saves its pictures in `test-results/pictures`, and `pnpm look -g settings` only takes those with “settings” in their name. Nothing compares them with older ones.

`test/old-data` has made-up cards in databases saved by earlier versions, and the tests check that nothing in them gets lost. When the way cards are stored changes, or there is something new to put into them, add a database: `node test/old-data/save.ts 2027-01-31-with-pictures`. Never change the ones that are there.

`pnpm ship` installs nothing unless everything passes, and does nothing if the installed app is up to date. Claude Code runs it whenever it finishes a change (`.claude/settings.json`). See [`mac/README.md`](mac/README.md) for more about the app.

- `server/`: the database (`store.ts`) and a small HTTP API that only this computer can reach
- `shared/`: types, Markdown and export, used by both sides
- `src/`: the React app. `store.ts` holds its state and saving
- `test/ui/`: the page tests. `drey.ts` has what they share
- `mac/`: the Mac app, and `ship.ts`, which checks and installs it
