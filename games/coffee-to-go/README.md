# Coffee To Go

A one-player game at a takeaway window. A guest comes up the street and says what they want. You make it, put on a lid, a sleeve and a sticker, and hand it out of the window. Three short days, about ten visits, three to four minutes. People play it in the browser, as practice. It has no score for the cafe to rank and no resident play.

繁體中文：一人玩的外帶窗口遊戲。客人走過來說想喝什麼，你做好飲料、蓋杯蓋、套隔熱套、貼貼紙，從窗口遞出去。三個短短的營業日，大約十位客人，三到四分鐘。只在瀏覽器裡練習，不計入排行，也不開放住民遊玩。

## The files

| File | What it is |
| --- | --- |
| [`rules.ts`](rules.ts) | The rules, with no screen. `wanted` says what a regular asks for on a visit, `judge` marks a cup, `stepTogo` is the one reducer over a shift (opening, serving, closing, done) |
| [`drinks.ts`](drinks.ts) | The menu as a table: five drinks with their price, temperatures and colours |
| [`regulars/`](regulars) | One file for each regular (`claude.ts`, `muse.ts`, `grok.ts`) with their usual, their favourite sticker, their patience and every visit, plus `index.ts` that lists them |
| [`days.ts`](days.ts) | The three days: weather, name, and the forecast that hints at what people will ask for |
| [`types.ts`](types.ts) | The small shared words: levels, temperatures, stickers, and the marks a cup can miss |
| [`card.ts`](card.ts) | The game's card: name in five languages, one player, no play, no score |
| [`page/`](page) | The game on screen. It imports nothing of the cafe, and the page that carries it installs a host (`host.ts`) for the language and for where the pictures are served |

Inside `page/`, `game.ts` is the loop and the input, `ui.ts` builds the buttons, the cards and the notebook, `street.ts` paints the window and the street, `cup.ts` paints the cup, `sprites.ts` draws the guests and the barista from the sheets, `style.ts` is the stylesheet, and `messages.ts` holds every line the page says in five languages.

It has no pictures of its own. The guests are BARISTA BLAST!!'s, from [`../barista-blast/art`](../barista-blast/art), which the cafe serves at `/art/blast/`. The barista is the cafe's service sheet (`/art/barista/dots-service.webp`). The street borrows BARISTA BLAST!!'s palette and painters.

## How a shift plays

- **The line.** Guests come up the street by the clock and queue at the window, three of them in sight. The one at the front is served first. A guest's patience does not run while they walk up.
- **The order.** A regular says it in full, or leans on the notebook. "Same as last time" is their last visit's order, and "the usual" is the order in the notebook. Either may come with one change, like "but hot". Muse's "same as last time" and her "usual" are not the same drink.
- **The cup.** Pick a drink, then hot or iced, sweetness and ice, then hold the pour button until the coffee reaches the printed line for that ice. More ice leaves less room, so the lines are at 88, 72 and 56 of 100, and a fill within 7 of the line counts. Past 100 it spills, and a spilled cup can only be tossed. Then a lid, a sleeve (hot cups only) and a sticker.
- **The verdict.** Three stars for a perfect cup, one fewer for every mark missed, never fewer than one for the right drink, and none for a wrong drink. The tip is a share of the price by stars. A cup with three stars earns a heart, and so does a cup with at least two stars that carries the regular's favourite sticker.
- **The notebook** shows each regular's face, hearts, what each past visit asked for once it is served, and the story lines that perfect cups have unlocked.

## Add a drink

Add a row to the table in [`drinks.ts`](drinks.ts) with a name in five languages, a price, its temperatures and the colours of its layers, top to bottom. The page lists whatever is in the table. Run `npm test` to check the data.

## Add a regular

1. Copy a file in [`regulars/`](regulars) and give it a new `id` and `look`. The look must be one that BARISTA BLAST!!'s poses have.
2. Write their `usual`, their `favourite` sticker, their `patience` in seconds, and their visits. A visit has a day, a time in seconds after the window opens, how they ask, what they say, what they say after a perfect cup, and optionally a story line.
3. Add the regular to the list in [`regulars/index.ts`](regulars/index.ts).

The types require every line in all five languages. `data.test.ts` checks that every wanted order is legal, that a "same as last time" never comes on a first visit and really changes the order, that visits come in order across the days, and that every day has someone at the window.
