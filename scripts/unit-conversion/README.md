# Unit conversion

Converts the unit files of MegaMek (`.blk` and `.mtf`, from a pinned mm-data
checkout) into the JSON files of `public/data/units`, and into the rows that the
BV tools read.

## Commands

```bash
npm run units:convert -- --family protomechs --source <mekfiles> --out <dir>
npm run units:convert -- --family protomechs --source <mekfiles> --out <dir> --form strict
npm run units:validate            # committed equipment and units against their JSON Schemas
```

`--check` writes nothing and exits 1 when the files in `--out` differ. The other
options are described at the top of `convert.ts` and `validate-catalog.ts`.

If one source is rejected, or a parity check fails, nothing is written.

## Structure

| File                               | Owns                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| `convert.ts`                       | The command: options, writing, `--check`                                             |
| `families/<name>.ts`, `index.ts`   | What is special about one family; the list of ported families                        |
| `catalog.ts`                       | Unit files, manifest, index, parity report and run log of a family                   |
| `strict-export.ts`                 | The NDJSON rows for the BV tools, and their receipt                                  |
| `source.ts`                        | Finding, decoding and splitting BLK and MTF files                                    |
| `blk-fields.ts`                    | Field readers that several BLK families share                                        |
| `tables.ts`                        | Decisions that several families share: tech, era, armor and engine codes, ids        |
| `json.ts`                          | The only JSON writer, with `Float` for values such as `35.0`                         |
| `python-values.ts`                 | Text and number rules that the committed files got from the former Python converters |
| `schema.ts`, `validate-catalog.ts` | The JSON Schema check and its command                                                |

A table that already exists in `src/` or as JSON is imported, not copied: armor
and engine codes, the MTF vocabulary, movement modes, tech levels, ProtoMech
weight classes, `strict-families.json`, `unit-index-rules.json`. The receipt of a
strict export names every file that `convert.ts` imports, directly or not
(`scripts/ci/import-closure.cjs`).

### Schema check

`schema.ts` evaluates the JSON Schema files themselves. No direct dependency can:
`ajv` is present only below other packages, and the Zod contracts accept unknown
fields that the schemas reject (640 of 8,400 changed units got another verdict).
A schema keyword that `schema.ts` does not know is an error. Against Python's
`jsonschema` library, 18,900 changed documents gave the same verdicts and messages.

### Where the app gives another answer

The converters keep their own answer, because the committed files hold it.

| Fact                | Here                                                         | In the app                                                                                                                      |
| ------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Era of a year       | `eraOfYear` in `tables.ts`                                   | `mapEraFromYear` in `packages/engine/src/services/conversion/MTFParser.mapping.ts`, `packages/engine/src/types/temporal/Era.ts` |
| Unit id             | `unitId` in `tables.ts`                                      | `generateUnitId` in the same file                                                                                               |
| Equipment id        | `equipmentId` in `tables.ts`                                 | `normalizeEquipmentId` in the same file                                                                                         |
| Weapon quirks       | `appendWeaponQuirk`: an invalid line is an error             | `packages/engine/src/utils/serialization/weaponQuirkParsing.ts` drops it                                                        |
| BLK blocks          | `parseBlkTags`: text                                         | `extractBlkTags` makes lists and loses blank lines; 5,536 of 5,552 files differ                                                 |
| MTF names           | `battlemech/names.ts`: unknown is an error                   | `packages/engine/src/services/conversion/MTFVocabulary.ts` accepts more spellings                                               |
| Infantry motion     | `infantryMotion` in `families/infantry/motion.ts`: no `foot` | `lookupDeclaredInfantryMotion` in `packages/engine/src/utils/construction/infantry/infantryMotionFacts.ts`                      |
| Battle armor motion | `JUMP`, `GROUND`, `UMU`, `MOTORIZED`                         | `parseBlkMovementMode` answers `INF_JUMP`, `INF_LEG`, `INF_UMU`, `INF_MOTORIZED`                                                |
| BA manipulator      | The exact internal name                                      | `battleArmorArmManipulators` also takes aliases and ignores case                                                                |
| Capital `UnitType`  | Also `DropShip`, `JumpShip`, `WarShip`                       | `BLK_UNIT_TYPE_MAP` has one spelling of each                                                                                    |

## Changing a converter

The rules of each format are in `BLK_RULES.md`, `MTF_RULES.md`,
`MIXED_CHASSIS_RULES.md`, `VEHICLE_LOCATIONS_RULES.md` and
`VEHICLE_QUALIFIERS_RULES.md`.

- **Key order is output.** A key with the value `undefined` is left out; `null` is
  written.
- **Floats.** A field that the catalog writes as `35.0` is a `new Float(35)`. The
  writer refuses an unwrapped fraction.
- **Keys from the source** (locations with digits, names) go in a `Map`; an object
  would move number-like keys to the front.
- **`SourceError`** rejects one source. Any other error is a bug and stops the run.
- Never use `trim`, `split(/\s/)`, `parseFloat`, `Number(text)`, `Math.round`,
  `toFixed` or `localeCompare` on source values. `python-values.ts` and
  `compareText` have the versions that the committed files need.
- Put a rule into `blk-fields.ts` or `tables.ts` only when a second family needs it.

What is special about a family:

- **BattleMechs**: own index without `unitType`; folders by era and rules level;
  `--preserve-ids-from` keeps ids; weapons are matched against critical slots.
- **Infantry**: divisors are floats; numbers follow an `isdigit` rule; strict UTF-8.
- **Vehicles**: the strict export takes fixed-wing support units through
  `convertOther` (the aerospace converter).
- **Aerospace**: the catalog also reads `vehicles`, the strict export does not.
- **Battle armor**: strict UTF-8; block names in lower case; float sizes.
- **Capital ships**: armor code 0 becomes 41.

## The committed catalog

Python converters wrote it. On mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`
the last comparison (December 2026) of these converters with them covered 14,134 files
and found no difference. On purpose, and only for values that no pinned source has:

| Source                                                                                 | Python          | Here                   |
| -------------------------------------------------------------------------------------- | --------------- | ---------------------- |
| A support vehicle of 0 tons or less                                                    | `SMALL_SUPPORT` | `MEDIUM_SUPPORT`       |
| Small Craft cargo of `inf`, `nan` or `1e300` tons, and most totals from 0 to 1/256 ton | A number        | The source is rejected |
| A missing source folder, two designs with one file name, digits outside ASCII          | Accepted        | An error               |

The committed files are older than the converters for two families: every aerospace
file lacks `sourceTechType`, and 4,262 of 4,263 BattleMech files hold other data. The
other families hold the same data, some of them formatted by hand. So `--check`
against `public/data/units` reports differences today.

Eight BattleMech ids in the index hold lower-case remains of a wrong text encoding and
differ from the id in their file. Saved campaigns refer to them, so a correction needs
a migration.
