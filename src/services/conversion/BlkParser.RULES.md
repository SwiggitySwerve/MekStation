# Integer blocks

`readBlkIntBlock` (`BlkParserService.helpers.ts`) owns the BLK integer blocks
that the API importer reads as MegaMek does. Today that is `<armor>`. It
reproduces pinned MegaMek `48fcb2f64` `BuildingBlock.getDataAsInt`
(`BuildingBlock.java:245-291`) over the lines `readInputStream` keeps
(`:99-121`):

- Lines split on `\r\n`, `\r` or `\n`, as `BufferedReader.readLine` does, so a
  lone carriage return starts a new line. A line that starts with `#` after
  trimming is a comment and is dropped. This holds for every family; the
  block's lines come from `readNativeBlkLines`, not from the legacy tag text.
- Each line is trimmed as `String.trim` does: only characters up to U+0020.
  A no-break space, U+3000 or a BOM stays, so `12` followed by a no-break
  space is refused.
- A line is blank, and not a slot, when `String.isBlank` says so: every
  character is `Character.isWhitespace`. A line holding only U+3000 is blank;
  a line holding only a no-break space (U+00A0, U+2007, U+202F) is a slot,
  and it is refused.
- Commas are removed, then `Integer.parseInt` reads the line: an optional
  sign, then digits as `Character.digit(char, 10)` reads each UTF-16 unit,
  within the int range. Any BMP Unicode digit counts (fullwidth,
  Arabic-Indic); an astral digit such as U+1D7CF does not, because its
  surrogate halves are not digits.
- A line it refuses is skipped. Later values move up one slot, the last slot
  stays 0, and slot 0 is set to 0 at that moment. `11 abc 13 14 15` reads
  `0 13 14 15 0`.
- A present but empty block reads `[0]`. An absent block is undefined; the
  parser keeps `[]` and the family handlers judge it.

MegaMek only logs the refused line and loads the unit; no loader refuses on
token content. The loaders refuse on block length or a missing block. So the
parser loads the same values and adds one warning per refused line, in the
MTF line-message form (`mtfLineError`): `line N "<value>": <rule>`. `N` is
the line number in the file, counting comment and blank lines and each lone
carriage return. The value is JSON-quoted, and separators other than the
space, control characters such as NEL and DEL, and format characters such as
a BOM are escaped, so `"12 "` shows its no-break space. MegaMek's
infantry loader never reads `<armor>`, so an infantry warning says MegaMek
ignores the block, then names the fill MekStation still applies to it (a
value read before the refused line is zeroed). Whether infantry should take
the fill at all is a separate question. The fill is a MegaMek
quirk with no product value. It is matched under the owner's standing ruling for proven pinned-Java parity.

## Declared deviations

- **Negative armor.** MegaMek loads a negative armor value in place.
  MekStation's unit contract needs armor of 0 or more, so the API import
  answers 400 with one line per negative value:
  `line 88 "-33": MegaMek loads negative armor; MekStation refuses armor below 0`.
  The parser lists these lines in `armorBelowZero` and `importBLKDefinition`
  refuses them before the contract would. Infantry is exempt: MegaMek's
  infantry loader never reads `<armor>` and the infantry contract has no
  minimum, so it keeps loading as before.
- **Block length and a block MegaMek does not find** (row 2.3.57: refuse an
  armor block MegaMek does not find). MegaMek refuses an armor array of the
  wrong length for the family and an armor block it does not find. MekStation
  loads them (vehicles with a diagnostic). A length change that drops or adds
  a turret can also surface in MegaMek as `Error loading unit quirks!`.
- **Block delimiting** (row 2.3.72 W2.3-blkblockdelimiting). Pinned
  `BuildingBlock.java:135-196` finds a block by line: the start is the first
  line that is `<armor>` after `String.trim`, ignoring case, and the end is
  the first such `</armor>` line, so each tag must stand alone on its line.
  MekStation finds blocks with a case-sensitive regex over the text, where the
  last match wins and text on a tag's line belongs to the block. So
  `<ARMOR>`, `<armor>` closed by `</Armor>`, a second `<armor>` block, and a
  value on a tag line read differently, and a file with only carriage-return
  line ends does not parse outside ProtoMek. One case changed in this row: a no-break space
  after `<armor>` on its line, a block MegaMek does not find, now adds one
  refused slot and a warning; before, MekStation read the values without the
  slot. Neither matched MegaMek before or after. The fix belongs in the shared
  block finder, under 2.3.72.

Evidence: `__tests__/BlkArmorInt.pinned-cases.json` holds pinned-Java
observations for 437 armor blocks across 11 BLK families. Its `regenerate`
field lists the commands that rebuild it.

Other numeric tags still use `parseBlkNumber` (`parseFloat`) and are not yet
aligned with `getDataAsInt` (row 2.3.59).
