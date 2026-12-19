## ADDED Requirements

### Requirement: Prepared Weapon Mount Selection

Each device SHALL keep its per-design appearance choices and one device-level switch, "Show fitted weapon mounts when available", which SHALL be off by default. An explicit per-design choice SHALL always win, including an explicit choice of an original print or the Fitted body. With the switch off, Automatic SHALL select the gallery appearance exactly as it did before this change. With the switch on, Automatic SHALL select the approved prepared mount for a design that has one and the gallery appearance otherwise, and the Automatic option SHALL name the mount it will use. The switch SHALL be stored under its own key, separate from the per-design choices, and an unreadable value SHALL count as off. Choices and the switch SHALL NOT enter a design, combat record, session, save, wire message, event or replay. Changing either SHALL reload only miniature visuals.

#### Scenario: Off by default

- **GIVEN** a device with no stored miniature preferences
- **WHEN** a battle shows a design that has an approved prepared mount
- **THEN** both battle views SHALL draw its gallery appearance and SHALL fetch no mount file

#### Scenario: Turn the switch on

- **GIVEN** the switch is on
- **WHEN** a battle shows designs without an explicit choice
- **THEN** each design with an approved mount SHALL request that mount
- **AND** each design without one SHALL keep its gallery appearance

#### Scenario: An explicit choice wins

- **GIVEN** a player explicitly chose the original print for one design and a prepared mount for another
- **WHEN** the switch is turned on and then off
- **THEN** the first design SHALL keep the original print and the second SHALL keep the mount in both states

#### Scenario: Preferences stay on the device

- **WHEN** a player toggles the switch or changes a choice during a running battle
- **THEN** the serialized session, the saved game and the replay SHALL be byte-identical to the same battle without the change
- **AND** only the affected miniature requests SHALL change

#### Scenario: Unreadable or shared storage

- **WHEN** the stored switch value is corrupt, storage is unavailable, or another tab changes the switch
- **THEN** a corrupt or unavailable value SHALL behave as off
- **AND** an open battle SHALL follow a change made in another tab without changing its session

### Requirement: Prepared Weapon Mount Workshop Browsing

The Workshop SHALL let a player browse prepared weapon mounts without changing any preference. Choosing a mount card SHALL select and preview it only. A separate explicit control SHALL apply the selected mount to battle for that exact stock design on this device. Compare original SHALL show the source sculpt and the mount at the same studio angle with the original author's terms. Choosing Automatic SHALL restore whatever Automatic means under the current device switch.

#### Scenario: Browse without applying

- **GIVEN** a player opens the prepared mount filter and chooses several cards across pages
- **WHEN** the player leaves the Workshop
- **THEN** the stored appearance choices SHALL be unchanged
- **AND** a battle SHALL draw the same appearances as before browsing

#### Scenario: Apply explicitly

- **WHEN** the player uses the apply control on a selected mount
- **THEN** the choice SHALL be stored for that exact stock design only
- **AND** other designs on the same body SHALL keep their choices

#### Scenario: Reach every mount

- **WHEN** the filter matches more mounts than fit on one page
- **THEN** every approved mount SHALL remain reachable by paging

#### Scenario: Compare and restore

- **GIVEN** a selected mount
- **WHEN** the player chooses Compare original and then Automatic
- **THEN** the source sculpt and the mount SHALL turn together at the same studio angle with the original author's terms shown
- **AND** after Automatic the stored choice for that design SHALL be removed and the design SHALL follow the device switch

### Requirement: Prepared Weapon Mount Catalog Integrity

The catalog SHALL validate each prepared mount entry when it loads and SHALL drop an invalid entry instead of throwing. An entry SHALL be invalid when its stock design, prepared body or base appearance is missing, when its source or source hash disagrees with its base appearance, when its body is not a biped, when its manifest, signature or connection contract version is unknown, or when its credits are missing. When more than one entry names the same stock design, every entry for that design SHALL be dropped. Each dropped entry SHALL be logged through the shared logger with its ID and reason. The rest of the catalog, the gallery and every page that imports them SHALL stay usable. The offline verifier and a Jest test SHALL fail when the installed pack yields any dropped entry. A stored choice that names a dropped entry SHALL fall back to Automatic.

#### Scenario: One bad entry

- **GIVEN** a manifest with one entry whose base appearance does not exist and one valid entry
- **WHEN** the catalog loads
- **THEN** the valid entry SHALL be offered, the invalid one SHALL NOT be offered, and a warning SHALL name the invalid entry's ID
- **AND** Quick Game, the solo board, the Workshop and the unit picker SHALL render

#### Scenario: Two entries for one design

- **WHEN** two entries name the same stock design
- **THEN** neither SHALL be offered and that design SHALL keep its gallery appearance

#### Scenario: Checks fail on a dropped entry

- **WHEN** the installed pack contains an entry the catalog would drop
- **THEN** the offline verifier SHALL exit with failure and the catalog Jest test SHALL fail

#### Scenario: Choice names a dropped entry

- **GIVEN** a stored choice names an entry that the catalog dropped
- **WHEN** a battle resolves that design
- **THEN** it SHALL use Automatic under the current device switch

### Requirement: Prepared Weapon Mount Delivery

A prepared weapon mount SHALL be delivered either as a complete board and studio pair, or as one prepared body shared by its designs plus a per-design additions file at each level. The nine pilot appearances SHALL stay complete pairs. Each downloaded file SHALL match its pinned digest, level and identity before it is decoded. Split files SHALL be joined after decoding by concatenating their parts in body coordinates, with no seat solving, fitting or geometric search at run time. An additions file SHALL contain only motion groups present in its body and no cockpit glass, and SHALL name the exact prepared body revision it was fitted to; any mismatch SHALL reject the mount. Every joined part SHALL report the mount's own asset identity. Designs that share a body SHALL fetch that body's file once per level while it is cached.

#### Scenario: Join a split mount

- **GIVEN** a split mount whose body and additions files match their pinned digests
- **WHEN** the board loads it
- **THEN** the drawn parts SHALL be the body's parts followed by the additions' parts, unchanged
- **AND** every part SHALL report the mount's asset ID

#### Scenario: Stale body

- **GIVEN** an additions file that names a body revision other than the installed one
- **WHEN** the board loads the mount
- **THEN** the mount SHALL be rejected and the board SHALL draw the Automatic appearance

#### Scenario: Invalid additions

- **WHEN** an additions file contains cockpit glass, a motion group its body lacks, or a file that fails its digest
- **THEN** the mount SHALL be rejected and nothing from that additions file SHALL be drawn

#### Scenario: Shared body

- **GIVEN** two designs in one battle use split mounts on the same prepared body
- **WHEN** both load at board level
- **THEN** the body file SHALL be requested once and each additions file once

#### Scenario: Pilot pairs unchanged

- **WHEN** a pilot appearance loads
- **THEN** its board and studio files SHALL match the digests recorded before this change

### Requirement: Prepared Weapon Mount Split Equivalence

A body SHALL use split delivery only after a recorded proof shows, for every design on that body and at both levels, that the joined parts equal the complete build within stated tolerances. Triangle counts and the set of parts by motion group and material SHALL be equal. After de-normalizing to model coordinates and canonicalizing each triangle, positions SHALL agree within 1e-4 model units and normals within 1e-3. At each of the offline verifier's ten board poses, Orbit material bucket triangle counts SHALL be equal; model top, ground contact and bounds SHALL agree within 1e-4; Tabletop frames SHALL differ in at most 0.1 % of opaque pixels; and the silhouette hit path area SHALL agree within 0.5 %. The proof SHALL fail when one additions triangle is removed, one vertex is moved by 1e-3, or one part is assigned to the wrong motion group. A body whose proof fails SHALL keep complete pairs.

#### Scenario: Prove the format on the pilot

- **WHEN** the proof runs on the nine pilot designs at both levels before any other body is converted
- **THEN** all 18 comparisons SHALL pass within the stated tolerances and the result SHALL be recorded with the inputs' digests

#### Scenario: Broken inputs fail

- **WHEN** the proof runs with a removed additions triangle, a vertex moved by 1e-3, or a part in the wrong motion group
- **THEN** each run SHALL fail and name the failing design, level and check

#### Scenario: A body fails the proof

- **WHEN** any design on a body fails a comparison
- **THEN** that body's designs SHALL ship as complete pairs until the cause is found and the proof passes

### Requirement: Prepared Weapon Mount Authoring

Prepared bodies, seats, modules, assemblies and approvals SHALL be authored offline as data under connection contract version 1 of the miniature weapon mount plan. A new body SHALL be added through recipe data without game code changes. The installed mount pack SHALL be reproducible from in-repo recipes plus source prints pinned by hash, and source prints SHALL stay outside tracked and public files. A change to a source, preparation, parent, fit, roster, module or rights record, or an unknown contract version, SHALL invalidate the affected approval until a new review is recorded. Every adapted model SHALL keep its original author, source, terms and derivative credits. The offline verifier SHALL check every installed mount, print the number of bodies, mounts, files and poses it checked, and fail when it checks none.

#### Scenario: Rebuild in check mode

- **WHEN** the mount builder runs in check mode with the pinned source prints present
- **THEN** every installed mount file and the manifest SHALL be reproduced byte for byte or the check SHALL fail and name the differing file

#### Scenario: Changed input needs review

- **GIVEN** an approved mount
- **WHEN** its source hash, preparation revision, fit, roster signature, module revision or rights record changes
- **THEN** the builder SHALL refuse to emit that mount until a new review records the changed values

#### Scenario: Credits travel with the model

- **WHEN** a mount is shown in the Workshop or downloaded
- **THEN** its original author, source, terms and the adaptation notice SHALL be shown

#### Scenario: A verifier run that checks nothing fails

- **WHEN** the offline verifier finds zero mounts or prints no result line
- **THEN** it SHALL exit with failure

### Requirement: Prepared Weapon Mount Coverage States

Every stock design that has a gallery body SHALL end in exactly one recorded state: matched, when the artist's appearance already depicts its weapons; mounted, when an installed approved mount covers it; or fixed, when it keeps a gallery appearance for a stated reason. The record SHALL be generated from data and checked offline. A design with no state, with more than one state, marked mounted without an installed approved mount, or marked fixed without a reason SHALL fail the check.

#### Scenario: Complete coverage

- **WHEN** the coverage check runs over every stock design that has a gallery body
- **THEN** each design SHALL appear exactly once with one of the three states
- **AND** the check SHALL print the count of each state

#### Scenario: Incomplete record

- **WHEN** one design is missing, listed twice, mounted without an installed mount, or fixed without a reason
- **THEN** the check SHALL fail and name that design

### Requirement: Grounded Prone Miniature Posture

A prone miniature SHALL rest on its body in Tabletop, Orbit and the Workshop. In the prone pose no vertex SHALL lie below the ground plane, the lowest vertex SHALL touch it, and the support SHALL include the lower motion group rather than only a weapon or arm tip. The prone pose SHALL be the same for every heading and torso twist and identical on repeated placement. Standing and wrecked poses SHALL be unchanged. This SHALL apply equally to procedural bodies, gallery prints, complete mounts and joined split mounts.

#### Scenario: A long barrel does not hold the figure up

- **GIVEN** the installed PNT-9R prepared mount, whose forearm PPC projects forward of the body
- **WHEN** it is drawn prone
- **THEN** its lower motion group SHALL touch the ground and no vertex SHALL lie below it

#### Scenario: Stable rest

- **WHEN** the same prone miniature is drawn at every heading and both torso twists, and placed twice
- **THEN** its prone pitch and ground contact SHALL be identical in every case

#### Scenario: Other poses unchanged

- **WHEN** every installed gallery and mount model is drawn standing and wrecked
- **THEN** the posed vertices SHALL equal those drawn before the prone change

### Requirement: Miniature Model Files Delivered Outside Git

The repository SHALL keep the gallery manifest `public/miniatures/manifest.json` and the mount manifest `public/miniature-mounts/manifest.json`, and SHALL NOT track the board GLB, studio GLB or WebP thumbnail files they describe. The two manifests SHALL be the authority for the model files: each file a manifest names SHALL be accepted only with that manifest's SHA-256 and size. The files SHALL be published as a tagged release of a separate repository holding one bundle per gallery body, one bundle per mount base body, one bundle of all thumbnails and an `index.json` that lists each bundle and each file in it with its size and SHA-256. A bundle MAY be published compressed; the index SHALL then name the encoding and record each bundle's decoded size, and the command SHALL check a bundle's published size and SHA-256 before decoding it and SHALL refuse a bundle that decodes to any other size. `config/miniature-packs.json` SHALL pin the repository, the release tag, the download address and the SHA-256 and size of `index.json`.

`npm run miniatures:fetch` SHALL read `index.json`, check it against the pin, and check that every bundle it needs is in the index and holds exactly the manifest files that bundle should hold. It SHALL check every file it downloads against both the index and the manifests and SHALL write only files that pass. A mismatch SHALL be reported by name, SHALL leave that bundle's files unwritten and SHALL make the command exit with failure. While the pin records no index hash, the command SHALL refuse the pinned release and SHALL accept only an explicitly given folder or address. The command SHALL accept a subset of gallery bodies, SHALL skip files already present with the right size and hash, and SHALL print one summary line.

Without the model files the app SHALL keep working. The Workshop SHALL list every design from the manifests and SHALL draw a placeholder for a thumbnail that cannot load. When the server answers that a thumbnail file does not exist, the Workshop SHALL say that some model files are missing: a development build SHALL name the fetch command, and any other build SHALL say the files are not included in the build. A thumbnail that fails for any other reason SHALL NOT produce that statement. A battle SHALL draw the built-in pieces for a model whose file is missing, as it does for any model that fails to load, and SHALL NOT change combat data, the session or the replay. A Jest test that reads model bytes SHALL be skipped when the files are not installed, and SHALL fail when the files are missing and `MEKSTATION_REQUIRE_MODELS=1` is set. One CI job SHALL fetch the pack and run every such test with that variable set, and SHALL fail when any of them is skipped or none runs.

#### Scenario: Only the manifests are tracked

- **WHEN** the repository's tracked files under `public/miniatures/` and `public/miniature-mounts/` are listed
- **THEN** the list SHALL contain the two manifests and no GLB or WebP file

#### Scenario: Fetch the whole pack

- **GIVEN** a published release whose `index.json` matches the pin
- **WHEN** a player runs `npm run miniatures:fetch` in a checkout with no model files
- **THEN** every file both manifests name SHALL be written with the manifest's size and SHA-256
- **AND** a second run SHALL download nothing

#### Scenario: Refuse a mismatch

- **WHEN** `index.json` differs from the pinned hash or size, a bundle member differs from the index or the manifest, a bundle is short, or a member would land outside the two model folders
- **THEN** the command SHALL name the failing file or bundle, SHALL write nothing from that bundle and SHALL exit with failure

#### Scenario: Fetch part of the pack

- **WHEN** a player fetches named gallery bodies only
- **THEN** the command SHALL fetch those bodies' bundles and the mount bundles for those bodies, and SHALL fetch the thumbnails only when asked
- **AND** every design whose files were not fetched SHALL behave as if the files were not installed

#### Scenario: Run without the files

- **GIVEN** a checkout or build without the model files
- **WHEN** a player opens the Workshop and starts a battle
- **THEN** the Workshop SHALL list every design, SHALL draw a placeholder for each thumbnail and SHALL say that some model files are missing
- **AND** the battle SHALL be playable with the built-in pieces
- **AND** each request for a missing file SHALL end once its status is known, so the page becomes idle

#### Scenario: A thumbnail fails while the files are present

- **GIVEN** an install that has the model files
- **WHEN** one thumbnail fails to load because the connection dropped
- **THEN** that card SHALL draw a placeholder
- **AND** the Workshop SHALL NOT say that model files are missing

#### Scenario: Tests that need the files

- **WHEN** unit tests run without the model files
- **THEN** each test that reads model bytes SHALL be reported as skipped, not passed
- **AND** with `MEKSTATION_REQUIRE_MODELS=1` a missing file SHALL fail the run
