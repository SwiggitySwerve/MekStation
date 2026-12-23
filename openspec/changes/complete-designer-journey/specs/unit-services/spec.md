## ADDED Requirements

### Requirement: Saved design downloads with read-back

A saved design's detail page SHALL offer its design as the MegaMek text format its family uses: MTF for BattleMechs and BLK for vehicles, aerospace, Battle Armor, infantry and ProtoMechs. Capital ships SHALL stay view-only and offer no file, and a unit type with no file format SHALL say so. The file SHALL be written only from the saved revision the page displays. A load that answers for another design, names no revision or serves a different revision SHALL stop the download and ask for a reload. Before offering the file, the service SHALL import it with MekStation's own library importer and check that it imports as the same chassis, model, unit type and recorded tonnage, that each mount reads back with the same item and location (including MTF critical slots and Battle Armor trooper and anti-personnel assignments), that every other saved construction setting reads back the same apart from library bookkeeping, and that writing the imported design again gives the same file. A file that does not import, imports as another unit or cannot be written SHALL be refused with its details and nothing SHALL be downloaded. Each other difference, and each saved fact the format cannot hold, SHALL be listed as a caveat. The player SHALL download a file with caveats only by choosing to. The page SHALL NOT describe any file as lossless or as equivalent in another program, and SHALL state that other programs may read the file differently. The file name SHALL use only the chassis and model, made safe for a file system. Leaving the page or starting a newer request SHALL cancel an earlier download.

#### Scenario: Clean read-back

- **GIVEN** a saved design whose file reads back with no differences
- **WHEN** the player chooses Download
- **THEN** the file SHALL download and the page SHALL say MekStation imported it back as this design and wrote the same file again, without calling it lossless

#### Scenario: File that drops a saved fact

- **GIVEN** a saved BattleMech with a weapon quirk saved without a slot
- **WHEN** the player chooses Download MTF
- **THEN** the page SHALL list the quirk the MTF cannot place and offer Download anyway and Cancel
- **AND** no file SHALL download until the player chooses Download anyway

#### Scenario: Battle Armor mount placement

- **WHEN** a Battle Armor download reads back with a weapon on another trooper or without its anti-personnel mount
- **THEN** the preview SHALL identify the difference before the file can download
- **AND** Squad and Point names for the shared block SHALL compare alike
- **AND** trooper labels that the writer maps to the same number SHALL compare alike
- **AND** moving a slotless item into the shared block SHALL count as a change

#### Scenario: Newer revision in the library

- **GIVEN** the page shows version 2 and the design was saved again as version 3
- **WHEN** the player chooses Download
- **THEN** no file SHALL be written and the page SHALL ask the player to reload

#### Scenario: A split weapon changes a secondary slot

- **WHEN** the file places the same weapon in its original primary slots but moves a split or spread critical slot elsewhere
- **THEN** the preview SHALL show that weapon's changed placement before offering the file
- **AND** listing the same cells in a different order SHALL keep the placement unchanged

### Requirement: Import construction diagnostics and reopen admission

A successful `POST /api/units/import` SHALL return parser notes as `warnings` and, separately, `constructionWarnings`: the deduplicated errors and warnings recorded in the saved definition's `blkSource.diagnostics`. Construction diagnostics SHALL NOT refuse an import and SHALL NOT add a check. Only BLK imports, and JSON that already carries a saved `blkSource`, SHALL have them. MTF and other JSON imports report none because none are computed. The import dialog SHALL state this before a file is chosen. When diagnostics exist, the dialog SHALL label them construction issues, keep them apart from import notes, say the unit is in the library and link to it for review. A raw JSON or versioned-envelope unit SHALL pass the same `loadUnitDefinition` admission that reopens a saved row, or receive 400 `Validation failed` with the field issues before any name check or write. Legacy JSON that names the design only by `variant` SHALL have `model` copied from `variant`; a present non-string `model` SHALL be refused. A drop of several files SHALL be refused rather than importing only the first. The source text SHALL be recorded as provenance of the import, not as proof of equivalence with an upstream file.

#### Scenario: BLK import with saved construction issues

- **GIVEN** a BLK file whose handler records construction errors
- **WHEN** the player imports it
- **THEN** the unit SHALL be saved and the dialog SHALL say "Imported with construction issues", list them apart from import notes and link to the saved unit

#### Scenario: JSON that would not reopen

- **GIVEN** a raw JSON unit missing a field the unit contract requires
- **WHEN** it is imported
- **THEN** the route SHALL return 400 with the field issues and SHALL save nothing

#### Scenario: Exported JSON round trip

- **WHEN** an exported envelope, or an edited raw export, is imported again
- **THEN** it SHALL be admitted and saved as a new library unit
- **AND** a BLK family with an explicit empty model SHALL keep that model on restore
- **AND** omitting both the model and variant SHALL still fail validation
