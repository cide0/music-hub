# Pressing – Page Plan

Dec 3, 2026 · @Elias

## Overview

Pressing is a new page (`/pressing`, tab **Pressing** after Collection) where the user builds their own records out of parts and presses them. It is separate from the Store's Mystery Vinyl and the Wheel of Fortune: its records are built from items rather than unboxed or won whole, and none of it draws on `vinyl-catalog.js`'s pick.

The loop:

1. **Rate an album** anywhere in the app, attend a concert, put a setlist on a playlist, listen to an album, or win it on the Wheel of Fortune. Each drops one random **item** (a base, a pattern, an effect or a broken shard of a record, all from what the vinyl script already draws). Duplicates are possible and stack.
2. **Build** on the page's circular **mold**: drag parts in (tap on phones), stack and rotate them, piece shards together.
3. **Press vinyl**: a record-press animation plays, the parts and 500 coins are used up, and the new record lands in **Your pressings** with a blank "test pressing" label.
4. **Press onto an album** (straight after pressing, or later from Your pressings): the shared album picker lists the album history, the cover becomes the label and sleeve, and the record moves into the **Collection** like any other vinyl.
5. The Collection gets a **Custom** filter beside All and Exclusives.

The page sits behind the usual Spotify-login gating, works on phones, and everything is stored under the existing `store` key.

## New vinyl colours (whole app)

Built first, before the Pressing page: 19 new solid colours and Coke Bottle Clear join every vinyl colour list in the app. The Mystery Vinyl's catalog grows from 3,282 to about 12,287 records, the Pressing page gets 299 more parts, and Discogs releases draw in their real colour instead of the nearest old one ("Coral" is drawn orange today).

Each colour is a `--vinyl-*` token in `variables.css` (hex below is the suggestion, tuned in the browser), a name in `vinyl-catalog.js`'s `COLOR_NAMES`, and words in `vinyl.js`'s `COLOR_WORDS`, phrases before single words as now ("rose gold" before "rose" and "gold"):

| Colour | Token | Hex | Discogs words it takes over |
| --- | --- | --- | --- |
| Coral | `--vinyl-coral` | #FF6F61 | coral (was orange) |
| Peach | `--vinyl-peach` | #FFB38A | peach, apricot (was orange) |
| Amber | `--vinyl-amber` | #F0A202 | amber, honey (was gold) |
| Butter | `--vinyl-butter` | #F7E7A1 | butter, pale yellow |
| Rust | `--vinyl-rust` | #9E3B1B | rust, burnt orange (was bronze) |
| Rose Gold | `--vinyl-rosegold` | #E3A99A | rose gold; drawn as metal (`SHINY`) like gold, silver, bronze |
| Tan | `--vinyl-tan` | #C8A27A | tan, camel, caramel (was brown) |
| Forest Green | `--vinyl-forest` | #1F4D2E | forest green, bottle green (was green) |
| Emerald | `--vinyl-emerald` | #009B77 | emerald, jade (was green) |
| Sage | `--vinyl-sage` | #9CAF88 | sage |
| Turquoise | `--vinyl-turquoise` | #30D5C8 | turquoise, aqua, cyan (was teal) |
| Petrol | `--vinyl-petrol` | #0E5E6F | petrol, dark teal |
| Cobalt | `--vinyl-cobalt` | #0047AB | cobalt, royal blue, electric blue, sapphire (was blue) |
| Periwinkle | `--vinyl-periwinkle` | #8F9BFF | periwinkle, cornflower |
| Indigo | `--vinyl-indigo` | #3B2F8F | indigo (was navy) |
| Plum | `--vinyl-plum` | #5B2A4E | plum, eggplant, aubergine (was purple) |
| Hot Pink | `--vinyl-hotpink` | #FF3EA5 | hot pink (was magenta) |
| Dusty Rose | `--vinyl-rose` | #C9898F | rose, blush, dusty pink (was pink) |
| Charcoal | `--vinyl-charcoal` | #3A3D42 | charcoal, slate, graphite (was grey) |
| Coke Bottle Clear | `--vinyl-cokebottle` | #CFE8D5, see-through | coke bottle (was plain clear); see-through only, like Clear |

The pale ones (Peach, Butter, Sage, Tan, Periwinkle, Dusty Rose, Rose Gold, Turquoise) join `LIGHT_COLORS`, so figures drawn on them stay dark.

**Mystery Vinyl catalog (`vinyl-catalog.js`), about +9,005 records:**

| Family | Added | How |
| --- | --- | --- |
| Marble, Swirl, Splatter, Colour Smash, Starburst, Half & Half, Stripes, Colour In Colour | +8,816 | all 19 join `PAIRS` (20 → 39 colours): 380 → 1,482 pairs per family |
| Lava Lamp | +90 | `TINTS` +10; lamps + Plum, Indigo, Charcoal, Forest Green; wax + Coral, Amber, Turquoise, Hot Pink, Peach, Butter |
| Glitter | +20 | records + Emerald, Cobalt, Plum, Charcoal; Rose Gold glitter beside gold and silver |
| Solid | +19 | every new colour |
| Liquid Filled | +12 | 7 liquids, 3 with glitter, Tan and Dusty Rose sand |
| Translucent | +11 | `TINTS` + Amber, Emerald, Turquoise, Cobalt, Hot Pink, Dusty Rose, Plum, Coral, Petrol, Periwinkle; Coke Bottle Clear |
| Metallic | +8 | Emerald, Cobalt, Hot Pink, Turquoise, Plum, Charcoal, Coral, Indigo |
| Pearlescent | +8 | Dusty Rose, Coral, Peach, Turquoise, Plum, Emerald, Periwinkle, Butter |
| Smoke | +5 | Emerald, Cobalt, Plum, Amber, Charcoal |
| Peppermint | +5 | Emerald, Cobalt, Hot Pink, Coral, Turquoise |
| Galaxy | +4 | Indigo & Plum, Plum & Hot Pink, Charcoal & Turquoise, Cobalt & Periwinkle |
| Zoetrope | +4 | Charcoal, Cobalt, Emerald, Plum |
| Neon | +3 | Neon Coral, Neon Turquoise, Neon Amber |

Rainbow, Glow In The Dark, Picture Disc and the wheel exclusives don't change. The Mystery Vinyl still rolls a family first, so the bigger two-colour families gain variety, not odds. The Collection's "of N collected" rises with the catalog's size on its own.

## Earning items

An item is one roll of the catalog below: a part, or (rarely) a shard. Five places hand them out, each with the same roll, the same flight to the navbar and the same New label on the page.

| Source | Items | Limit | Coins it pays as well |
| --- | --- | --- | --- |
| Rating an album | 1 | the first rating of each album | none (as now) |
| Attending a concert ("I'm attending", Concerts page) | 1 | once per concert | 1,000, once per concert (as now) |
| Putting a setlist on a playlist (Setlists page) | 1 for the whole setlist | once per setlist | 50 per song added, every time (as now) |
| Listening to an album (Collection's record player) | 1 per 10 minutes listened | none | 5 per 20 seconds (as now) |
| Wheel of Fortune | 1, in place of the 750 coins slice | per spin | none; the slice no longer pays coins |

### Rating an album

Every album pays one item, the first time it gets a rating (1–100), on whatever page that happens. Today that is four places:

| Where | Code |
| --- | --- |
| Albums: "Add to history" confirm after a suggestion | `album-suggester.js` listened modal |
| Albums: manual "add to history" modal | `album-suggester.js` add modal |
| Albums: history rating pill (Edit rating) | `album-suggester.js` → `ratingDialog` |
| Collection: a card's rating pill | `collection.js` `editRating` |

**Once per album:** the album's Spotify id is recorded as `part:album:<spotifyAlbumId>` in `store.rewarded` (the list `earnOnce` already uses), in the same `store` write that adds the item. So editing a rating, clearing and re-entering it, tearing the entry out of the history and adding it back, or the album showing up twice in the history never pays again. Saving an empty rating pays nothing.

**Albums already rated (one-off backfill):** on the first page load after the update, inside MusicHub.sync.ready (so a backfilled flag synced from another device is seen first), `vinyl-parts.js` pays one item for every distinct album in the history that already has a rating, marks each `part:` key and sets `pressing.backfilled`, all in one `store` write. Instead of one flight per album, a single card says "12 items from albums you've already rated" and the Pressing tab's badge shows 12. The flag travels with the Drive sync, so a browser that receives it never backfills again; two browsers backfilling before they sync can't double up, as the newer `store` wins.

Only ratings are backfilled. Concerts already marked attending and setlists already put on a playlist before the update give no item; those sources pay only for what happens after it.

### Attending a concert

Marking a concert "I'm attending" on the Concerts page keeps paying its 1,000 coins once (`earnOnce('concert:<id>')` in `concert-date-fetcher.js`, unchanged) and now also gives one item, once per concert under `part:concert:<id>`. Both fly out of the concert card: the coins to the balance, then the item to the Pressing tab. Unmarking and marking again pays neither twice.

### Putting a setlist on a playlist

Adding a setlist's songs to a playlist on the Setlists page keeps paying its 50 coins per song as each song turns gold. Once the last song's coins are off, one item flies out of the Add button for the whole setlist, recorded under `part:setlist:<setlist.fm id>`. Adding the same setlist again, to the same or another playlist, still pays its song coins but no second item.

### Listening to an album

On the Collection's record player, every full 10 minutes of an album playing (counted exactly like the listening coins: in one-second ticks while Spotify plays it and the page is in front) gives one item, flying out of the record on the turntable. The count runs across albums and visits: the remainder is stored (`pressing.listenMs`) once a minute and when playback stops, so 6 minutes today and 4 tomorrow make one item. There is no daily limit. Only the Collection's record player counts: the Albums page's turntable gives no items, as it gives no listening coins today. The listening coins keep coming as now. The item's sound there follows its own Settings switch, "Item sound while playing an album" (see The flight to the navbar).

### Wheel of Fortune

The 750 coins slice (`coins-750`, 17.5%, common) becomes **Pressing Item** (`{ id: 'item', kind: 'item', weight: 17.5, tier: 'common', label: ['Pressing', 'Item'] }`), same size, place and colour. Landing on it rolls an item; the wheel's result shows its preview and name ("Coral Marble", or "Shard · Quarter of Black & White Marble" with the gold glow), then it flies to the Pressing tab. A shard won here gets the wheel's "good" celebration instead of "common". COIN\_SHOWERS' 750 row goes, as no slice pays 750 any more.

### The roll

Two rarity groups, no tiers. Each drop is a shard 5% of the time and a part 95% of the time; within its group, every item has the same chance.

| Group | Items | Chance per drop | Chance of one specific item |
| --- | --- | --- | --- |
| Parts (bases, patterns, effects) | 700 | 95% | 1 in 737 |
| Shards | 3,000 | 5% (1 drop in 20) | 1 in 60,000 |

So a specific shard is about 81 times rarer than a specific part. Because parts are picked evenly, a part is a pattern about 75% of the time, a base 17% and an effect 8%. The 5% is one constant (`SHARD_ODDS` in `vinyl-parts.js`) to tune after trying it.

### The flight to the navbar

Every item, from any source, travels the way coins do: `MusicHub.vinylParts.grant(source, key, { from })` stores it straight away, then a small item card (its mini preview, a soft purple glow for a part or a gold glow with sparkles for a shard) bursts out of `from`, the element it was earned at, and flies along the coins' curve (`wallet.js`'s burst-then-pull-in path, quicker as it nears) to the word **Pressing** in the navbar, shrinking as it goes, with the item sound below. The tab's label pops as it lands, and its badge counts up ("3"). Several items in one go (the backfill) fly as a short stream, at most 10 cards, the badge counting the rest. When coins come from the same action, the coins fly first and the item follows as they land. Items from different sources at once (a listening item during a wheel spin) queue and fly one after another. If the element an item was earned at is gone or off-screen (a modal that closed after saving a rating), the card starts from the middle of the screen. On phones, where the tabs fold into the hamburger menu, it flies to the hamburger button, which carries the badge. Reduced motion: no flight, the badge just counts up. The badge clears when the Pressing page is opened. It is drawn by the navbar's inline script from store.pressing.unseen before the first paint, like the coin balance, so it never pops in. Each item received is also announced to screen readers through a polite live region ("New item: Coral Marble").

**The item sound:** every item, wherever it is given (all five sources, a trade-up, the backfill's stream once), plays its own sound, as recognisable as the coins' clink and the bought spin's whoosh-and-chime. As the card leaves: a soft vinyl pop (a needle dropping into a groove, with a breath of crackle) and an airy rising whoosh that follows the flight. As it lands on the Pressing tab: a warm two-note bell, root then fifth, a little detuned like a music box. A shard adds a third, higher note and a glittering shimmer tail, so a shard is heard before it is seen. Synthesised in `sfx.js` as `MusicHub.sfx.item({ shard })` on the shared audio output (`MusicHub.wallet.audioOutput()`), so Settings' **Sound effects** switch silences it like every other sound. A stream of several items plays one launch and one landing chime per card, at most 10.

**Its own switch while playing an album:** Settings' Sounds section gets a third switch under "Coin sound while playing an album": **Item sound while playing an album** (`listenItemSound` under the `settings` key, on by default). Off, items earned in the Collection's Play view (the 10-minute listening item, or a wheel spin made there) still fly in, without their sound. It is independent of the coin switch, and like it, greyed out but keeping its choice while Sound effects is off. Everywhere else the item sound always plays.

## The parts catalog

3,700 different drops in two rarity groups: **700 parts** (bases, patterns, effects), all equally common, and **3,000 shards**, all equally rare and far rarer than any part. Everything is built from what `vinyl.js` already draws; the only new geometry is the shard outlines. Colours are the 43 solid colours (the 24 of today plus the 19 new ones above), Clear and Coke Bottle Clear. One more base, **Standard Black**, is always on the shelf, unlimited and never dropped, so the very first item can already be pressed. The droppable Black base looks the same and stays in the catalog on purpose: it counts towards the collected number and works as a spare for trading up.

| Group | Category | Count |
| --- | --- | --- |
| Parts | Bases: the record's body, colour and material | 118 |
| Parts | Patterns: a catalog pattern in one colour, over the base | 523 |
| Parts | Effects: the catalog's glitter and sheens, over the whole record | 59 |
| Shards | A broken piece of a catalog record, placed in the mold | 3,000 |

### Bases (118)

- **Solid (43):** today's Black, White, Cream, Grey, Silver, Gold, Bronze, Red, Oxblood, Orange, Yellow, Green, Lime, Mint, Olive, Teal, Blue, Navy, Baby Blue, Purple, Lilac, Pink, Magenta, Brown, plus Coral, Peach, Amber, Butter, Rust, Rose Gold, Tan, Forest Green, Emerald, Sage, Turquoise, Petrol, Cobalt, Periwinkle, Indigo, Plum, Hot Pink, Dusty Rose, Charcoal.
- **Translucent (24):** the catalog's 22 tints ("Turquoise Translucent"), Clear and Coke Bottle Clear.
- **Metallic (18):** the catalog's list, "Cobalt Metallic".
- **Pearl (20):** the catalog's list, "Dusty Rose Pearl".
- **Neon (11):** Neon Pink, Lime, Yellow, Orange, Magenta, Blue, Purple, Teal, Coral, Turquoise, Amber.
- **Black Ice (1)** and **Glow in the Dark (1)**.

### Patterns (523 = 12 patterns × 43 colours + 7 rainbow)

The patterns `vinyl.js` draws for the catalog's two-colour records, drawn in the pattern's colour over a transparent background, so they sit on any base and on each other ("Gold Marble" on a Teal base looks like the catalog's Teal & Gold Marble). Each of these 12 comes in all 43 solid colours: Marble ("Coral Marble"), Swirl ("Navy Swirl"), Splatter, the splash dots ("White Splatter"), Half & Half ("Red Half"), Colour In Colour, the core round the label ("Butter Core"), Stripes ("Pink Stripes"), Smash ("Teal Smash"), Starburst ("Amber Starburst"), Smoke ("Plum Smoke"), Peppermint ("Emerald Peppermint"), Lava ("Hot Pink Lava"), Galaxy, with its stars ("Indigo Galaxy"). Plus the catalog's 7 rainbow ones: Rainbow Marble, Swirl, Splatter, Stripe, Smash, Lava and Starburst.

### Effects (59)

- **Glitter (44):** plain (white sparkle) and one in each of the 43 solid colours, "Rose Gold Glitter".
- **Sheens (3):** Metallic Sheen (brushed metal), Pearl Sheen, Clear Gloss (the light through a see-through record).
- **Neon Glow (11):** the 11 neon colours.
- **Glow Coat (1):** the glow in the dark, over whatever is under it.

### Shards (3,000 = 10 shapes × 300 source records)

A shard is a broken piece of a whole Mystery Vinyl record, drawn by `vinyl.js` exactly like that record: "Quarter wedge of Black & White Marble", "Bite of Neon Coral".

**Shapes (10):** Half wedge, Third wedge, Quarter wedge, Sixth wedge, Eighth wedge (all with jagged break edges), Outer ring half, Inner ring (the whole band round the label), Lightning Crack (a zigzag half), Bite (a chunk out of the rim), Splinter (a thin sliver from label to rim).

**Source records (300),** a fixed list named record by record in `vinyl-parts.js`, so later catalog growth never changes the shard count:

| Catalog family | Records | Shards | Which |
| --- | --- | --- | --- |
| Solid | 43 | 430 | all, "Petrol" |
| Glitter | 36 | 360 | all, "Plum With Rose Gold Glitter" |
| Translucent | 24 | 240 | all, "Coke Bottle Clear" |
| Lava Lamp | 26 | 260 | plain "Lava", the 22 tinted ("Amber Lava"), and Black & Orange, Navy & Lime, Plum & Hot Pink Lava |
| Pearlescent | 20 | 200 | all, "Periwinkle Pearl" |
| Metallic | 18 | 180 | all, "Emerald Metallic" |
| Smoke | 14 | 140 | all, "Charcoal Smoke" |
| Peppermint | 13 | 130 | all, "Cobalt Peppermint" |
| Neon | 11 | 110 | all, "Neon Turquoise" |
| Rainbow | 11 | 110 | all, "Rainbow Swirl" |
| Galaxy | 10 | 100 | all, "Plum & Hot Pink Galaxy" |
| Glow In The Dark | 1 | 10 | "Glow In The Dark" |
| Marble, Swirl, Splatter, Colour Smash, Starburst, Half & Half, Stripes, Colour In Colour | 9 each = 72 | 720 | the 9 classic pairs below, in each family's own wording |
| Starburst extra | 1 | 10 | "Sunburst" |

The 9 classic pairs for the two-colour families: Black & White, White & Black, Black & Red, Black & Gold, Red & White, Blue & White, Purple & Pink, Teal & Orange, Turquoise & Coral, so "Black & Gold Swirl", "White With Black Splatter", "Turquoise In Coral". Picture discs, zoetropes, liquid-filled records and wheel exclusives never become shards.

## The mold: building a vinyl

The page has two columns: the mold with its name as the heading (clicked to type one), its preview and Press button on the left (on top on phones), and a panel on the right (below on phones) whose two tabs switch between the **Parts shelf** (as tall as the mold's column, about three rows of tiles, scrolling within; the panel keeps that height whatever it shows) and **Your pressings** ("Your pressings · 3"). The recipe runs across the full width under both, its layers side by side. The panel opens on the shelf; the chosen tab is remembered for the visit only.

&#91;embedded content: Pressing page layout on desktop · phones put the tabbed panel under the mold\]

**The mold** is a round press bed, as big as the column allows (max \~440px), showing the record live as it is built, standing still so parts are easy to place (it spins in the press result and in Your pressings): base, then patterns, shards and effects in that order, with grooves and the sheen on top. The label in the middle is a blank white "Test Pressing" label; the album's cover only arrives when the record is pressed onto an album. Before anything is placed, the bed shows Standard Black with a dashed outline and "Drag parts here".

**The parts shelf** has tabs for Bases, Patterns, Effects and Shards, each with its count ("Shards 14"), plus a search field (name, colour, family), the collected count like the Collection's ("312 of 3,700 collected": every distinct item ever received, duplicates counted once; it never goes down when items are pressed or traded away), a Trade up button and a **New** toggle that shows only new items. Each tile shows a small rendered preview (a mini disc, or the shard on its own), the name, "×3" when there are several, and a thin bar along its bottom, accent purple for a part and gold for a shard. Parts already in the mold are counted out ("×2 left"); a tile at 0 is greyed out. Tiles are sorted new first, then in catalog order (by kind, then by the catalog's colour order). Empty shelf: "Earn items by rating albums, attending concerts, adding setlists to playlists, listening on your record player or on the Wheel of Fortune" with a link to Albums.

**New label:** every item received since the user last left the Pressing page wears a **New** tag in its tile's top-left corner (the Concert cards' "New" tag, gold on a shard), with "×2 new" when more than one copy is new. Each shelf tab adds how many new items it holds ("Patterns 41 · 3 new"), and the page opens on the first tab that has any. A tile's tag goes as soon as one of its copies is placed in the mold; the rest go when the user leaves the page, so they are new for exactly one visit. Opening the page clears the navbar badge. An item that arrives while the Pressing page is open (a Wheel of Fortune spin from the navbar) still flies to the tab, but lands straight on the shelf with its New tag and doesn't count on the badge.

**Adding parts:** drag a tile onto the mold (pointer events, so mouse, pen and touch alike), or tap/click a tile, or Enter on a focused tile, which drops it in. Drop rules per slot:

| Slot | How many | Dropping one more |
| --- | --- | --- |
| Base | 1 | replaces it, the old one goes back to the shelf |
| Patterns | as many as fit | refused with a shake and "6 layers max" |
| Shards | as many as fit | refused the same way |
| Effects | as many as fit | refused the same way |

At most **6 layers** in all, refused with "6 layers max"; the base counts unless it's Standard Black.

**The recipe** across the page under the mold and the shelf shows everything placed side by side, top layer on the left (numbered, the base last, no heading), each row with its mini preview, name and an × that sends it back to the shelf. Clicking a row (or a part on the mold) selects it, outlined on the mold. The selected part can be:

- **Turned:** drag on the mold around its centre (the part follows the pointer's angle, snapping to 5°; Shift for free), or the ⟲ / ⟳ buttons in its row (15°), or the arrow keys. Every part turns but the base. The same effect can't go on twice (a second Gold Glitter is refused); patterns and shards can repeat.
- **Moved up or down** to any layer (dragging its card - a click only selects it - or Alt and an arrow key on it): patterns, shards and effects lie over each other in any order, so a shard can cover a glitter, or a pattern sit over a shard. Only the base stays at the bottom.

Shards are polar shapes: a wedge always runs from the label to the rim and a ring arc stays on its band, so turning is the only placement they need and they always fit the record. Where shards overlap, the upper one wins; where none lies, the base shows. Each shard edge gets a thin seam so the pieces read as fused together.

**Remix** (dice button) re-rolls the seeds of every pattern, shard and glitter, so the marbling, splatter and break edges come out differently; free and unlimited. **Clear** sends everything back to the shelf.

**Name:** a field above Press vinyl, filled in automatically from the parts as they change ("Teal Translucent With Gold Marble & 4 Shards") until the user types their own (max 40 characters; emptying the field brings the automatic name back). It is what the record is called in Your pressings and on its Collection card.

**Press vinyl** (primary button) needs at least one part from the shelf and costs 500 coins (PRESS\_PRICE in pressing.js), shown on the button as "Press vinyl · 500" with the coin icon. Without enough coins it is greyed out from the first paint, with "Not enough coins" under it, like the Store's offers; Standard Black alone can't be pressed, so every custom record costs at least one item.

**Draft:** the mold is stored as it changes, so leaving the page, reloading or switching device (via the Drive sync) keeps the half-built record; parts in the draft count as in use.

### Trading up duplicates

Five spare copies trade up into one new random item. A spare copy is any copy of an item beyond its first, not counting copies held by the saved new-vinyl draft or by parts being added to a pressed record, so the last copy of anything is never traded. Standard Black is not an item and never counts. The five can be all different or several copies of one item, parts and shards alike.

- **Trade up** (in the shelf's toolbar, beside the collected count) is disabled with "Needs 5 spare copies" until there are five. It opens the trade-up over the shelf: 5 empty slots in a row, and only tiles with spares ("×3 spare"). A click or tap puts one spare copy in the next slot (again for another copy of the same item); a click on a filled slot takes it back. **Auto-fill** fills the slots from the most-duplicated items first.
- **Trade up** (primary, enabled at five): the five items spin together into a glowing ball in the middle slot and burst into the new item, shown like the drop's card (purple glow, or gold with sparkles for a shard), which then drops onto its tile with a New tag. The five copies leave and the new item arrives in one `store` write. Free, no coins. Cancel or Escape leaves everything as it was. Each step has its own sound (see Sounds on the page).
- The result is rolled like any drop (95% part, 5% shard), so it can itself be a duplicate.

### Adding to a pressed record

Clicking a record in Your pressings loads it into the mold, with its Test Pressing label, a highlight on its card, and the mold's heading showing just its name, with a **New vinyl** button beside it to go back. Pressed records are final, so everything already on it is locked: its parts can't be removed, turned or moved, and the base can't be swapped (a lock icon in their recipe cards instead of the ×, ⟲ / ⟳ and the drag handle). Parts from the shelf can still be added as long as the usual limits leave room: 6 layers at most, old and new together; a full mold refuses with the same shake (a record pressed before the limit keeps its extra layers but takes no more). New parts can be turned, moved up or down past the locked ones in their stack, and removed again; Remix only re-rolls the new ones.

The button reads **Press again** and needs at least one new part. It costs 500 coins like any press, plays the same press animation, uses up the new parts, and updates the same record in Your pressings (same id, name and pressed date, the recipe grown); the result says "Updated in your pressings" with Press onto an album and Keep for later as usual.

Switching back to New vinyl or to another record, or leaving the page, before pressing again puts the added parts back on the shelf; nothing is used up until the press. The new-vinyl draft stays stored as it was the whole time. Records already on an album can't be added to from the Collection; removed from the Collection, they are back in Your pressings and can be.

While editing, a click on the heading renames the record straight away, Clear takes off only the new parts, and the price is the same 500 coins. After pressing a new vinyl the mold empties for the next one; after Press again it stays on the updated record.

## Press animation

About 4.5 seconds, modelled on a real record press, where a hot puck of vinyl is squashed between two stampers by steam and then trimmed. It plays over the mold in a dialog like the Mystery Vinyl's unboxing, one size throughout, with the Wheel of Fortune's round X greyed out until it ends.

1. **The puck (0.6 s):** every part in the mold slides in towards the centre and melts into a glowing orange puck, with a rising hum.
2. **The stamp (0.8 s):** a heavy round steel press plate, hanging from the polished steel rod of a hydraulic ram (the rod standing on a flange in the plate's middle), comes down from the top of the page (out from under the navbar), shrinking onto the puck. Plate and ram are real 3D under one camera, looking straight down from a little in front of the press: round parts stay circles, their thickness shows at their near edge, and the rod rises up the page, widening towards the camera. The plate slams onto the puck: a deep thud, the dialog shakes about 3px, white steam jets hiss out of the two vents bored into the plate's rim, left and right.
3. **Pressure (0.8 s):** a gauge beside the press sweeps up to the red; the glow under the plate pulses.
4. **Lift and trim (1 s):** the ram pulls the plate back up out of the top of the page and shows the finished record, still glowing hot, with a ragged ring of excess vinyl (the flash) round its edge. A trimming arm turning on the centre spindle goes once round with a whirr, its knife riding on the record's edge: behind it the flash comes loose piece by piece, a dark cut line runs along the edge and hot sparks flick off; then the loose ring drops off and falls away.
5. **Cool (0.7 s):** the orange heat fades into the record's real colours, a bright ping, and the sheen sweeps across.
6. **Result:** the record spinning slowly, its name, "Added to your pressings", and two buttons: **Press onto an album** (primary, opens the album picker straight away) and **Keep for later** (closes; the record flies to the Your pressings tab, whose count goes up).

The parts and the 500 coins are taken (the balance counting down), and the record stored in Your pressings, at step 1, all in one store write, so a reload mid-press loses nothing. All sounds are synthesised in `sfx.js` and follow Settings' Sound effects switch. With reduced motion, the mold cross-fades straight to the result.

### Sounds on the page

Every animation on the Pressing page has its own synthesised sounds, timed to its steps, built in `sfx.js` like the app's other sounds (Web Audio oscillators, filtered noise, envelopes; no audio files) and played on the shared output, so Settings' Sound effects switch silences them all: every one of them, the item sound included, gets its audio context from MusicHub.wallet.audioContext(), which returns null while Sound effects is off, so nothing is played at all.

| Moment | Sound |
| --- | --- |
| **Press: puck** | a low hum rising in pitch, with a soft sizzle as the parts melt in |
| **Press: stamp** | a deep thud with a short low boom, then steam hissing out (filtered noise, panned left and right with the jets) |
| **Press: pressure** | a tightening metal creak, the gauge ticking faster as its needle climbs |
| **Press: lift and trim** | a hydraulic hiss as the plate lifts, the blade's whirr sweeping once round (band-passed noise panned with it), a light clatter as the flash ring drops |
| **Press: cool** | a fading water sizzle, a bright ping as the colours come back, a soft shimmer with the sheen |
| **Press onto an album** | the cover landing on the label: a dull thunk, then a short sparkle with the flash |
| **Trade up: filling a slot** | a soft click, one step higher for each slot filled (five rising steps); taking one back plays it falling |
| **Trade up: the spin** | a whir gliding up as the five items circle faster, with a crackle of energy |
| **Trade up: fusing** | a short reversed swell, sucked into the glowing ball |
| **Trade up: the burst** | a bright pop, then the item sound's landing chime (with its shard notes for a shard) |
| **Mold: part dropped in** | a soft clack, like a puzzle piece seating |
| **Mold: drop refused** | two short low buzzes with the shake |
| **Mold: turning** | a tiny tick at every 15° passed |
| **Mold: Remix** | a quick shuffling rattle |

With reduced motion the press plays only its final ping and the trade-up only its burst and chime, as the animations are skipped.

## Your pressings and pressing onto an album

**Your pressings** (the right panel's second tab, "Your pressings · 3") holds the records that are pressed but not on an album yet, newest first. Each card: the record with its Test Pressing label, spinning on hover (on touch screens while its row crosses the middle of the screen, as on the Collection), its pattern behind the card's text like the Collection's cards, the name, "Pressed \<date>", the number of parts, and two actions; a click anywhere else on the card loads the record into the mold to add parts (see Adding to a pressed record). Every pressed record is final: it can't be melted down or taken apart, and its parts never come back.

- **Press onto album** (primary): opens the shared album picker (`MusicHub.unbox.pickAlbum`, the album history newest first, searchable) with the hint "Your \<name> is pressed for one of the albums in your album history - its cover goes on the sleeve and the record's label." An empty history points to Albums, as in the Store.
- **Rename:** none on the card - loaded into the mold, a click on its heading renames it. Only here: once a record is on an album its name is fixed, and the Collection offers no rename. Removed from the Collection, it can be renamed in Your pressings again.

When there is none: "Nothing pressed yet." A line at the end links the ones already on albums: "5 custom vinyls in your collection" → `/collection` (which opens on All).

**Pressing onto an album:** once an album is picked, the album's cover drops onto the record's blank label with a thunk and a short flash, then "Added to collection" and a **View collection** button (to the Custom filter). The record leaves Your pressings and joins `store.vinyls` like an unboxed record, with the album as its `album`.

**Back from the collection:** removing a custom record from the Collection (its card's remove, the confirm dialog reading "Remove \<name> from your collection? The record goes back to Your pressings.") doesn't destroy it. The record slides out of its sleeve, its label turns back into the blank Test Pressing label, and it flies to the Pressing tab along the items' path (with the tear's sound and a soft landing pop, no item chime, and not counted on the badge), while the sleeve tears in two as usual. It is back in Your pressings exactly as pressed (same name, recipe and marbling), ready to be pressed onto any album again, the same one included.

The same flow starts from the press animation's result ("Press onto an album"). Closing the picker without an album keeps the record in Your pressings.

## Collection changes

- **Filter:** the toolbar's filter group becomes **All / Exclusives / Custom**. Custom shows only pressed custom records; it is disabled while there are none (falling back to All, like Exclusives), and the search applies within it ("No custom vinyls match "…"."). The page always opens on All; only the user switches the filter.
- **Card:** the same release card, with the record drawn from its recipe. It looks and behaves like any other album card: the style tag in the cover's corner shows only the name the user gave the record, with no frame or stamp of its own. Removing it sends the record back to Your pressings instead of destroying it.
- **Search** matches a custom record's name, the word "custom" and the names of its parts ("marble" finds a custom with a Marble pattern or a marble shard).
- **Count:** custom records are not catalog formats, so they don't count towards "12 of 12,287 collected" (the catalog's size with the new colours), and the count doesn't mention them.
- **Play:** the turntable shows and spins the custom record like any other, its patterns animating where the catalog's do (lava, smash, starburst, peppermint). Listening pays the normal rate, not the exclusives' factor.
- **Mystery Vinyl and the wheel are untouched:** `vinylCatalog.pick()` and the wheel's "already owned" check skip custom records, so a custom record named "Teal" or "Supernova" never blocks that catalog record, and `isExclusive` is false for every custom record whatever its name.

## On phones

Every part of Pressing is built for phones as well as desktop, as CLAUDE.md requires, and is checked at 360px and 390px wide, in portrait and landscape, before a step counts as done.

| Part | On phones (900px and narrower, where the navbar folds into the hamburger) |
| --- | --- |
| Page layout | One column: the mold first (its name as the heading), then the Press button, then the recipe list, then the tabbed panel. Nothing scrolls sideways except the shelf's tab row. |
| Mold | As wide as the screen minus the page padding (max 440px), so a 360px phone gets about a 328px record; the Test Pressing label and every shard stay legible at that size. |
| Press button | Stays in view while building: it sticks to the bottom of the screen (above the safe area) whenever the mold's own button has scrolled away, with the 500-coin price on it. |
| Recipe list | Collapsed to one line ("Recipe · 4 of 6 layers") that opens on tap; rows keep 44px touch targets for × and ⟲ / ⟳, and drag up or down after a short hold. |
| Adding parts | A tap on a tile drops it in (the main way on phones); dragging starts only after a short press-and-hold, so swiping the shelf still scrolls the page. |
| Turning | The ⟲ / ⟳ buttons in the selected part's row; dragging round the mold works too, but only once the part is selected, so it never fights the page scroll. |
| Right panel | Below everything, full width; its two tabs (Parts shelf, Your pressings) side by side. The shelf's category tabs scroll sideways if they don't fit; the search field takes its own full-width row, the collected count, New toggle and Trade up the row under it. |
| Shelf tiles | 3 per row at 360px (4 from about 480px), each at least 96px wide, name cut short with the full name on long-press. |
| Trade-up | The 5 slots fit one row at 360px (about 56px each); the spin and burst play over the slots. |
| Your pressings | One card per row, actions as full-width buttons under the card's text; the record spins while its card crosses the middle of the screen, as on the Collection. |
| Press animation and dialogs | The press dialog fills the screen width with the plate and gauge scaled to fit; the round X stays in its corner; the album picker is the existing responsive one. |
| Item flight and badge | Items fly to the hamburger button, which carries the badge; inside the open menu, the Pressing entry shows it too. |
| Collection | The All / Exclusives / Custom filter sits with the sort under the full-width search, as the toolbar already does on phones. |

The layout sketch above is the desktop version; on phones its two columns simply stack.

## Data, rendering and the rating hooks

**Storage:** everything lives in the existing `store` key (already in `APP_DATA_KEYS`, so Export/Import, the Drive sync and "Clear all data" cover it), as a new `pressing` object beside `wheel`. `wallet.js` gets `loadPressing()` (validating like `loadWheel`) and `updatePressing(change)` (like `updateWheel`), so a grant, its `rewarded` key and a pressed record are always one write. Every grant and trade-up also adds the item's id to pressing.received if it isn't there yet; nothing ever removes one, except Clear all data. Settings' "Clear all data" confirm dialog adds parts, pressings and custom records to its list of what goes.

```
store: {
  ...,
  rewarded: ["concert:123", "part:album:<spotifyAlbumId>", "part:concert:123", "part:setlist:<setlist.fm id>", ...],
  pressing: {
    parts: { "pattern:marble:gold": 3, "shard:quarter:Black & White Marble": 1, ... },
    fresh: { "pattern:marble:gold": 2 },   // the New labels: copies received since the last visit
    received: ["pattern:marble:gold", ...],   // every item id ever received (the collected count)
    unseen: 2,                             // the navbar badge
    listenMs: 372000,                      // listening towards the next 10-minute item
    backfilled: true,                      // the one-off backfill has run
    draft: { name: null, recipe: { ... } },
    pressings: [{ id: "p_k3j9x2", name: "...", recipe: { ... }, pressedAt: "2026-12-03T18:00:00Z" }]
  },
  vinyls: [..., {
    format: "Teal Dream",                  // the record's name
    family: "Custom", custom: true, pressingId: "p_k3j9x2",
    recipe: { ... }, unboxedAt: "...", album: { id, name, artist, imageUrl, spotifyUrl }
  }]
}

recipe: {
  base:     "base:translucent:teal",
  patterns: [{ part: "pattern:marble:gold", angle: 40, seed: "..." }],
  shards:   [{ part: "shard:quarter:Black & White Marble", angle: 90, seed: "..." }],
  effects:  [{ part: "effect:glitter:silver", seed: "..." }]
}
```

Part ids spell out what they are (`<category>:<type>:<colour or source format>`), so a part never needs a lookup table to be drawn, and duplicates stack under one id. Seeds are rolled when a part is placed, so two records from the same parts still differ.

**Back from the collection:** a custom record in `store.vinyls` keeps its pressing's `id` (`pressingId`). Removing it from the Collection (`wallet.removeVinyl`) takes it out of `store.vinyls` and puts `{ id, name, recipe, pressedAt }` back into `pressing.pressings` in the same `store` write, the album dropped. Nothing else ever removes an entry from `pressing.pressings` except pressing it onto an album.

**New files:**

- `public/js/vinyl-parts.js` (on every page: added to every view's own script list after `wallet.js`, `vinyl-catalog.js` and `vinyl.js`, as each view lists its scripts itself rather than through a shared partial): the part catalog (built like `vinyl-catalog.js`, from the same colour lists), `roll()`, `grant(source, key, { from })`, the item flight to the navbar and its badge, the New labels' bookkeeping.
- `public/js/pressing.js` + `views/pressing.ejs`: the page. No backend route and no environment variable: everything runs in the browser. New colours the page itself needs (the press plate's steel, the hot puck's orange glow, the shard gold) are tokens in variables.css like every other colour.
- `config/navigation.js`: `{ label: 'Pressing', title: 'Vinyl pressing', href: '/pressing', external: false }` after Collection.

**Rendering in `vinyl.js`:** a new `renderCustom(recipe, options)` and `backdropCustom(recipe, options)`, plus `renderAny(vinyl, options)` / `backdropAny`, which every caller (Collection cards, the turntable, the Store's previews) uses so they never call `describe()` on a custom record's name. Layer order inside the disc: base surface, patterns, shards, effects, grooves, label, sheen. Everything is an existing drawing; what changes:

| Part | Drawn with | New code |
| --- | --- | --- |
| Bases | `drawingFor` with the catalog's one-colour spec (translucent, metallic, pearl, neon, ice, glow) | none |
| Patterns | the catalog's marble, swirl, splatter, smash, burst, split, stripe, core, smoke, lava, peppermint and galaxy drawings | a transparent first colour, so they layer over a base and each other |
| Shards | the source record's whole drawing (`describe` + `drawingFor`) | 10 shape paths with seeded jagged edges, used as `clip-path`, plus the seam stroke |
| Effects | the catalog's glitter, metallic, pearl, translucent-light, neon and glow finishes | applied as stand-alone layers |

As nothing new is drawn but shard outlines, CLAUDE.md's rule that every pattern gets a Mystery Vinyl family still holds without an exception.

Performance: a record can stack up to 6 layers, each a full drawing. Shards and patterns are drawn still except those whose catalog counterpart animates; `pauseOffscreen` already pauses records off-screen. Shelf previews are drawn lazily as their tiles scroll into view and kept once drawn, so a shelf of hundreds of tiles stays fast; animated parts animate only while their tile is visible.

**Rating hooks:** each of the four places that save a rating calls `MusicHub.vinylParts.grant('rating', 'part:album:' + albumId, { from })` right after its history write succeeds, only when the saved rating is a number. Not a `storage.onChange` listener on `albumSuggesterHistory`: `sync.js` writes downloaded data through `storage.write` too, so a listener would pay out for ratings made on another browser. If two browsers rate the same album before syncing, the newer `store` wins and one of the two items is lost, never doubled.

**The other hooks:** `concert-date-fetcher.js`'s `rewardAttending` calls `grant('concert', 'part:concert:' + id, { from: card })` beside its `earnOnce`; `setlist-fetcher.js` calls `grant('setlist', 'part:setlist:' + setlist.id, { from: addButton })` after `rewardSongs` resolves; `collection.js`'s listening timer adds to `pressing.listenMs` and calls `grant('listen', null, { from: record })` (no key: no once-only limit) at each 10 minutes; `daily-wheel.js` handles `kind: 'item'` by calling `grant('wheel', null, { from: disc })`, stored with the spin's `unclaimed` prize like the wheel's other prizes, so a reload mid-spin keeps it. A keyed grant does nothing when its key is already in `rewarded`.

**Docs:** a Pressing section in `docs/PLAN.md` (after Store & Collection), PLAN.md's Wheel of Fortune prizes (Pressing Item in place of 750 coins), its Settings Sounds switches and its colour list, the CLAUDE.md layout list, and the README's feature list, in the same change as each step.

## Implementation steps

Decisions taken while planning:

- **Catalog:** 700 parts and 3,000 shards, no tiers; shards are 5% of drops. Parts only reuse existing drawings; wheel exclusives, picture discs, zoetropes and liquid-filled records give no shards.
- **Colours:** 19 new colours plus Coke Bottle Clear across the whole app, built and released first.
- **Sources:** ratings (with a one-off backfill), concerts (an item on top of the existing 1,000 coins), setlists (once ever per setlist), listening on the Collection's record player only (every 10 minutes, no cap) and the wheel's Pressing Item slice. Past concerts and setlists are not backfilled.
- **Duplicates:** 5 spare copies, mixed freely, trade up into one new random item. The shelf shows "N of 3,700 collected", counting every distinct item ever received, so it never drops.
- **Records are final:** no melting down; parts can only be added (Press again), never removed. Every press costs 500 coins, Press again included. A record removed from the Collection goes back to Your pressings; its name is fixed while it is on an album.

Seven steps, built one at a time with a stop for testing after each, as CLAUDE.md asks:

1. **New colours (whole app):** the 20 tokens in `variables.css`, `COLOR_WORDS` / `LIGHT_COLORS` / `SHINY` in `vinyl.js`, and `COLOR_NAMES` plus every family's colour list in `vinyl-catalog.js`. Checked on the Discogs page (a "Coral", "Turquoise" or "Coke Bottle" release draws in its own colour) and with `MusicHub.vinyl.describe()` on new formats (every new name, e.g. "Coke Bottle Clear" or "Dusty Rose Pearl", must read back as its own one colour, not as two); the Collection shows the new catalog size. Released on its own, before anything of Pressing.
2. **Parts and drawing:** `vinyl-parts.js`'s catalog and ids; `renderCustom` / `backdropCustom` / `renderAny` in `vinyl.js`: the catalog's patterns drawn over transparency, effects as layers, the 10 shard shapes. Checked on a temporary preview listing one of every type.
3. **Earning:** `grant()` and its flight to the navbar's Pressing tab, the badge, the item sound and Settings' new "Item sound while playing an album" switch; the five sources (the four rating spots, attending a concert, a setlist on a playlist, every 10 minutes of listening, the wheel's Pressing Item slice in place of 750 coins); the `part:` keys; the one-off backfill.
4. **The page and the mold:** route, tab, the right panel's Parts shelf / Your pressings tabs, shelf with tabs/search/New toggle and New labels, the collected count, trading up duplicates with its animation and sounds, the mold's sounds, drag and tap, slot limits, recipe list (turn, reorder), Remix, Clear, name, stored draft.
5. **Pressing:** the press animation and its sounds, the 500-coin price, Your pressings, renaming in the mold's heading, loading a pressed record into the mold to add parts and Press again.
6. **Onto an album and the Collection:** the album picker flow and label drop, `store.vinyls` entry, the Collection's Custom filter, card, search, count and Play; removing a custom record sending it back to Your pressings; `pick()` / wheel / `isExclusive` skipping custom records.
7. **Phones and docs:** everything in On phones, among it the mold above the panel, the shelf's tabs scrolling sideways, 44px targets, turning by the ⟲ / ⟳ buttons where dragging fights page scroll, the item flight landing on the hamburger button, checking the navbar still fits the extra tab on mid-size screens; PLAN.md, README, CLAUDE.md.
