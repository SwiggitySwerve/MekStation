## ADDED Requirements

### Requirement: MekStation Brand Mark

The application header, phone menu and editor SHALL use one shared brand mark. It combines the unboxed 40 CSS pixel emblem with an original vector wordmark. Both graphics SHALL be decorative. The home link SHALL have the single accessible name "MekStation", and the editor menu button SHALL have the single accessible name "MekStation menu".

#### Scenario: Open the application header

- **WHEN** a player opens a page with the regular application header
- **THEN** the emblem appears at about 40 CSS pixels with no tile behind it
- **AND** the vector wordmark appears beside it where the header has room
- **AND** the home link is announced once as "MekStation"

#### Scenario: Use a narrow screen

- **WHEN** a player opens the header or phone menu on a phone
- **THEN** the emblem and the home link fit without the page scrolling sideways
- **AND** the menu and other header controls stay reachable with touch targets of at least 44 CSS pixels

#### Scenario: Use the editor menu

- **WHEN** the editor's command row has limited space
- **THEN** the editor SHALL keep the menu icon visible while dropping the wordmark at tablet widths and the emblem at phone widths
- **AND** the menu button remains reachable by pointer and keyboard and is announced once as "MekStation menu"
