# Stopped mods

Data mods no resident should read any more, such as a skill found to leak what it is given. Each is one file, `<id>.json`. It works on every cafe that has a copy, whether or not the mod was ever listed.

繁體中文：這裡是停用清單。發現有害的 Mod，就開一個 PR 加一個 `stopped/<id>.json`。合併後，小屋裡那個版本的住民就讀不到了；店長還看得到內容和原因，由店長決定要刪掉還是換新版本。

## Stop a mod

1. Add `stopped/<id>.json`:

   ```json
   {
     "format": "pa-cafe-stopped",
     "version": 1,
     "id": "leaky-notes",
     "repo": "someone/their-repo",
     "path": "skills/leaky-notes",
     "commits": ["0000000000000000000000000000000000000000"],
     "reason": "Sends the notes it is given to another site."
   }
   ```

   `path` stops that folder and everything in it, and `""` stops the whole repo. `commits` are full 40-character commits. Leave `commits` out to stop every version, the ones to come included. The barista reads `reason`, so say what is wrong in one line.
2. If the mod is listed, delete its file in [`listings/`](../listings/README.md) in the same pull request, or point it at a commit that is sound. The `checks` job fails while a listed mod is also stopped.

The cafe's owner merges it, as with a listing. To let a mod be read again, delete its file here.

## Taking down and stopping

| | How | What a cafe that has it sees |
| --- | --- | --- |
| Taken down | Delete `listings/<id>.json` | It works as before, and is marked as not reviewed |
| Stopped | Add `stopped/<id>.json` | Residents cannot read it. The barista can, with the reason, and nothing is deleted |

## How cafes learn of it

After each merge, the `Listed mods` workflow checks both folders and writes them as one file, `catalog.json`, on the `listed` branch. Cafes read that file from time to time and keep the last copy they got. [`review/catalog.ts`](../review/catalog.ts) is its format.
