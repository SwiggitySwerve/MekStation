# MTF source rules levels

`packages/engine/src/types/formats/mtf-component-vocabulary.json` (`rulesLevel`) owns source
rules-level numbering, shared with the TypeScript importer. It also owns the
gyro, cockpit and heat sink names (see `MTF_COMPONENT_VOCABULARY.md` there).
`rulesLevel` in `families/battlemech/names.ts` reads it and adds a few aliases of its
own. MTF source numbers are one-based: 1 Introductory, 2 Standard,
3 Advanced, 4 Experimental and 5 Unofficial. Clan and explicit Mixed chassis
sources start at 2 in the pinned loader. This correction changes decoded rules
metadata, not construction or BV arithmetic.

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
`MtfFile.java:828-902` loads these values; `Mek.java:5205-5207` writes the source
value from `TechConstants.T_SIMPLE_LEVEL` (`TechConstants.java:104-106`).
Pinned MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`,
`UnitUtil.java:2001-2002`, delegates MTF saving to that `Mek.getMtf()` writer.

The table's existing named aliases and zero alias retain their values. Zero is
legacy converter compatibility, not a newly accepted pinned MTF source code.
The existing fallback and default policies are outside this correction.
The shipped `rulesLevel` values follow this table since 23 December 2026
(`splice-field.ts`); the files stayed in their older folders, whose names no code
reads as a level. The strict converter census
compares source rows byte for byte after removing only each unit's `rulesLevel`.

# MTF source configuration

`configuration` in `families/battlemech/names.ts` is the only owner of the `Config:` mapping; it has
no table. The converter SHALL select the contract `configuration` the way pinned
MegaMek `48fcb2f64` does, `MtfFile.java:283-310`: test `chassisConfig.contains(...)`
in the order QuadVee, Quad, LAM, Tripod, and build a `BipedMek` for everything else.
`QuadVee` is tested before `Quad` because it contains it. The `OmniMek` and
`FrankenMek` suffixes never change the geometry: `Tripod OmniMek` is a Tripod
(`:307-308`); omni-ness is the separate `chassisConfig.contains("Omni")` test
(`:358-359`), and `Biped FrankenMek` is a Biped.

An unmatched or empty `Config:` value is converted to `Biped`, because that is the
pinned loader's own `else` branch. This is a deliberate match of Java, not a
project default: the 4,263 pinned BattleMech sources hold only the ten values
`Biped`, `Biped OmniMek`, `Biped FrankenMek`, `Quad`, `Quad OmniMek`, `QuadVee`,
`QuadVee OmniMek`, `LAM`, `Tripod` and `Tripod OmniMek`, all of which match. The
converter has no per-record diagnostics channel, so a string that matches no token
is not reported; adding one is a separate change. Matching is case-sensitive, like
`String.contains`.

Before this change `Tripod OmniMek` fell through a lookup table to `Biped`. The
shipped catalogs are not regenerated here; the six Ares sources are the only
converter outputs that move.

# Critical weapon recovery

`families/battlemech/weapons.ts` adapts native critical weapons into existing serialized
equipment fields. It consumes `sourceWeaponMountProfiles.json`,
`physicalWeaponFormulas.json`, name mappings, tech routes and the equipment catalogs. Catalog values and physical divisors are not
copied into the converter. Each consumed input is fingerprinted in strict receipts.

MegaMek `48fcb2f64`, `MtfFile.java:545-548,1053-1068,1086-1175`, supplies reverse
location traversal, shared Talons, adjacent split weapons and sized criticals.
`Mek.java:3484-3492` converts superheavy demand into physical entries once.
The converter mirrors the existing TS source-mount contract; per-source
native comparisons enforce that contract.

Summary entries consume one complete native mount each, retaining their original
fields. Only unrepresented mounts are appended, including rear/Omni flags and
primary positions. Split/spread positions remain recoverable from criticals.
Ammo cannot become a weapon even when its catalog id overlaps. Unknown and
incomplete groups remain in the grid; recognized incomplete groups warn.
Existing Chaff Pod recovery stays separate and unchanged. Fixed miscellaneous
recovery and variable industrial sizing beyond these weapon profiles remain
with PR-D; no catalog output is rewritten by this adapter.

# MTF OmniMek source facts

The converter keeps three optional OmniMek facts, in this serialized order after
`componentTechBases`: `isOmni`, `baseChassisHeatSinks`, `clanName`. Pinned MegaMek
`48fcb2f64`: `MtfFile.java:358-359` (`chassisConfig.contains("Omni")`, case-sensitive,
independent of the geometry), `:371` and `:1717-1718` (the `base chassis heat sinks:`
line, default `-1`), `:326` and `:1745-1746` (the `clanname:` line).

- `isOmni` is written as `true` only; a non-Omni source gains no key.
- `baseChassisHeatSinks` is the integer exactly as written, so the 237 pinned sources
  that state a value below 10 keep it. A value that is not an integer raises
  `SourceError` naming the value, as `Integer.parseInt` fails the load in Java.
  The pinned sources hold 1,040 such lines: all parse, none repeat, none is negative.
- `clanName` is the raw text and is kept on non-Omni units too (67 of the 434 pinned
  `clanname:` lines); a blank name is omitted, as `Mek.java:5155` writes it only when
  not blank.

Java's stored value is derived: for an Omni with an engine `MtfFile.java:601-606`
stores the file value when it is at least 10 and the unit's total heat sinks
otherwise, and the only accessor, `Engine.getBaseChassisHeatSinks(compact)`
(`Engine.java:1318-1320`), returns `min(integralHeatSinkCapacity(compact), stored)`.
The catalog keeps the source value and never stores that derived number. A pinned-Java
probe of all 4,263 sources (`Entity.isOmni()`, `Entity.getClanChassisName()` and the
accessor above) found: the Omni flag and the clan name equal the converter's for every
source; the rule above reproduces the accessor for all 1,040 Omni units; and **the
accessor returns the source value for all 1,040**, including the 237 below 10, because
those units' integral capacity (`engineRating / 25`) equals the source value (237 of 237) while the substituted total is larger, so the cap hides the substitution. For the
other 803 units the capacity is never below the source value (equal for 548, larger
for 255). No pinned unit
therefore separates "stored = total" from "stored = source value" through the
accessor. If a source ever states a value larger than the engine's integral capacity,
the accessor would return the capacity, not the source value; that derived number is
the consumer's concern.

# MTF armor identity

`armorType` in `families/battlemech/names.ts` reads the `armor` section
of `packages/engine/src/types/formats/mtf-component-vocabulary.json`, the one owner of armor
identity that the TypeScript parser and exporter read too. Each row's
`mtf.spellings` is the exact set of armor strings the converter accepts; the
map is their union. An unlisted spelling still raises (`armorType`), as the
converter has never guessed an armor identity. The TypeScript side accepts a
different, normalised set; the differences are recorded in the fold's PR and
neither side was changed. `armorIdentity.test.ts` and `battlemech-names.test.ts` fail
if the owner and the unit contract, the BLK armor codes or this map disagree, and
they pin the accepted spellings.

# MTF RISC heat sink override kit

`families/battlemech/lines.ts` owns MTF `heat sink kit:` decoding.
Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
`MtfFile.java:152` defines the single header prefix `"heat sink kit:"`,
`MtfFile.java:737` trims each line, `MtfFile.java:1624,1645-1648` matches the
prefix case-insensitively with last-line-wins assignment (`heatSinkKit = line`),
and `MtfFile.java:277-282,313` compares `heatSinkKit.substring(HEAT_SINK_KIT.length())`
for exact case-sensitive equality (no post-colon trim) against
`Mek.RISC_HEAT_SINK_OVERRIDE_KIT` (`"RISC Heat Sink Override Kit"`,
`Mek.java:233`). `Mek.java:347,5326-5330,6619-6625` defaults the flag to `false`
and writes `heat sink kit:RISC Heat Sink Override Kit` only when true; pinned
MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`, `UnitUtil.java:2001-2002`,
delegates MTF saving to `Mek.getMtf()`. No other header alias or legal value
exists in any pinned loader.

The converter emits top-level `riscHeatSinkOverrideKit: true` only when the
final matching `heat sink kit:` line equals `"RISC Heat Sink Override Kit"`, and
omits the key otherwise (never `false`). No canonical unit IDs or names are
hardcoded. In pinned `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`,
exactly four MTF sources carry this header (`BattleAxe BKX-RISC`,
`Emperor EMP-6X`, `Mad Cat Mk IV PR RISC`, `Malice MAL-Y-SH-RISC`).

# Tripod MTF locations

The MTF converter retains the center leg as `CENTER_LEG` in critical slots,
equipment locations and armor allocation. `Center Leg` and `CL` identify that
location. It has six slots, padded or truncated like the other legs. A center-leg
section must not append its criticals to the preceding location.

Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:

- `TripodMek.java:63-68` defines the ninth location and its six critical slots.
- `MtfFile.java:776-782,816-825` selects each location and retains its criticals.
- `BVCalculator.java:527-543` includes A-Pods as defensive equipment. Losing
  center-leg criticals loses two A-Pods on the pinned Ares variants.

Location spelling belongs to `families/battlemech/names.ts`, section recognition
to `lines.ts`, serialized slot shape and armor allocation to `unit.ts`. The BV scanner consumes the converted grid without
inventing absent mounts. Tests exercise the converter's public parse contract.
