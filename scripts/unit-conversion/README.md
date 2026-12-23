# Unit conversion

Converts the unit files of MegaMek (`.blk` and `.mtf`, from a pinned mm-data
checkout) into the JSON files of `public/data/units`, and into the rows that the
BV tools read. It replaces the Python converters in
`scripts/megameklab-conversion` family by family.

**State: ProtoMechs and BattleMechs are ported. No caller uses this folder yet;
Python still produces everything that is committed.**
**State: ProtoMechs and aerospace are ported. No caller uses this folder yet; Python still
produces everything that is committed.**

## Commands

```bash
npm run units:convert -- --family protomechs --source <mekfiles> --out <dir>
npm run units:convert -- --family protomechs --source <mekfiles> --out <dir> --form strict
npm run units:validate            # committed equipment and units against their JSON Schemas
npm run units:compare -- --family protomechs   # temporary, see "Porting a family"
```

`--check` writes nothing and exits 1 when the files in `--out` differ. The other
options are described at the top of `convert.ts` and `validate-catalog.ts`.

If one source is rejected, or a parity check fails, nothing is written.

## Structure

| File                                    | Owns                                                                          |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| `convert.ts`                            | The command: options, writing, `--check`                                      |
| `families/<name>.ts`, `index.ts`        | What is special about one family; the list of ported families                 |
| `catalog.ts`                            | Unit files, manifest, index, parity report and run log of a family            |
| `strict-export.ts`                      | The NDJSON rows for the BV tools, and their receipt                           |
| `source.ts`                             | Finding, decoding and splitting BLK and MTF files                             |
| `blk-fields.ts`                         | Field readers that several BLK families share                                 |
| `tables.ts`                             | Decisions that several families share: tech, era, armor and engine codes, ids |
| `json.ts`                               | The only JSON writer, with `Float` for values such as `35.0`                  |
| `python-values.ts`                      | Text and number rules of Python that the committed files depend on            |
| `schema.ts`, `validate-catalog.ts`      | The JSON Schema check and its command                                         |
| `compare-python.ts`, `record-python.sh` | Temporary: the recording of the Python output, and the comparison with it     |

A table that already exists in `src/` or as JSON is imported, not copied: armor
and engine codes, the MTF vocabulary, movement modes, tech levels, ProtoMech
weight classes, `strict-families.json`, `unit-index-rules.json`,
`strict-provenance-inputs.json`.

### Schema check

`schema.ts` evaluates the JSON Schema files themselves. No direct dependency can:
`ajv` is present only below other packages, and the Zod contracts accept unknown
fields that the schemas reject (640 of 8,400 changed units got another verdict).
A schema keyword that `schema.ts` does not know is an error once a document reaches it. Against Python's
`jsonschema`, 18,900 changed documents gave the same verdicts and messages.

### Where the app gives another answer

The Python result stays, because the committed files hold it.

| Fact                | Here                                                         | In the app                                                                                      |
| ------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Era of a year       | `eraOfYear` in `tables.ts`                                   | `mapEraFromYear` in `src/services/conversion/MTFParser.mapping.ts`, `src/types/temporal/Era.ts` |
| Unit id             | `unitId` in `tables.ts`                                      | `generateUnitId` in the same file                                                               |
| Equipment id        | `equipmentId` in `tables.ts`                                 | `normalizeEquipmentId` in the same file                                                         |
| Weapon quirks       | `appendWeaponQuirk`: an invalid line is an error             | `src/utils/serialization/weaponQuirkParsing.ts` drops it                                        |
| BLK blocks          | `parseBlkTags`: text                                         | `extractBlkTags` makes lists and loses blank lines; 5,536 of 5,552 files differ                 |
| MTF names           | `battlemech/names.ts`: unknown is an error                   | `src/services/conversion/MTFVocabulary.ts` accepts more spellings                               |
| Fact                | Here                                                         | In the app                                                                                      |
| ---------------     | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Era of a year       | `eraOfYear` in `tables.ts`                                   | `mapEraFromYear` in `src/services/conversion/MTFParser.mapping.ts`, `src/types/temporal/Era.ts` |
| Unit id             | `unitId` in `tables.ts`                                      | `generateUnitId` in the same file                                                               |
| Equipment id        | `equipmentId` in `tables.ts`                                 | `normalizeEquipmentId` in the same file                                                         |
| Weapon quirks       | `appendWeaponQuirk`: an invalid line is an error             | `src/utils/serialization/weaponQuirkParsing.ts` drops it                                        |
| BLK blocks          | `parseBlkTags`: text                                         | `extractBlkTags` makes lists and loses blank lines; 5,536 of 5,552 files differ                 |
| Infantry motion     | `infantryMotion` in `families/infantry/motion.ts`: no `foot` | `lookupDeclaredInfantryMotion` in `src/utils/construction/infantry/infantryMotionFacts.ts`      |
| Fact                | Here                                                         | In the app                                                                                      |
| ------------------- | ------------------------------------------------             | ----------------------------------------------------------------------------------------------- |
| Era of a year       | `eraOfYear` in `tables.ts`                                   | `mapEraFromYear` in `src/services/conversion/MTFParser.mapping.ts`, `src/types/temporal/Era.ts` |
| Unit id             | `unitId` in `tables.ts`                                      | `generateUnitId` in the same file                                                               |
| Equipment id        | `equipmentId` in `tables.ts`                                 | `normalizeEquipmentId` in the same file                                                         |
| Weapon quirks       | `appendWeaponQuirk`: an invalid line is an error             | `src/utils/serialization/weaponQuirkParsing.ts` drops it                                        |
| BLK blocks          | `parseBlkTags`: text                                         | `extractBlkTags` makes lists and loses blank lines; 5,536 of 5,552 files differ                 |
| Battle armor motion | `JUMP`, `GROUND`, `UMU`, `MOTORIZED`                         | `parseBlkMovementMode` answers `INF_JUMP`, `INF_LEG`, `INF_UMU`, `INF_MOTORIZED`                |
| BA manipulator      | The exact internal name                                      | `battleArmorArmManipulators` also takes aliases and ignores case                                |
| Capital `UnitType`  | Also `DropShip`, `JumpShip`, `WarShip`                       | `BLK_UNIT_TYPE_MAP` has one spelling of each                                                    |

## Porting a family

Python is frozen. The output must be the same byte for byte, including errors of
the original; report a suspected bug, do not fix it.

1. Record the reference once: `scripts/unit-conversion/record-python.sh run1`
   (three to four minutes; the header says what it needs).
2. Write `families/<name>.ts` after the example of `protomech.ts`, and add one
   line to `families/index.ts`. Everything else is shared.
3. Run `npm run units:compare -- --family <name>`. It converts the whole source
   in all three forms and prints, for each file, the first field that differs.
   It is done at `0 differences`, with the file count of the recording.
4. Port the Python tests of the family.

Rules that save time:

- **Key order is output.** Write the object in Python's order. A key with the
  value `undefined` is left out; `null` is written.
- **Floats.** Python writes `35.0` for a float. Wrap it: `new Float(35)`. The
  writer refuses an unwrapped fraction. For a whole number that is `35` in one
  file and `35.0` in another, look at the Python type, not at the value.
- **Keys from the source** (locations with digits, names) go in a `Map`; an object
  would move number-like keys to the front.
- **`SourceError`** is Python's `ValueError`: this source is rejected. Any other
  error is a bug in the port and stops the run. Use `repr` for quoted values.
- Never use `trim`, `split(/\s/)`, `parseFloat`, `Number(text)`, `Math.round`,
  `toFixed` or `localeCompare` on source values. `python-values.ts` and
  `compareText` have the versions that give Python's answer.
- Put a rule into `blk-fields.ts` or `tables.ts` only when a second family needs it.

### Python files and their place

| Python                                                                                                          | TypeScript                                                                      |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `blk_common.py`                                                                                                 | `source.ts`, `tables.ts`, `blk-fields.ts`                                       |
| `blk_unit_fields.py`, `weapon_quirks.py`                                                                        | `blk-fields.ts`; `vehicle_patchwork_armor_fields` goes to `families/vehicle.ts` |
| `blk_conversion_runner.py`, `unit_index.py`                                                                     | `catalog.ts`, `convert.ts`                                                      |
| `export_vehicle_aero_json.py`, `strict_provenance.py`                                                           | `strict-export.ts`, `convert.ts`                                                |
| `schema_gate.py`, `run_schema_validation_only.py`                                                               | `schema.ts`, `validate-catalog.ts`                                              |
| `blk_protomech_converter.py`                                                                                    | `families/protomech.ts`                                                         |
| `blk_battlearmor_converter.py`, `blk_battlearmor_fields.py`                                                     | `families/battlearmor.ts`                                                       |
| `blk_capital_converter.py`, `blk_capital_tables.py`                                                             | `families/capital.ts`                                                           |
| `blk_vehicle_*.py`, `combat_vehicle_engine.py`                                                                  | `families/vehicle*.ts`                                                          |
| `blk_aerospace_*.py`, `blk_small_craft_armor_weight.py`                                                         | `families/aerospace.ts` or a folder                                             |
| `blk_infantry_*.py`                                                                                             | `families/infantry/`                                                            |
| `blk_vehicle_*.py`, `combat_vehicle_engine.py`                                                                  | `families/vehicle.ts` or a folder                                               |
| `blk_aerospace_*.py`, `blk_small_craft_armor_weight.py`                                                         | `families/aerospace/`                                                           |
| `blk_infantry_*.py`                                                                                             | `families/infantry.ts` or a folder                                              |
| `mtf_converter.py`, `mtf_parser*.py`, `mtf_source_equipment.py`, `mtf_serialized_models.py`, `enum_mapping*.py` | `families/battlemech/`                                                          |

Not carried over:

- `run_validation.py`, `validator.py`, `schema.sql`: an old check against a database.
- `blk_schema_writers.py`: one writer remains, so nothing has to be channelled.
- The export without `--strict`, which no caller uses, and the `unit_index.py`
  command; converting writes the index.
- The 5 MB limit for manifests.

Not decided here, because they are not conversion: `mtf_text_regeneration.py`,
`quirk_regeneration.py`, `quirk_json.py`, `append_pinned_bv_references.py`,
`extract_types.py`, `java_*.py`, `reference_policy*.py`, `source_*.py`.

### Traps by family, hardest first

- **BattleMechs** (4,263): own index without `unitType`; folders by era and rules
  level; ids kept with `--preserve-ids-from` (compared as `catalog-keep-ids`);
  a trailing newline that is kept; key order from dataclasses that skip `None`;
  weapons matched against critical slots, with spread mounts and warnings.
- **Infantry** (1,820): divisors are floats; numbers follow an `isdigit` rule;
  custom beast mounts; strict UTF-8; its own MUL id rule; each parity target
  names its field.
- **Vehicles** (1,444): ported. A support rating of a fractional tonnage is a
  float unless the cap of 500 replaces it. The app spells armor locations
  `Front Right`; the catalog spells them `FRONT_RIGHT`. The strict export takes
  fixed-wing support units through `convertOther` (the aerospace converter);
  parity looks at the last design.
- **Aerospace** (620): Python runs TypeScript for the Small Craft armor weight, so
  call that code directly; four catalog folders (three in the strict export) and `unsupportedUnitTypes`; BAR
  armor; rounding to two digits.
- **Vehicles** (1,444): engine rating and suspension; armor layouts and patchwork
  armor; several floats; its own file-name rule; the strict export also takes
  fixed-wing support units (`convertOther`); parity looks at the last design.
- **Aerospace** (620, ported): the catalog also reads `vehicles`, the strict
  export does not; `aerospace.convert` also serves the strict `vehicles` folder.
  No pinned source has `<armorWeight>`, so only the tests reach that path.
- **Battle armor** (1,188): strict UTF-8; block names in lower case; Unicode digits;
  float sizes; the weight class stands in the index.
- **Capital ships** (394): armor code 0 becomes 41; gravity decks; plain `skipped`.

### Differences from Python on purpose

These do not occur in the pinned source. A missing source folder and two designs
with one file name are errors. An invalid UTF-8 file has another message. Digits
outside ASCII are an error.

### Reference

mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`, recorded 2026-12-22 from
MekStation `8d401bfef`. Two runs gave the same 14,141 files.

| Family      | Units | Strict rows | Skipped                      |
| ----------- | ----: | ----------: | ---------------------------- |
| battlemechs | 4,263 |       4,263 | 0                            |
| vehicles    | 1,444 |       1,453 | 9                            |
| aerospace   |   620 |         611 | 1,217 unsupported, 227 other |
| capital     |   394 |         394 | 0                            |
| battlearmor | 1,188 |       1,188 | 0                            |
| infantry    | 1,820 |       1,820 | 0                            |
| protomechs  |    86 |          86 | 0                            |

The committed catalog is older than the converters for two families, with either
language: every aerospace file lacks `sourceTechType`, and 4,262 of 4,263
BattleMech files hold other data. The other families hold the same data, some of
them formatted by hand. So `--check` against `public/data/units` reports
differences today.

### Python tests

| Python                                                                                                                           | TypeScript                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test_blk_protomech.py` (8)                                                                                                      | `protomech.test.ts`                                                                                                                                           |
| `test_blk_armor_codes.py` (4)                                                                                                    | `blk-fields.test.ts`; the missing-module and working-directory cases cannot occur with imports                                                                |
| `test_blk_engine_codes.py` (8)                                                                                                   | `blk-fields.test.ts`, `protomech.test.ts`, `catalog.test.ts`; Small Craft, MTF and per-family cases go with their family                                      |
| `test_mixed_tech_sides.py` (22)                                                                                                  | `blk-fields.test.ts`; the MTF cases go with BattleMechs                                                                                                       |
| `test_weapon_quirk_conversion.py` (6)                                                                                            | `blk-fields.test.ts`, `protomech.test.ts`, `schema.test.ts`; other families with their family                                                                 |
| `test_unit_index.py` (35)                                                                                                        | `catalog.test.ts`, `schema.test.ts`; the cases about options of the dropped index command have no counterpart, and the MTF index goes with BattleMechs        |
| `test_blk_infantry.py` (12)                                                                                                      | `infantry.test.ts`, also the infantry cases of the Mixed chassis, Mixed sides and quirk tests                                                                 |
| `test_strict_family_export.py` (3), `test_export_vehicle_aero_json.py` (6)                                                       | `catalog.test.ts`; the Windows drive cases tested Python path handling                                                                                        |
| `test_technology_advancements_schema.py` (3), `test_patchwork_tech_base_schema.py` (6)                                           | `schema.test.ts`                                                                                                                                              |
| `test_mtf_component_vocabulary.py`, `test_mtf_armor_types.py`                                                                    | `battlemech-names.test.ts`, `battlemech.test.ts`; file and working-directory errors cannot occur with imports                                                 |
| `test_mtf_slot_only_equipment.py`                                                                                                | `battlemech-weapons.test.ts`                                                                                                                                  |
| `test_mtf_catalog_regeneration.py`, `test_mtf_risc_heat_sink_override_kit.py`                                                    | `battlemech-catalog.test.ts`, `battlemech.test.ts`                                                                                                            |
| `test_mtf_text_regeneration.py`                                                                                                  | none; it is not conversion                                                                                                                                    |
| the other `test_mtf_*.py`                                                                                                        | `battlemech.test.ts`                                                                                                                                          |
| every other `test_blk_*.py` and `test_mtf_*.py`, `test_vehicle_suspension.py`, `test_support_vehicle_engine.py`                  | with their family                                                                                                                                             |
| `test_armor_identity_owner.py`, `test_armor_accepted_names.py`                                                                   | `battlemech-names.test.ts`, `src/types/formats/__tests__/armorIdentity.test.ts`                                                                               |
| `test_vehicle_suspension.py`, `test_support_vehicle_engine.py`, `test_blk_vehicle_*.py`                                          | `vehicle*.test.ts`, also the vehicle cases of shared tests; fixed-wing support goes with aerospace                                                            |
| `test_armor_identity_owner.py`, `test_armor_accepted_names.py`                                                                   | with BattleMechs; they check the shared armor table against MTF spellings                                                                                     |
| Python                                                                                                                           | TypeScript                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test_blk_protomech.py` (8)                                                                                                      | `protomech.test.ts`                                                                                                                                           |
| `test_blk_armor_codes.py` (4)                                                                                                    | `blk-fields.test.ts`; the missing-module and working-directory cases cannot occur with imports                                                                |
| `test_blk_engine_codes.py` (8)                                                                                                   | `blk-fields.test.ts`, `protomech.test.ts`, `catalog.test.ts`; Small Craft, MTF and per-family cases go with their family                                      |
| `test_mixed_tech_sides.py` (22)                                                                                                  | `blk-fields.test.ts`; the MTF cases go with BattleMechs                                                                                                       |
| `test_weapon_quirk_conversion.py` (6)                                                                                            | `blk-fields.test.ts`, `protomech.test.ts`, `schema.test.ts`; other families with their family                                                                 |
| `test_unit_index.py` (35)                                                                                                        | `catalog.test.ts`, `schema.test.ts`; the cases about options of the dropped index command have no counterpart, and the MTF index goes with BattleMechs        |
| `test_strict_family_export.py` (3), `test_export_vehicle_aero_json.py` (6)                                                       | `catalog.test.ts`; the Windows drive cases tested Python path handling                                                                                        |
| `test_technology_advancements_schema.py` (3), `test_patchwork_tech_base_schema.py` (6)                                           | `schema.test.ts`                                                                                                                                              |
| `test_blk_battlearmor_fidelity.py` (14), battle armor cases of `test_blk_mixed_chassis.py` and `test_weapon_quirk_conversion.py` | `battlearmor.test.ts`; the technology strings are covered by `protomech.test.ts`, which uses the same reader                                                  |
| `test_blk_capital_converter.py` (28), `_extended.py` (13), `_mixed_tech.py` (9)                                                  | `capital.test.ts`; dropped: output options of the Python command, the source-text check, and cases that regenerate from mm-data (`units:compare` covers them) |
| every other `test_blk_*.py` and `test_mtf_*.py`, `test_vehicle_suspension.py`, `test_support_vehicle_engine.py`                  | with their family                                                                                                                                             |
| `test_armor_identity_owner.py`, `test_armor_accepted_names.py`                                                                   | with BattleMechs; they check the shared armor table against MTF spellings                                                                                     |
| Python                                                                                                                           | TypeScript                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------                  | -------------------------------------------------------------------------------------------------------------------------------------------------------       |
| `test_blk_protomech.py` (8)                                                                                                      | `protomech.test.ts`                                                                                                                                           |
| `test_blk_armor_codes.py` (4)                                                                                                    | `blk-fields.test.ts`; the missing-module and working-directory cases cannot occur with imports                                                                |
| `test_blk_engine_codes.py` (8)                                                                                                   | `blk-fields.test.ts`, `protomech.test.ts`, `catalog.test.ts`; Small Craft, MTF and per-family cases go with their family                                      |
| `test_mixed_tech_sides.py` (22)                                                                                                  | `blk-fields.test.ts`; the MTF cases go with BattleMechs                                                                                                       |
| `test_weapon_quirk_conversion.py` (6)                                                                                            | `blk-fields.test.ts`, `protomech.test.ts`, `schema.test.ts`; other families with their family                                                                 |
| `test_unit_index.py` (35)                                                                                                        | `catalog.test.ts`, `schema.test.ts`; the cases about options of the dropped index command have no counterpart, and the MTF index goes with BattleMechs        |
| `test_strict_family_export.py` (3), `test_export_vehicle_aero_json.py` (6)                                                       | `catalog.test.ts`; the Windows drive cases tested Python path handling                                                                                        |
| `test_technology_advancements_schema.py` (3), `test_patchwork_tech_base_schema.py` (6)                                           | `schema.test.ts`                                                                                                                                              |
| `test_blk_aerospace_*.py` (7), `test_blk_small_craft_armor_weight.py`                                                            | `aerospace*.test.ts`, with the aircraft cases of the shared test files; the subprocess, source-text and module-identity cases cannot occur with imports       |
| every other `test_blk_*.py` and `test_mtf_*.py`, `test_vehicle_suspension.py`, `test_support_vehicle_engine.py`                  | with their family                                                                                                                                             |
| `test_armor_identity_owner.py`, `test_armor_accepted_names.py`                                                                   | with BattleMechs; they check the shared armor table against MTF spellings                                                                                     |

## When Python goes

`strict-provenance-inputs.json` must name this folder instead of the Python
folder, or the receipts stop noticing changes in the converters.
