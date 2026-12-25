# Review

What a data mod is checked for before a person reads it. The author, the cafe and the reviewer run the same file, [`check.ts`](check.ts), so nobody is surprised by the result.

```bash
npm run review -- skill ./my-skill
npm run review -- character ./claude.pacafe-character.json
npm run review -- room ./my-room
```

The kinds are `skill` (one skill folder, or a folder of them), `course`, `character`, `look-pack`, `recipe` and `room` (the [room's folder](../rooms/README.md)). Add `--json` for the report as data. The exit code is 1 when something must be fixed.

`reviewDataMod(kind, files)` is the same check as a function. It takes text files, `{ path, text }`, with paths relative to the mod's folder. It uses no network and runs nothing it reads.

## What it answers

| List | What it holds |
| --- | --- |
| `problems` | What must be fixed: the kind's own contract, a secret left in a file, characters nobody can see |
| `look` | What a person reads before saying yes: scripts, commands that run a download, places credentials are kept, words that tell a resident to skip an approval, comments that do not show on the page, every other site it names, licenses and art rights, and for a room its roles, prompts, connections and own recipes |

Nothing in `look` is wrong by itself: a good skill may bring a script. An empty report is not an approval either. The patterns catch the usual shapes of a problem and miss one written to avoid them, so a person still reads the mod. A file that repeats one kind of finding has the first 20 listed and the rest counted.

## Listings

[`listing.ts`](listing.ts) is the format of a file in [`listings/`](../listings/README.md), and `readListing(name, text)` reads one. `npm run listing -- listings/<id>.json` fetches the mod it points at and runs the check above on it; the `checks` job does the same for each listing a pull request adds or changes.

Code mods (a game's rules, a connector) are not checked here. They come in through a pull request, and `npm run check` holds them to their contract.
