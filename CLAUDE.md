# Working on drey

- When you change what people see or do, add or update a test in `test/ui`. The checks only know about what has a test. A test should use the page the way a person would, and check that things are where they belong, not only that they exist.
- When you change how something looks, look at it before you finish: run `pnpm look -g "part of a name"` and read the pictures in `test-results/pictures`, light and dark. The names are in `test/ui/look.test.ts`. If what you changed isn't in any of them, add one. Look for words that are cut off, things that overlap or don't line up, and colours that are hard to read.
- When you change how cards or boards are stored, or add something new that a card can have in it, add it to `test/old-data/save.ts` and save a new database with that (see `README.md`). Never change the databases that are there: they are what people's older data looks like.
- Work on something new on a branch or in a working tree of its own, not on `main`. `pnpm try` builds what's there as a separate Mac app with its own cards and opens it, for the user to try (see `.claude/skills/try/SKILL.md`).
- Whenever you finish, a hook runs `mac/ship.ts`. If anything in the code changed, it builds the Mac app and runs all checks, also with the finished app. On `main` in the main folder, it then puts the app into `/Applications`. If a check fails, you get the output and nothing is installed. You don't need to run it yourself.
- While you work, run only the tests you need: `pnpm build && pnpm exec playwright test links -g "part of a name" --project webkit`.
- A test that fails now and then is a problem to look into, not to repeat until it passes. `--repeat-each 20 --workers 9` makes rare failures show up.
- Never use the real cards in `data/`. The tests and `pnpm try` have their own data, and `DREY_DATA=/some/folder PORT=4470 pnpm start` does for trying something out yourself.
