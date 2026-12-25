# Listings

The data mods PA Cafe has approved. Each is one file, `<id>.json`, that points at a mod in its author's own repo and holds it at one commit. The mod is not copied here.

繁體中文：這裡是通過審查的 Mod 清單。想上架，就開一個 PR，加一個 `listings/<id>.json`。每一件都由店長看過，合併就代表核准，而且只核准檔案裡寫的那個 commit。

## List a mod

1. Put the mod in a public GitHub repo and check it: `npm run review -- <kind> <folder>`.
2. Add `listings/<id>.json`:

   ```json
   {
     "format": "pa-cafe-listing",
     "version": 1,
     "id": "pour-over-notes",
     "kind": "skill",
     "repo": "your-name/your-repo",
     "path": "skills/pour-over-notes",
     "commit": "0000000000000000000000000000000000000000",
     "title": "Pour-over notes",
     "summary": "Keeps a log of each brew and suggests the next grind size.",
     "author": { "name": "Your name", "url": "https://github.com/your-name" },
     "license": "MIT"
   }
   ```

   `kind` is the format of the mod: `room`, `skill`, `course`, `character`, `look-pack` or `recipe`. `path` is the mod's folder or file, or `""` for the whole repo. `commit` is the full 40 characters, and a branch or tag of that repo must hold it.
3. Run `npm run listing -- listings/<id>.json`. It fetches the mod at that commit and checks it, as the pull request will.
4. Open a pull request that changes that one file, with the [listing template](../.github/PULL_REQUEST_TEMPLATE/listing.md): add `?template=listing.md` to the address of the page where you open it.

## Rooms, looks and games

People browse mods in three groups. The group follows from `kind`, so a listing does not name it.

| Group | What is in it | How it is added |
| --- | --- | --- |
| Rooms 房間 | `room`, `skill`, `recipe`, `course` | A listing. A [whole room](../rooms/README.md) can be checked and listed; a cafe cannot install one yet. |
| Looks 外觀 | `character`, `look-pack` | A listing |
| Games 遊戲 | A game's rules | Its own pull request, as code |

## What happens next

The `checks` job fetches the mod and fails if something must be fixed. What a person should read is in the job's summary. The cafe's owner then reads the mod and merges or answers. A green check is not an approval.

- **A new version** is a new pull request that changes `commit`. The approved commit stays listed until it is merged.
- **Taking a mod down** is a pull request that deletes its file. The author can ask for it at any time. Copies that cafes already have go on working. To stop those too, see [`stopped/`](../stopped/README.md).

A game or a connector is code that runs inside the cafe, so it is not listed here. It comes in as [its own pull request](../README.md#two-kinds-of-mod).
