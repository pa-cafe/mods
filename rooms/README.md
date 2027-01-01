# Rooms

A room mod packs a kind of work: who does it, what they know, what to ask them, and what to connect.

**The barista installs one from its public GitHub address**, in the mod workshop under "Open or install a room". The cafe shows what is inside before anything is installed.

**This is a closed test for now.** Only PA Cafe admins have that button. Anyone can write a room and run the checks on it today.

繁體中文：房間 Mod 把一種工作打包成一間房，裡面有工作角色、技能、書、範例句、需要的連接和布置建議。咖啡師在 Mod 工作坊的「打開或安裝房間」貼上公開的 GitHub 位址，先看內容再安裝。目前還在封測，只有 PA Cafe 管理員看得到這個按鈕；房間現在就可以先寫、先檢查。

## The folder

[`examples/marketing-room/`](examples/marketing-room) is a complete one.

```text
marketing-room/
  room.json                       what the room is, and everything it brings
  skills/launch-brief/SKILL.md    one folder per skill
  books/channels.zh-TW.md         one file per language
  recipes/                        only for a recipe the cafe does not already have
  courses/                        only if the room teaches
```

[`pack.ts`](pack.ts) holds the schema. `readRoom(files)` takes the folder's text files and answers with the room and what must be fixed. Run `npm run review -- room <folder>` to see that and what a reviewer will read.

| Part of `room.json` | What it is | What the barista does with it |
| --- | --- | --- |
| `roles` | Jobs, each with a brief and the skills it uses | Seats a resident in each; one resident may hold several |
| `skills` | Folders in the [skill format](../skills/README.md) | |
| `books` | What the room's residents can look up | Finds them on the bookshelf, under this room |
| `prompts` | Ready sentences, each for one role | Sends one to start work |
| `connections` | Outside services, each with a reason and whether the room needs it | Signs in or skips it |
| `courses` | [Course packs](../courses/README.md) | Nothing yet: the cafe does not open a room's courses |
| `look` | Wall, floor and furniture | Takes it or leaves it |

Text comes with Traditional Chinese (`zh-TW`) and any of the other languages. A skill is one file in whichever language its author writes.

## What a room cannot do

- **It holds no key and asks for no permission.** `room.json` has no field for either, and an unknown field is turned away. The barista signs in and decides what residents may do.
- **It brings no code.** A skill in a room is text only. A skill with scripts is listed on its own. A recipe is the one exception: the barista copies it into an outside tool, and the cafe never runs it.
- **It gives nothing away.** `look` arranges pieces the barista already owns. A room grants no furniture and no coffee beans.
- **It brings nothing unannounced.** A file that `room.json` does not name fails the check. A README and a license are fine.

A brief and a skill are still words from a stranger that a resident reads. The checks do not judge them; a person does, before the room is listed.

## Connections

- `mcp` is an MCP server, by its `https` address. The barista picks its tools, and the cafe opens read-only ones.
- `event` is something outside that tells the cafe when it happens. `recipe` is `cafe:<file>` for one in [`../recipes/automation/`](../recipes/README.md), or `recipes/<file>` for the room's own.

## Once it is installed

- Each room takes a floor of its own and one of the cafe's function room places. A work board on its wall is where the barista hands out work.
- The cafe keeps the commit the barista previewed. A newer version is installed only when the barista asks, after seeing what changed. Residents keep the jobs that are still there.
- Books and skills are read-only, and only for those who may see the floor. To change one, the barista copies it into a note, and updates leave that note alone.
- Removing the room removes its floor, books and skills. The barista's furniture goes back to storage, and copied notes stay.
