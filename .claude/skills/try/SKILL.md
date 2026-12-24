---
name: try
description: Builds drey from the current branch or worktree as a Mac app of its own and opens it, next to the installed app and without touching the real cards. Use when the user wants to see, try or verify work that isn't on main, or wants to start something new in parallel.
---

# Trying what's on a branch

`pnpm try` builds the app from what's in this folder, also what isn't committed, and opens it as “Drey <branch>” with an orange icon. It has its own cards, port and log, so it can be open together with the installed Drey and the apps of other branches. If it's already open, it saves, quits and opens again with the new version.

1. Make sure it's worth looking at: run the tests for what you changed, and look at it yourself with `pnpm look`. The hook runs all checks later, when you finish.
2. Run `pnpm try`. In a new worktree, it also installs the packages and takes longer, so give it a timeout of 10 minutes. It opens a window on the user's screen, so only do this when they asked to see it.
3. If the change needs something to look at that the sample board doesn't have, make a few cards for it through the API at the address that `pnpm try` prints (`server/index.ts` has the paths). Then the user sees them after ⌘R.
4. Tell the user the name of the app and the two to four things to do in it that show whether the change works.

Never give it the real cards. If the user wants to try it with theirs, ask them first, then copy the newest file from `data/backups` into a new folder as `drey.db` and run `DREY_DATA=/that/folder pnpm try`.

# Working in parallel

- One thing, one worktree: `claude --worktree <name>` in another terminal, or EnterWorktree in this session if the user asks for it. It starts from the last commit in the main folder, so uncommitted changes there are missing.
- Checks from several worktrees wait for each other, so a hook can take a few minutes longer.
- When the user is happy with it: merge the branch into `main` in the main folder, if they ask you to. Only there, `pnpm ship` or the hook puts it into `/Applications`. Before removing the worktree, have the user quit its app, because its cards go away with it.
