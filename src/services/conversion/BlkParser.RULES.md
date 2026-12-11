# Integer blocks

`readBlkIntBlock` (`BlkParserService.helpers.ts`) owns the BLK integer blocks
that the API importer reads as MegaMek does. Today that is `<armor>`. It
reproduces pinned MegaMek `48fcb2f64` `BuildingBlock.getDataAsInt`
(`BuildingBlock.java:245-291`):

- Every non-blank line is one slot, so a blank line is not a value.
- Commas are removed, then `Integer.parseInt` reads the line: an optional
  sign, decimal digits (Unicode digits included), within the int range.
- A line it refuses is skipped. Later values move up one slot, the last slot
  stays 0, and slot 0 is set to 0 at that moment. `11 abc 13 14 15` reads
  `0 13 14 15 0`.
- A present but empty block reads `[0]`. An absent block is undefined; the
  parser keeps `[]` and the family handlers judge it.

MegaMek only logs the refused line and loads the unit; no loader refuses on
token content. The loaders refuse on block length or a missing block. So the
parser loads the same values and adds one warning per refused line, naming the
field, the line (counted among the block's non-blank lines) and the value.
The fill is a MegaMek quirk with no product value. It is matched under the
owner's standing ruling for proven pinned-Java parity.

Evidence: `__tests__/BlkArmorInt.pinned-cases.json` holds pinned-Java
observations for 240 armor blocks across 11 BLK families.

Other numeric tags still use `parseBlkNumber` (`parseFloat`) and are not yet
aligned with `getDataAsInt`.
