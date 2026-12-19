## ADDED Requirements

### Requirement: Prepared Weapon Mount Roster Signature

Tabletop and Orbit SHALL load a prepared weapon mount for a stock design only when the viewer's disclosed weapon rows for that unit match the mount's approved signature for that exact stock design. Signature version 2 SHALL compare every disclosed row by unique mount ID, name, mapped location and facing, keeping multiplicity and ignoring row order. A row's explicit facing SHALL be used as given. A row without a facing SHALL take it from the stock record's mounts for the same mapped location and weapon: Rear when every matching stock mount is rear-mounted and Front when none is. When the matching stock mounts mix facings, carry no facing or do not exist, the signature SHALL be unresolvable and the board SHALL NOT request or reuse any prepared mount for that unit. The signature SHALL NOT take a fact from geometry, row order, critical slot order or another design's record. The importer, the offline verifier and both board views SHALL use the same signature function.

#### Scenario: Match a forward roster

- **GIVEN** a viewer authorized to see a stock unit whose disclosed rows equal the reviewed roster of its approved prepared mount, every row without a facing and every matching stock mount forward-facing
- **WHEN** the board resolves that unit's miniature with the mount selected
- **THEN** it SHALL load the prepared mount
- **AND** the version 2 signature of every installed prepared mount, the nine pilot appearances included, SHALL equal the roster hash recorded in the installed mount manifest

#### Scenario: Resolve a rear weapon from the stock record

- **GIVEN** an Atlas AS7-D whose disclosed rows carry no facing and whose stock record marks the two center torso medium lasers as rear-mounted
- **WHEN** the signature is computed
- **THEN** those two rows SHALL resolve to Rear
- **AND** a mount approved with those lasers facing forward SHALL be rejected
- **AND** a mount approved with them in rear seats SHALL be accepted

#### Scenario: Keep an explicit facing

- **GIVEN** a disclosed row with an explicit Rear facing for a weapon that the approval records as Front
- **WHEN** the board checks the mount
- **THEN** the mount SHALL be rejected even though the stock record lists the weapon as forward-facing

#### Scenario: Refuse an unresolvable facing

- **GIVEN** a disclosed row without a facing whose matching stock mounts are partly rear-mounted, carry no rear marker, or do not exist
- **WHEN** the board resolves the unit's miniature
- **THEN** it SHALL NOT fetch any prepared mount file or reuse a cached copy for that unit
- **AND** it SHALL draw the fallback that the Prepared Weapon Mount Fallback requirement defines

#### Scenario: Partial or changed roster

- **GIVEN** a viewer previously loaded a prepared mount for a design
- **WHEN** a later request for the same design omits, adds, renames, relocates or duplicates one weapon row
- **THEN** the board SHALL reject the mount and SHALL NOT display the cached copy

#### Scenario: Ignore row order

- **WHEN** the same disclosed rows arrive in a different order
- **THEN** the signature SHALL be identical and the board SHALL make the same decision

### Requirement: Prepared Weapon Mount Depicted Fittings

Each approval SHALL list every non-weapon item that its assembly physically depicts, by family, normalized name and location, keeping multiplicity. The board SHALL load a prepared weapon mount only when every depicted item is among the recorded fittings already attached to this viewer's request. A fitting shown to the viewer that the mount does not depict SHALL NOT block the mount. CASE, heat sinks, ammunition, jump jets and internal systems SHALL NOT be depicted items. A depicted item SHALL NOT be added to combat data, change a weapon row, or reveal a fitting the viewer was not shown.

#### Scenario: Show TAG the viewer was shown

- **GIVEN** a WSP-3S whose request fittings include the TAG in its Head and an approved mount that depicts that TAG
- **WHEN** the disclosed weapon rows also match the signature
- **THEN** the board SHALL load the mount
- **AND** the canonical combat adapter SHALL still produce exactly the two ER medium laser rows for WSP-3S

#### Scenario: Refuse undisclosed gear

- **GIVEN** a mount that depicts TAG
- **WHEN** the request carries no fittings, because fittings failed to bind, the unit is a solo opponent or fog withholds them, or its fittings omit that TAG
- **THEN** the board SHALL reject the mount

#### Scenario: Allow gear the mount does not show

- **GIVEN** a request whose fittings include jump jets and a sensor that the approved mount does not depict
- **WHEN** the weapon rows match the signature
- **THEN** the board SHALL load the mount

### Requirement: Prepared Weapon Mount Fallback

When the board rejects a prepared weapon mount for its signature, its depicted fittings, its catalog entry, its unit family or a stale prepared body, or when an accepted mount's file cannot be fetched, verified or decoded, it SHALL draw exactly what Automatic draws for the same request with the device switch off. A mount file that could not be fetched SHALL be retried when the device is back online. Where the existing print gate itself fails, because weapon rows are missing or a location cannot be mapped, the board SHALL keep the procedural body built from the disclosed rows and fittings, as Automatic does. A rejection SHALL be logged once per request through the shared logger and SHALL NOT change the session, a command, a token or replay data.

#### Scenario: Rejected roster draws the Automatic appearance

- **GIVEN** a viewer explicitly chose the PNT-9R prepared mount and the disclosed rows differ from its signature by one weapon
- **WHEN** Tabletop and Orbit draw the unit
- **THEN** both SHALL report the same asset ID that Automatic with the switch off reports for that request
- **AND** neither SHALL draw the procedural Fitted body

#### Scenario: Mount file unavailable

- **GIVEN** a mount whose signature and depicted fittings match the request
- **WHEN** its file cannot be fetched or fails its digest
- **THEN** the board SHALL draw the Automatic appearance for that request and SHALL NOT draw the procedural Fitted body
- **AND** it SHALL offer the same retry that an unavailable gallery print offers

#### Scenario: Print gate fails

- **GIVEN** a request whose weapon rows are absent
- **WHEN** a prepared mount is selected for that design
- **THEN** the board SHALL request neither a print nor a mount and SHALL draw the procedural body

#### Scenario: Rejection leaves the game untouched

- **WHEN** a mount is rejected during a running battle
- **THEN** the serialized session before and after the rejection SHALL be byte-identical

### Requirement: Prepared Weapon Mount Disclosure

A prepared weapon mount SHALL require the same viewer authorization as the gallery print for that unit plus a signature match against that design's own stock record. The only facts it adds SHALL be the stock record's facing for rows already disclosed and fittings already in the request. The device switch, a stored choice and a cached file SHALL NOT authorize a request. Losing visibility or permission SHALL withdraw a pending or displayed mount before any later result displays.

#### Scenario: Opponent with fog of war on

- **GIVEN** fog of war is on and an opponent unit is visible
- **WHEN** the board builds miniature requests with the device switch on
- **THEN** it SHALL make no body request for the opponent and SHALL fetch no mount file for it

#### Scenario: Opponent with fog of war off

- **GIVEN** a Quick Game with fog of war off, where the opponent's weapon rows are disclosed on the full-information board
- **WHEN** the device switch is on and the opponent's rows match an approved mount
- **THEN** the board SHALL draw that mount, since Automatic could already draw the gallery print for the same rows
- **AND** a mismatched opponent roster SHALL draw the Automatic appearance

#### Scenario: Solo opponent

- **GIVEN** a solo battle where an opponent unit has no disclosed weapon rows
- **WHEN** the board resolves that unit with the switch on and a stored choice naming a mount for its design
- **THEN** it SHALL request neither a print nor a mount for that unit

#### Scenario: Hidden and last-known contacts

- **GIVEN** a unit is hidden or only its last-known position is shown
- **WHEN** the board builds miniature requests
- **THEN** it SHALL request no body or mount for that unit
- **AND** a result that arrives after the unit became hidden SHALL be discarded without display

#### Scenario: Custom design with a stored mount choice

- **GIVEN** an own custom unit whose recorded snapshot shares a stock design ID that has a stored mount choice
- **WHEN** the board resolves the unit
- **THEN** it SHALL use the recorded snapshot and SHALL NOT request any prepared mount

#### Scenario: Spectator or networked viewer

- **WHEN** a spectator or a networked hosted board displays the battle
- **THEN** it SHALL make no miniature body request and SHALL fetch no mount file

#### Scenario: Revoked while loading

- **GIVEN** a mount file is still downloading for a visible unit
- **WHEN** the unit loses visibility or permission
- **THEN** the board SHALL abort the request, SHALL NOT display the late result, and SHALL draw only what the current authorization allows

### Requirement: Prepared Weapon Mount Unit Families

Only biped Mech bodies SHALL take prepared weapon mounts in this version. Vehicles, aerospace units, battle armor, quadrupeds, tripods, QuadVees and LAMs SHALL NOT load one. Each prepared body SHALL record its configuration, and the board SHALL use a mount only for a request whose configuration is biped.

#### Scenario: Quadruped or LAM request

- **GIVEN** a catalog entry exists for a design
- **WHEN** the request for a unit of that design carries a quadruped or LAM configuration
- **THEN** the board SHALL NOT request the mount and SHALL draw the Automatic appearance or procedural body as it does today

#### Scenario: Other unit families

- **WHEN** a vehicle, aerospace, battle armor or other non-Mech token is on the board with the device switch on
- **THEN** the board SHALL build no miniature request for it and SHALL fetch no mount file
