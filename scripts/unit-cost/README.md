# Unit prices against MegaMek

MekStation works out the price of units itself. These tools ask MegaMek what it charges and compare.

| File                   | What it does                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `PriceReference.java`  | Has MegaMek write the price of every unit file and every equipment item, one line for each |
| `compare.ts`           | Compares those unit prices with ours, to the C-bill                                        |
| `compare-equipment.ts` | Compares the item prices with the equipment catalog                                        |

The lasting test is [`referencePrices.test.ts`](../../packages/engine/src/lib/unit-cost/__tests__/referencePrices.test.ts): a short table of MegaMek's own prices that runs without MegaMek.

## Making MegaMek's prices

You need Java 25. The rules follow MegaMek commit `48fcb2f64`. Download `MegaMek-0.51.01.1.tar.gz` from [release v0.51.01.1](https://github.com/MegaMek/megamek/releases/tag/v0.51.01.1) and unpack it in a new folder. The release is three days newer than that commit. That is fine here: the commits in between change no cost calculator.

Run these from the unpacked `MegaMek-0.51.01.1` folder, so MegaMek finds its data. `REPO` is this repository and `OUT` is any new folder.

```sh
mkdir "$OUT/mekfiles"
unzip -q data/mekfiles/unit_files.zip -d "$OUT/mekfiles"
java -cp 'MegaMek.jar:lib/*' "$REPO/scripts/unit-cost/PriceReference.java" "$OUT/mekfiles" "$OUT/units.jsonl" "$OUT/equipment.jsonl"
```

## Comparing

Run from the repository root.

```sh
npx tsx scripts/unit-cost/compare.ts "$OUT/units.jsonl"                       # every family
npx tsx scripts/unit-cost/compare.ts "$OUT/units.jsonl" vehicles --show 10
npx tsx scripts/unit-cost/compare.ts "$OUT/units.jsonl" capital --kind Dropship
npx tsx scripts/unit-cost/compare.ts "$OUT/units.jsonl" --unit "Atlas AS7-D"
npx tsx scripts/unit-cost/compare-equipment.ts "$OUT/equipment.jsonl"
```

`compare.ts` prints a table for each family: how many of each kind are `equal`, `different`, `part missing` (different, and we could not price a part), or have `no reference` (MegaMek has no unit of that name). Then it lists parts without a price and the largest differences, each with MegaMek's cost report. Read the report line by line to find the rule we have wrong.

`compare-equipment.ts` prints a count for each outcome. Under a count it lists only items that have no written reason in [`unpricedItems.ts`](../../packages/engine/src/lib/unit-cost/unpricedItems.ts). A new line there is something to fix or explain.

## Known differences (24 December 2026)

- Uni ATAE-70 ArtilleryMech is 220,312.50 lower: it has two Thumpers, and we price one.
- Three battle armor files (`clan-sylph-sqd5`, `elemental-standard-sqd5`, `is-cavalier-sqd4`) have no MegaMek unit and lack the data to price them.
- Items: four spare heat sinks use MekHQ's price; two armor types are priced with the unit's armor; three melee weapons are priced on another catalog entry; five items are not in MegaMek.
