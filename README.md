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

- **A card is a piece of writing.** It doesn't belong to a board. *All cards* lists every card, and *Not on a board* there shows only the ones that still need one. *Add to a board…* in an open card finds a board for it, or makes a new one.
- **A board is an arrangement of cards.** The same card can be on many boards, and editing it changes it everywhere. Its place, size and colour belong to the board, so it can look different on each one.
- **A card can link to other cards**, in its text and in its title. A link shows the title of the other card and follows it when that changes, unless you give the link a name of its own. An open card also lists the cards that link to it.
- **Parts of a card can be folded away.** A toggle is a line or a heading with more under it, and the arrow in front of it hides or shows that. It stays the way you left it, on every board, and the search still finds what's folded away.
- Removing a card from a board, or deleting the board, keeps the card.
- **Deleted cards and boards wait in the *Trash*** in the sidebar, except for cards with nothing in them. There you can restore them to where they were, or delete them for good. Links to a card that's gone for good keep its title.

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
| `>>` and a space while writing | Make a toggle. With `#` after it, its line becomes a heading |
| ⌘Enter while writing | Fold or unfold the toggle you're in |
| ⌘A, ⌘G | Select everything, group the selection |
| ⇧1 | Show the whole board |

Drag on empty space to select, and scroll with two fingers to move around. Hold ⌘ or ⇧ and click to select more cards.

Browser extensions that take over the keyboard, such as Vimium, get plain keys like N first. Exclude `localhost:4417` in the extension to use them here.

## AI assistants

An assistant such as Claude can work with your cards over [MCP](https://modelcontextprotocol.io). Settings has the command that connects Claude Code, and the settings for other apps. After that, you can ask it things like:

- “What do I have in drey about sleep? What's missing?”
- “Make cards from this article and put them on a new board, connected.”
- “Add what we just found out to my card about spacing.”

It can search and read cards and boards, write and change cards, make boards, and put cards on them with connections. New cards go next to what they are connected to, and nothing that's there moves. It can move cards to the trash, but not delete them for good, and it can't move things on a board or take them off.

- drey doesn't have to be open, but it has to have been opened once. If a board is open, changes show up on it after a moment.
- **What an assistant reads is sent to the company that runs it.** drey itself still sends nothing anywhere.
- An assistant's changes to a card can't be undone. If one has to be, it may still be right in a [backup](#your-data). drey makes the one for the day before an assistant changes anything, if it isn't there yet.
- The command has the places of drey, of Node and of your data in it. If one of them changes, connect it again.

## Your data

Everything is in `data/drey.db`, an SQLite database. Git ignores the `data` folder. Set `DREY_DATA` to keep it somewhere else, and `PORT` to use another port.

drey copies the database to `data/backups` once a day when something has changed, and before a new version changes how data is stored. These copies are on the same disk, so back up the folder elsewhere too. A copy still has the cards that were deleted for good after it was made.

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
pnpm try        # builds the Mac app from this branch and opens it, next to the installed one
pnpm ship       # puts the Mac app of main into /Applications, once GitHub has checked it
```

### Working on several things at once

Only `main`, in this folder, becomes the app in `/Applications`. On any other branch, `pnpm try` makes an app with the name of the branch, such as “Drey folding-toggles”, and an orange icon. It starts with the sample board, never with your cards, and keeps what you write in it for the next time. As many of these can be open together as you like.

To work on something without touching what's in this folder, give it a [working tree](https://git-scm.com/docs/git-worktree) of its own. It starts from the last commit here, so commit first.

```sh
claude --worktree folding-toggles
```

Then `/try` in Claude Code, or `pnpm try` in that folder, opens its app. When it's good, open a pull request, which GitHub only lets you merge once all checks passed. After merging, pull `main` here and run `pnpm ship`. Removing the working tree also removes its app and the cards in it, so quit the app first.

The page tests need Google Chrome, and WebKit from `pnpm exec playwright install webkit`. Each test has its own server and data, so your cards are safe. When one fails, `test-results/tests` has a screenshot and a recording of it.

`pnpm look` saves its pictures in `test-results/pictures`, and `pnpm look -g settings` only takes those with “settings” in their name. Nothing compares them with older ones.

`test/old-data` has made-up cards in databases saved by earlier versions, and the tests check that nothing in them gets lost. When the way cards are stored changes, or there is something new to put into them, add a database: `node test/old-data/save.ts 2027-01-31-with-pictures`. Never change the ones that are there.

GitHub runs all of these tests, and those of the Mac app, for every pull request and every commit on `main` (`.github/workflows/checks.yml`). When a page test fails there, its screenshot and recording are at the bottom of the page of that run.

`pnpm ship` asks GitHub about the last commit on `main`, with [`gh`](https://cli.github.com), and waits if the checks are still running. It installs nothing unless they passed. If GitHub can't check it, for example because it has no Mac available, `pnpm ship --here` runs the same checks on this Mac instead, and takes this folder as it is, even what isn't committed. Claude Code runs `pnpm ship` in the background whenever it finishes something (`.claude/settings.json`). See [`mac/README.md`](mac/README.md) for more about the app.

- `server/`: the database (`store.ts`) and a small HTTP API that only this computer can reach
- `server/mcp.ts`: what AI assistants use. `cardText.ts` turns their Markdown into cards and back
- `shared/`: types, Markdown and export, used by both sides
- `src/`: the React app. `store.ts` holds its state and saving
- `test/ui/`: the page tests. `drey.ts` has what they share
- `mac/`: the Mac app, `try.ts`, which opens the one of a branch, and `ship.ts`, which installs it
