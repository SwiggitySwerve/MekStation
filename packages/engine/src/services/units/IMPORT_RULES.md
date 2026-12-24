# Unit source import

`importBLKDefinition` admits `protomechs`, `vehicles`, `aerospace`, `battlearmor`, `infantry` and `capital` through the existing BLK
parser, family handlers and shared definition validator. Vehicles dispatch to the
combat-vehicle, VTOL or support handler using the parser's discriminator, including
LargeSupportTank and SupportVTOL. Aerospace uses the fighter, conventional-fighter,
small-craft and dedicated FixedWingSupport handlers; the support handler's public
`canHandle` contract selects that subtype, including sources in the vehicle folder.
Aerospace armor retains the handler's arcs in `armor.byArc`, and movement retains
safe/max thrust. Heat sinks retain their count and use the native BV adapter's
shared `resolveBlkAerospaceHeatSinkType` mapping for the contract identity.
Full native facts and construction diagnostics remain in `blkSource`.
Battle armor uses `BattleArmorUnitHandler` and the shared
`projectBattleArmorDefinition` projection also consumed by custom editor saves.
Its contract tonnage is the nominal trooper count, with armor retained both as
`armorPerTrooper` and `armor.perTrooper`. Squad size, class, chassis, movement,
manipulators, mount flags and ordered equipment retain the current handler facts;
original native qualifiers and entity locations remain in the source snapshots.
Projection does not decode additional native mount effects or replace handler
movement/manipulator interpretation with converter semantics.
Infantry uses `InfantryUnitHandler` and `projectInfantryDefinition`, extracted
from the infantry editor-save branch without changing its output. Platoon
composition, primary/secondary weapon declarations and per-squad secondary counts
use that shared projection. `mapInfantryDefinition` remains the existing reverse
projection into editor state. Native motive declarations, augmentations,
specialization masks and effective protection flags remain available alongside
the handler's normalized facts. Infantry has no general handler equipment array;
the importer uses the existing line-list parser on retained raw tags to project
ordered equipment under `TROOPERS` and `FIELD_GUNS` contract locations, including
repeated guns, ammunition and armor kits.
It does not call the unimplemented handler deserializer or infer new native
movement, specialization or anti-Mek rules from the legacy editor enums.
DropShips, JumpShips, WarShips and Space Stations use the four capital handlers
and import as read-only capital records (owner ruling O2). Their definition has
the shape of the catalog ship: `capitalSourceRules.ts` states what a capital file
says (locations, required blocks, armor codes, crew, jump fields) for both the
catalog converter and `importBLKDefinition.capital.ts`. Equipment keeps the file
text as its name and takes the catalog's id (`catalogEquipmentId`), by which the
read-only view resolves Battle Value. The rules level and Mixed technology come
from the file's `<type>`, not from the handler's binary level. A missing required
block, an unsupported armor code or design type, and an equipment block the class
does not load are refused. The handler's construction diagnostics are retained
and reported; they do not refuse the import.
Other BLK families are unsupported.

Capital custom records have a read-only lifecycle under O2 and the capital
owner ruling: creation assigns a new identity at version 1, and subsequent
construction updates, overwrites and history reverts are rejected by the shared
repository write-access boundary. Both update and revert APIs return 403 with
`READ_ONLY`. The check covers the persisted type, saved definition and proposed
or reverted definition, so changing or clearing discriminators cannot bypass it.
Initial creation/import and library deletion remain available.

Malformed current stored or target-version JSON refuses updates and history reverts with
`VALIDATION_ERROR` (HTTP 400), without changing the record or its history. Known
capital records or proposed definitions retain `READ_ONLY` (HTTP 403), even when
the current stored or target-version JSON is malformed. For malformed current stored JSON, the
shared repository access check owns both outcomes. For a malformed target version, revert runs
that check first, without a target definition, and only then returns the malformed result, so
`READ_ONLY` still wins. Parse failure never grants write access.

Saved capital records reopen in the existing frozen viewer without an editor
store. Preview resolves the custom source reference, preserving print and PDF.
The saved detail page loads its unit-loader and tab-store dependencies only when
Open read-only is requested. Opening remains visible while chunks load; a failed
chunk shows an alert and retains the usable detail page.
The existing JSON backup download remains available as a read operation. Native
MTF/BLK and vault design exports remain unavailable; this adds no capital
construction save or editing workflow.

Construction-invalid but structurally representable
records remain loadable; handler diagnostics are retained, not used as a new gate.
No handler serializer is called. `blkSource` retains exact text, the full parsed
document, the complete handler unit and diagnostics. The definition projects
armor, movement and ordered equipment into the shared shape; native syntax,
original mount IDs/blocks and source-only fields remain in the snapshot.
`packages/engine/src/types/formats/blk-armor-codes.json` owns native armor-code-to-contract tags
for catalog conversion and vehicle/aerospace/capital BLK import, including BAR. Battle armor
reuses the existing `battleArmorContractArmorType` compatibility mapping. The editor-specific
encoder/decoder retains its existing supported subset and compatibility aliases.
ProtoMech import retains its existing `PROTO_ARMOR_CODES` admission subset.
Shared schema defaults do not certify native mount effects. Blank native model names
remain blank. This API does not promise new editor admission or native parity.

`importMTFDefinition` owns MTF source-to-definition orchestration. It calls the
existing MTF parser and `loadUnitDefinition` admission contract; it owns no native
parsing, construction, equipment, legality or BV rule. Structural admission does
not establish construction validity. No new construction-validity gate applies.

`POST /api/units/import` accepts `{ sourceFormat: 'mtf' | 'blk', sourceText: string }`
alongside existing raw JSON and versioned JSON envelopes (`formatVersion` `1.0.0`).
Failed parsing and unsupported contract fields return client diagnostics, retaining
parser warnings. A source request may carry `variant` to rename the design; it
replaces both `model` and `variant` before saving.

Raw JSON and envelope units pass the same `loadUnitDefinition` admission that
reopens a saved row: their own data with the allocated id, chassis and variant
laid over it, in their saved `family` (default BattleMechs). A unit that would
not reopen returns 400 `Validation failed` with the contract field issues and is
neither name-checked nor saved. Legacy JSON that names the design only by
`variant` (no `model` key) has `model` copied from `variant` before admission, so
it saves with the field the contract requires. A present `model` that is not a
string, including `null`, is refused. A BLK family's raw or envelope backup
can carry an explicit empty `model` just as the original file did. A missing
model and variant still fail admission. JSON admission checks structure only.

A successful import returns parser `warnings` and, separately,
`constructionWarnings`: the deduplicated errors and warnings in the saved
`blkSource.diagnostics`. Only BLK imports, or JSON that already carries a saved
`blkSource`, have these; they are retained handler verdicts, not a new check, and
never refuse the import. MTF and other JSON imports report no construction
diagnostics because none are computed. The import dialog states this before a
file is chosen; when diagnostics exist it labels them construction issues and
links to the saved unit for review.

The mounted unit-library import entry reaches this API through `useUnitImport`
and `CustomUnitApiService.importUnit`; source parsing remains owned by the API.
Accepted definitions retain source text and parser metadata through repository
persistence; the repository allocates a distinct custom identity. Existing name
conflicts return 409 without overwriting saved units. The suggested name is the
alternate variant for source imports and `chassis variant` for JSON; the dialog
offers the variant in either case.

The API does not authenticate caller-declared provenance as a pinned source.
The source text is provenance of this import, not proof of upstream equivalence.
`importMTF.test.ts` verifies pinned original bytes separately and exercises real
SQLite persistence and shared definition reload. It does not establish complete
MTF semantic or numerical parity. `importBLK.test.ts` verifies eight pinned
original-byte vehicle fixtures and eight aerospace sources through real SQLite,
the saved-unit API/client and shared definition reload, including pinned invalid
designs with retained construction diagnostics. Aerospace covers fighters,
conventional fighters, aerodyne/spheroid small craft and small/large FixedWingSupport.
Eight original-byte battle armor sources cover IS/Clan, squad sizes 1/3/4/5/6,
all five weight classes, biped/quad, jump/ground/UMU/VTOL, manipulators and AP
mounts. The Water Elemental Mining Suit remains loadable with its armor-date
diagnostic. A separately labelled **synthetic** modular-mount source supplements
these fixtures: none of the 1,188 pinned sources encodes a modular mount in its
equipment blocks. This synthetic case makes no claim of pinned modular coverage.
`importBLK.capital.test.ts` saves original sources of the four capital classes
(one of them Mixed) and reopens them read-only as the catalog ship.

Fourteen original-byte infantry fixtures cover Clan/IS, foot, jump, motorized,
tracked, wheeled, hover, native Microcopter, Motorized SCUBA and Submarine,
primary/secondary weapons, field guns/artillery, anti-Mek equipment, paratroops,
marines, armor kits and augmentations. Every fixture persists through real SQLite
and reloads through the saved-unit API/client and shared loader, retaining exact
source snapshots and platoon composition. The Clan Mechanized Tracked Point
(Laser) remains loadable with its `Maximum squad count is 4` diagnostic. This
proves import/persistence preservation, not full native semantics or BV parity.

The legacy `IMTFImporter` runtime-object interface and `MTFImportService` are
retired under owner ruling O2. Their exports, singleton factories and
`services.conversion.importer` registry entry are removed. No live caller used
the service or its JSON helpers. MTF source import uses `importMTFDefinition`
through `POST /api/units/import`; retirement changes no saved format or native
import rule.
