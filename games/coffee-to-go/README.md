# Coffee To Go

Run a takeaway window for one season. Make the first hot Americano by hand, then decide which jobs to hand off. Daily sales goals unlock new drinks. After closing, spend the season’s takings on equipment and furnishings. The first five days are guaranteed. Keep meeting the daily goal to stay open longer. The leaderboard ranks completed seasons by gross takings, including tips.

一人經營的外帶咖啡攤。親手做好第一杯熱美式，打烊後用營收買定量咖啡機，再請住民幫忙收銀、開第二吧台。每天達標還能免費解鎖新飲品。前五天保證營業，之後每天達標就能續開。排行榜採計整季營收，包含小費，購買設備不會扣分。

## The files

| File | What it is |
| --- | --- |
| [`rules.ts`](rules.ts) | The rules, with no screen. `planDay` draws a day's guests from the game's seed, `madeAs` names what a cup is, `judge` marks it, `stepTogo` is the one reducer over a shift (opening, serving, closing, done) |
| [`drinks.ts`](drinks.ts) | The bench as tables: what pours, what pumps, the tools the kiosk earns, and the menu, where a drink is a row that says which of those it takes |
| [`guests.ts`](guests.ts) | The people who come: their look, their patience, and what they say to a perfect cup |
| [`shop.ts`](shop.ts) | Equipment prices, the order in which stations open, and the full list of purchases |
| [`upgrades.ts`](upgrades.ts) | What the takings can buy after closing: the awning, marked cups, the neon sign and the string lights, each with its price and what it does |
| [`days.ts`](days.ts) | The five days: weather, how many come, how many of them want it hot, and the forecast that hints at that. `dayAt` gives the days after the fifth, which repeat the last three with the last day's crowd |
| [`types.ts`](types.ts) | The small shared words: hot and iced, and the marks a cup can miss |
| [`log.ts`](log.ts) | A whole game as the moves that changed it, one letter and at most one number each. `tape` writes it down as the page plays, `replayTogo` plays it again from the seed |
| [`versions.ts`](versions.ts) | Every rules version a game can still be played again under, and `togoPlay`, how the cafe's `rescore` reads them |
| [`season.ts`](season.ts) | A plain barista who plays a whole season, for tests and tools |
| [`card.ts`](card.ts) | The game's card: name in five languages, one player, and the season's takings as its score |
| [`page/`](page) | The game on screen. It imports nothing of the cafe, and the page that carries it installs a host (`host.ts`) for the language, for where the pictures are served and for the cafe's furniture |

Inside `page/`, `game.ts` is the loop and the input, `ui.ts` builds the bench, the till and the cards, `ticket.ts` turns an order and a cup into the steps shown under the window, with one large line over them that says what to do next, `sound.ts` makes every sound from oscillators, `style.ts` is the stylesheet, and `messages.ts` holds every line the page says in five languages.

## The picture

The picture is one three.js scene on one canvas, seen from the barista's own eyes: you stand inside the kiosk and look out of the takeaway window. The game talks to it only through the small interface in `picture.ts` (who stands in the line, which cup is on the bench, what waits in the carrier, what the weather is, where the barista has turned, who works behind the counter, where a head is on the canvas), so the rules and the pace never touch three.js, and the tests run with a stand-in picture and no WebGL.

| File | What it is |
| --- | --- |
| `scene3d.ts` | The scene: renderer, sky and light, camera and its two framings, the rain, and the hand-over. Loaded only where the browser has WebGL |
| `kiosk3d.ts` | The near layer: counter, the wall with the window, awning, hanging sign, and the cafe's furniture on the counter. What the kiosk earns stands there from the day it is earned (the cold brew tower, the caramel and chocolate bottles, the pour-over station), and so does the carrier while it holds cups |
| `avenue3d.ts` | The far layers: pavement and road, the Taipei shop row, trees, lamps, scooters, far towers, the tall landmark and the clouds, all from BARISTA BLAST!!'s own pieces |
| `crowd3d.ts` | The people: the guest at the window, the line of up to five behind them, the guest who has just left, and strangers across the road, as flat figures cut from BARISTA BLAST!!'s sheet of poses. Those who wait breathe and lean out to look, one who has waited too long stamps under a temper mark, and a perfect cup gets a jump |
| `cup3d.ts` | The cup and everything that happens to it: a paper cup or a clear one with ice, the band to pour to, the espresso spouts, the pump bottle, the jug, the cold brew tap, the dripper with its bloom, a poured heart, drizzle and cream, a spill past the rim, steam, and the lid, sleeve and straw |
| `look.ts` | Plain data with no three.js: how each weather lights the scene, where the camera stands for each framing, and what a cup of the rules shows |
| `sprites.ts` | The sheet of poses, loaded once |

The weather is the day: sun, rain or a clear dusk, each with its own sky, light, fog, wet pavement and glowing lamps. The light follows the clock: from a third of the way in it turns toward the weather's evening, so a sunny day ends golden, a rainy one dim and a dusk in the night, and the lamps come up as it does. A spill jolts the view, a served guest shows how they liked it over their head and sips a cup they liked as they go, coins fly to the takings, and the stars pop in one by one. What the shop sold stands in the picture from the next morning. The camera looks out of the window until a cup is on the bench, then tips down onto the cup. The guests' words are HTML over the canvas, over their head or docked at the top while the camera is on the cup, so they read in every language. Where the browser has no WebGL the window stays blank and the game still plays.

It has no pictures of its own. The guests and the street are BARISTA BLAST!!'s, from [`../barista-blast/art`](../barista-blast/art), which the cafe serves at `/art/blast/`, and from its models. The furniture comes from the cafe, through the host.

## How a shift plays

- **The goal.** Each day opens with a takings goal: the price of everything the day's guests will ask for, and a tenth more, so it takes every cup sold and a few tips. A day that makes it brings the next tool the morning after: the cold brew tap, the caramel pump, the dripper, the chocolate pump.
- **After the fifth day.** A fifth day that makes its goal is not the end. The window opens again the next morning, the goal asks for a twentieth more each day, and the game ends on the first day that misses it.
- **The clock.** A clock beside the takings counts down to closing time, 35 seconds after last call, which is when the last guest of the day sets out. At closing time the guest at the window is still served, and everyone behind them goes home with nothing. The day closes when the window is empty.
- **The rush.** From the second day, the guests in the middle of the day come close together. After the rush nobody comes for 25 seconds on top of the usual gap: a breath to catch up the line in.
- **Fever.** Every fourth perfect cup in a row sets off a fever for 10 seconds, and every tip in it is doubled. A cup that is less than perfect ends it.
- **The line.** Guests come up the street by the clock and queue at the window, three of them in sight. Who comes and what they ask for is drawn from the game's seed, so no two games are the same, and the rules never roll a die of their own. A guest's patience does not run while they walk up. One who has stood there for twice their patience walks off, and the sale is lost.
- **The order.** A drink, hot or iced, how many shots, how many pumps. "Iced latte, two shots, one pump of syrup."
- **Several cups.** From the second day a guest may ask for two cups, and later three. Each cup that is not the last goes into the carrier, and the last goes out of the window with the rest. The guest waits a little longer for each cup more, pays for them all at once, and is as pleased as the worst cup.
- **The cup.** A paper cup for hot, a clear one with ice for iced. A tap on the machine is one shot. Water, milk and the cold brew tap pour while the button is held, and the cup is full where the pink band is, at 85 of 100, give or take 7. Past 100 it spills, and a spilled cup can only be tossed. A tap on a bottle is one pump. Then the lid.
- **What the hands make.** Espresso and water is an americano. Espresso and milk is a latte, with caramel a caramel latte, with chocolate a mocha. The tap alone is a cold brew. Water through the dripper is a pour-over, poured in three stages with a rest at each band. A hot latte may have a heart poured into it: press once to start the swing and once to stop it in the middle.
- **The verdict.** Three stars for a perfect cup, one fewer for every mark missed (hot or iced, shots, pumps, a wrong bottle, the fill, a rushed pour-over, the lid, the wait), never fewer than one for the right drink. The wrong drink earns none and is not paid for. The tip is a share of the price by stars. A heart adds to it, and so does every perfect cup in a row before this one.
- **The till.** A guest pays by card, or hands over cash, and then the change is counted out in coins of 100, 10 and 5 and handed over. The till shows the price, the cash and what has been counted, not what the change comes to: that sum is the barista's. Change that comes short and the guest asks for the rest; change past what was owed is gone from the till. Either ends the run of perfect cups. Only the guest at the front of the line waits, and one who is paying has their cup, so nobody's patience runs at the till.
- **Pests and the squeaky hammer.** From the second day about one guest in six is a pest 💢 with half the patience. The hammer on the window bonks the guest there: a pest calms down 💫, waits from the start again at their full patience, and pays for their cups but tips nothing. A guest who did nothing walks off with nothing, and the run of perfect cups ends. The first guest of a day is never a pest.
- **The residents behind the counter.** Two residents keep the bench stocked: one the beans (12 shots), one the milk (320 hundredths of a cup). A shot takes a shot of beans and milk pours only while there is milk. When either runs low, its resident goes out of the back door and comes back 6 seconds later with it full. From the second day each resident nods off once a day (twice from the fourth) at a time drawn from the seed, and fetches nothing until woken by a tap on their chip or 30 seconds go by. The arrows on the window turn the barista to the bean corner on the left or the milk corner on the right, to watch them; the cafe can pass its own residents through the host's `crew`.
- **The shop.** After closing, what is in the till can buy upgrades, once each: an awning (guests wait a quarter longer), marked cups (a wider band to pour to), a neon sign (tips a quarter bigger) and string lights (a fever one perfect cup sooner). The total at the end counts everything taken in, whatever was spent.

## Growing the shop

The till carries over between days in one season. Furnishings remain optional at every stage. The shop shows the next station, what it does and how much more you need. Equipment appears at the counter the following morning.

| Purchase | Cost | What changes |
| --- | ---: | --- |
| Auto brewer | 200 | Choose the right empty cup and tap once to pull the shots and fill to the line. Syrup, art, the lid and handover are yours. Manual brewing is always available. Pour-overs still use the dripper. |
| Staffed till | 420 | The bean keeper handles payment and exact change when free. If they are fetching stock or asleep at handover, finish the transaction yourself. |
| Second bar | 800 | Before taking a cup on a multi-cup order, ask the milk keeper to start another eligible drink. The first order each day includes an extra latte. Two more guests arrive in the rush. A pair you can split takes one arrival slot. The second station takes 2.4 seconds while you work on your own cup. |

Both stations draw from the same beans and milk. The second station reserves ingredients when the task starts. Its cup goes into the carrier, and the player hands over the completed order once. A departing guest cancels any unfinished second drink. The closing card counts metered cups, staff checkouts and second-bar cups separately. A new season starts with a hand-operated stand.

## Sharing a season

When a season ends, `ended` carries the season as a [`Receipt`](../kit/receipt.ts): the shop stage, takings, days that made the goal, cups, perfect cups and the best season, with Muse and Claude at the side. The closing card offers "Share this season" when the carrying page passes `share`, and the page draws the picture with the kit's `drawReceipt`.

## The board

The rules draw everything from the seed and change only through `stepTogo`, so a seed and the moves are the whole game. The page writes every move that changed the game into a tape, joining ticks in a row, and pours of one liquid in a row, where that plays the same. When the season is over, `ended` hands the page that carries the game the rules version, the seed and the log. A day of good play writes about a thousand characters (measured over six days in Chromium); a log may be 32,000.

The cafe hands out signed tickets, each a seed, and plays a log handed in again through `rescore` with `togoPlay`: the score is the takings that come out, and only for a season that is over. `seconds` is the least time those moves can have taken, a tenth of a second for each step of the clock and a third of that in a lull, so a season handed in faster than that is turned away.

Version 6 adds metered brewing (`f`), delegation (`j`) and equipment (`u4` through `u6`). Versions 3, 4 and 5 keep their original logs and rules. When changing how a recorded game plays, copy `rules.ts` and `log.ts` aside as frozen, add them to `versions.ts`, then raise `TOGO_VERSION`.

## Add a drink

Add a row to the menu in [`drinks.ts`](drinks.ts) with a name in five languages, a price that is a multiple of five, its temperatures, the shots and pumps a guest may ask for, what is poured and which bottle sweetens it. If it needs a tool, add the tool to `tools` and write its lesson in `page/messages.ts`. No two rows may be made the same way, since a cup is named by what went into it. Run `npm test` to check the data.

## Add a guest

Add a row to [`guests.ts`](guests.ts): a look that BARISTA BLAST!!'s poses have, a name, a patience in seconds, and what they say after a perfect cup in five languages.
