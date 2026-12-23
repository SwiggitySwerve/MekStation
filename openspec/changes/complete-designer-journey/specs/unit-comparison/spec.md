## ADDED Requirements

### Requirement: Saved designs record their original

The BattleMech, vehicle, aerospace, Battle Armor, infantry and ProtoMech editors SHALL record the original in `sourceDefinition` on library save. This is the exact stock id the tab opened or, for a copy without an earlier original, the source design id and version. A save back to the tab's own library unit SHALL keep the recorded original, and a unit SHALL NOT record itself as its own original. A design saved without an original SHALL NOT gain one later. The record SHALL be lineage metadata only and SHALL NOT change a draft or library fingerprint.

#### Scenario: Stock-derived design keeps its stock original

- **GIVEN** a player opens a stock unit and saves an edited copy to the library
- **WHEN** they save again from the same tab, reopen the design and save, or save a further copy
- **THEN** each saved document SHALL record the same exact stock id as its original

#### Scenario: Copy of a saved design records the revision it came from

- **GIVEN** a player-created design saved at version 2
- **WHEN** the player saves it as a new library unit
- **THEN** the new unit SHALL record the first design's id and version 2 as its original
- **AND** the first design SHALL still record no original

### Requirement: Saved design comparison

`/compare` SHALL keep the stock catalog comparison when no saved design is named. `/compare?design=<id>[&designVersion=<n>]` SHALL compare that saved design, current or at the named saved version, against a base. With no `base` the base SHALL be the original the design recorded, resolved by its exact recorded id. `base=stock:<id>[&baseFamily=<family>]` SHALL choose a stock unit in that family, and `base=custom:<id>[&baseVersion=<n>]` SHALL choose another saved design at an exact version. The comparison SHALL NOT guess a base from chassis or model names. When no original is recorded, or the record is unreadable, the page SHALL ask the player to choose a base. A malformed link SHALL name the offending parameter instead of opening a guessed comparison. A missing design, a missing saved version and a recorded original no longer in the catalog SHALL each be reported distinctly.

#### Scenario: Open or refresh a comparison link

- **WHEN** a player opens or reloads the comparison page
- **THEN** the first browser render SHALL match the static page
- **AND** the stock search SHALL appear on `/compare` and stay hidden while a saved design link resolves

#### Scenario: Search the stock index

- **WHEN** a player searches stock units or chooses a stock base for a saved design
- **THEN** both pickers SHALL request `/api/catalog?includeBV=false` and preserve the family, search rules and result order
- **AND** the catalog SHALL skip unit-file reads and omit Battle Value for this request while preserving the enriched default and count-only responses
- **AND** the pickers SHALL distinguish loading from failure and report an error if the requested family has no usable index entries before filtering
- **AND** a search with no matching entries in an available family SHALL return an empty list

#### Scenario: Search and select a stock unit on a phone

- **GIVEN** a 320 px wide display
- **WHEN** the player opens either comparison mode
- **THEN** both modes SHALL use the same compact heading and two mode controls
- **AND** the initial stock prompt SHALL state the four-unit limit and give way to search results
- **AND** both searches SHALL announce an empty result without repeating the query
- **AND** the stock heading, search hint, selected unit and its statistics SHALL fit without horizontal scrolling at 200% text size

#### Scenario: Compare with the recorded original

- **GIVEN** a saved design that recorded a stock original
- **WHEN** the player opens its comparison without choosing a base
- **THEN** the base SHALL be that exact stock unit, labelled as the recorded original
- **AND** a base named in the link SHALL be labelled as a chosen base instead

#### Scenario: No recorded original

- **GIVEN** a saved design with no `sourceDefinition`, or one that records itself
- **WHEN** the player opens its comparison
- **THEN** no diff SHALL be shown and the page SHALL ask for a base

#### Scenario: Original recorded without a family

- **GIVEN** a saved vehicle that recorded a stock original id without a family
- **WHEN** the comparison resolves the base
- **THEN** it SHALL load that id from the vehicle catalog, not a BattleMech with the same id

#### Scenario: The response names a different unit or revision

- **WHEN** the library returns a different saved id or revision, or the stock response names another unit or family
- **THEN** the page SHALL identify which side could not load and withhold the comparison
- **AND** the library row SHALL determine the saved identity even when the document contains an older editor tab id

#### Scenario: Stock base chosen first

- **GIVEN** a link from a stock unit page that names that unit and its family as the base
- **WHEN** the player then picks a saved design
- **THEN** the comparison SHALL keep exactly that stock base
- **AND** a stock base the catalog does not have SHALL be reported before any design is picked

### Requirement: Comparison reads both sides the same way

The diff SHALL read both sides through the editor's open-and-save projection before comparing, so an untouched saved copy of a stock unit SHALL report no changes. Armor SHALL be compared per location with front and rear apart, listing only locations either side has. Equipment SHALL be keyed by catalog id, location and facing and counted per item and location, never by display name alone. A value missing from one side SHALL be shown as missing rather than invented, and an unrecorded equipment list SHALL be reported as not comparable rather than empty. Differing unit types SHALL produce a warning. A side the editor cannot read SHALL be compared as recorded, with a warning that naming or listing differences may appear as changes.

#### Scenario: Untouched copy

- **WHEN** an untouched saved copy of a stock Atlas or Manticore is compared with its original
- **THEN** no stat, armor or equipment row SHALL be marked changed

#### Scenario: Compare small units

- **WHEN** an edited Battle Armor squad is compared to its original
- **THEN** the diff SHALL show the squad size and armor per trooper without labelling the troop count as tons
- **AND** infantry SHALL show platoon counts and weapon assignments
- **AND** ProtoMechs SHALL retain their tonnage and armor by location

#### Scenario: Facing and rear armor

- **GIVEN** a saved BattleMech whose rear-mounted laser now faces forward and whose rear armor changed at an unchanged front value
- **WHEN** it is compared with its original
- **THEN** the laser SHALL appear as removed at the rear and added at the front
- **AND** the rear armor change SHALL be flagged at that location

#### Scenario: Read one change on a phone

- **WHEN** a player opens a comparison with one armor location changed
- **THEN** the page SHALL show the changed location and the total armor change with signed differences in aligned columns
- **AND** the player SHALL be able to show unchanged facts without horizontal scrolling
- **AND** opening a different base picker SHALL leave the applied base selected until a replacement is chosen

### Requirement: Unit pages link to the comparison

A saved design's detail page SHALL offer a comparison pinned to the saved version it displays. A stock unit's detail page SHALL offer a comparison that keeps that unit and its family as the base. A late response for a previous route SHALL NOT expose a comparison, edit or download for the wrong design.

#### Scenario: Saved page pins the displayed version

- **GIVEN** a saved design page showing version 3
- **WHEN** the player follows Compare design
- **THEN** the comparison SHALL open version 3 against its recorded original
