# acquisition-supply-chain Specification

## Purpose

Defines acquisition rules: availability target numbers, the modifier stack and 2d6 roll, planetary modifiers, delivery time, the shopping list and its daily processor, auto-logistics, request identity, and the retry waiting period.

## Requirements
### Requirement: Availability Ratings

The system SHALL define 7 availability ratings with target numbers — regular parts A 3, B 4, C 6, D 8, E 10, F 11, X 13; consumables A 2, B 3, C 4, D 6, E 8, F 10, X 13.

#### Scenario: Regular parts have correct target numbers

- **THEN** regular TNs match the table

#### Scenario: Consumable parts are easier to acquire

- **THEN** consumable TNs match the table

### Requirement: Acquisition Roll Calculation

The system SHALL compute TN = availability TN − negotiator skill (when `acquisitionSkillModifier`) + planetary modifiers (when `usePlanetaryModifiers`) + Clan-parts penalty (when `clanPartsPenalty`) + contract availability, and succeed when 2d6 meets it.

#### Scenario: Base target number from availability

- **THEN** regular D with no modifiers is 8

#### Scenario: Negotiator skill modifier applies

- **THEN** D with negotiator skill 5 is 8 − 5 = 3

#### Scenario: Planetary modifiers stack

- **THEN** D on a tech A / industry B / output C world is 8 + (−3 −2 −1) = 2

#### Scenario: Clan parts penalty in era

- **THEN** a Clan D part in 3055 gets +3, TN 11

#### Scenario: 2d6 roll vs target number

- **THEN** TN 8, roll 9 succeeds with margin +1

### Requirement: Planetary Modifiers

The system SHALL apply planetary modifiers by rating A-F — tech A −3, B −2, C −1, D 0, E +1, F +2; industry A −2, B −1, C 0, D +1, E +2, F impossible; output A −1, B 0, C +1, D +2, E +3, F impossible. Industry F or output F SHALL fail every acquisition regardless of roll.

#### Scenario: Tech sophistication modifiers

- **THEN** tech modifiers match the table

#### Scenario: Industrial capacity modifiers

- **THEN** industry modifiers match, F impossible

#### Scenario: Output rating modifiers

- **THEN** output modifiers match, F impossible

#### Scenario: Impossible conditions block acquisition

- **THEN** industry F or output F fails automatically

### Requirement: Delivery Time Calculation

Delivery SHALL take `max(1, floor((7 + 1d6 + availability_index) / 4))` transit units. A–F use indices 0–5 and X uses 6. The default unit is months.

MekHQ `e7adc2c6f`, `Campaign.java:5641–5656,5682–5684`, uses integer division and cites Campaign Operations p. 51.

#### Scenario: Delivery time for common part

- **GIVEN** availability A (index 0) and 1d6 roll of 3
- **WHEN** calculating delivery time in months
- **THEN** 10 divided by 4 rounds down to 2 months

#### Scenario: Delivery time for rare part

- **THEN** F (index 5), roll 4: (7 + 4 + 5) / 4 = 4 months

#### Scenario: Minimum delivery time is 1 unit

- **THEN** A, roll 1: (7 + 1 + 0) / 4 = 2, never below 1

#### Scenario: Transit units are configurable

- **THEN** `acquisitionTransitUnit` 'week' gives weeks

### Requirement: Shopping List Queue

The shopping list SHALL support add (status 'pending', attempts 0, unique id), remove, retry (attempts + 1, back to 'pending'), and a cooldown blocking retry after a recent attempt.

#### Scenario: Add acquisition request to queue

- **THEN** adding "Autocannon/10" (D) creates a pending request with attempts 0 and a unique id

#### Scenario: Remove completed request

- **THEN** a delivered request can be removed

#### Scenario: Retry failed acquisition

- **THEN** retrying at attempts 2 gives attempts 3, 'pending'

#### Scenario: Cooldown prevents immediate retry

- **THEN** a failure attempted today cannot retry until the cooldown ends

### Requirement: Acquisition Day Processor

The daily processor SHALL roll every eligible pending request: success sets 'in_transit' with `orderedDate` and computed `deliveryDate`; failure stays 'pending' with attempts + 1 and updated `lastAttemptDate`. On `deliveryDate` the request becomes 'delivered', its item enters the parts inventory, and an event is emitted.

#### Scenario: Process pending acquisitions

- **THEN** 3 pending requests are each rolled and updated

#### Scenario: Successful acquisition enters transit

- **THEN** success moves to 'in_transit' with dates set

#### Scenario: Failed acquisition remains pending

- **THEN** failure stays pending, attempts + 1, `lastAttemptDate` updated

#### Scenario: Deliver arrived items

- **THEN** arrival sets 'delivered', adds the part, and emits an event

### Requirement: Auto-Logistics Scanner

When `useAutoLogistics` is true, the scanner SHALL queue one request per needed part for damaged components, maintain `autoLogisticsStockTarget` percent stock, and never duplicate a queued part; when false it SHALL queue nothing.

#### Scenario: Scan units for needed parts

- **THEN** 3 damaged components queue 3 requests

#### Scenario: Respect stock target percentage

- **THEN** target 100 keeps every part at 100% stock

#### Scenario: Skip already queued parts

- **THEN** an already-listed part is not queued again

#### Scenario: Auto-logistics disabled

- **THEN** nothing is queued

### Requirement: Acquisition Request Identity and Legacy Compatibility

The system SHALL allocate a unique ID when creating each acquisition request,
independent of queue length, and SHALL reject insertion of an already-used ID.
The same deterministic, idempotent normalizer SHALL repair legacy duplicate IDs
and failed requests through local and server campaign hydration. It SHALL preserve
request order, quantities, attempts and delivered inventory without replaying
historical deliveries or reconstructing lost stock.

#### Scenario: Remove then add the same part

- **GIVEN** two requests for the same part and the first is removed
- **WHEN** another request is added
- **THEN** its ID differs from both prior requests and removing the survivor removes only that survivor

#### Scenario: Normalize old saves through both loaders

- **GIVEN** a saved list containing colliding IDs and terminal failed requests
- **WHEN** the server and local loaders hydrate it
- **THEN** both produce identical unique IDs and failed requests become pending
- **AND** loading the repaired save again produces identical request data
- **AND** an already-delivered row retains the original ID ahead of an undelivered duplicate

#### Scenario: Missing legacy attempt date

- **GIVEN** a previously attempted request without a valid lastAttemptDate
- **WHEN** the save is hydrated
- **THEN** lastAttemptDate is set to the saved campaign date without incrementing attempts
- **AND** repeated hydration does not move that date

### Requirement: Acquisition Retry Waiting Period

The system SHALL keep unsuccessful acquisitions pending indefinitely and retry
after seven campaign calendar days, matching the default WAITING_PERIOD at MekHQ
e7adc2c6f3b17ec8ad243d30843e22207fe935e4. Each actual roll SHALL increment attempts
once and set lastAttemptDate. A cooldown skip SHALL consume no RNG, increment no
attempts and emit no acquisition-roll event. No persisted option SHALL be added.

#### Scenario: Failure remains pending through cooldown

- **GIVEN** an acquisition roll fails on day D
- **WHEN** daily processing runs again on D through D+6
- **THEN** it stays pending with unchanged attempts and no new roll
- **WHEN** processing reaches D+7
- **THEN** another attempt is made

#### Scenario: Unlimited retries and eventual delivery

- **GIVEN** a request has failed repeatedly with the waiting period observed
- **WHEN** another eligible roll succeeds
- **THEN** it enters transit and eventually delivers its quantity exactly once

#### Scenario: Reload and campaign day routes preserve cooldown

- **GIVEN** a failed request is pending during its waiting period
- **WHEN** campaign saves reload or fast-forward or co-op day progression runs
- **THEN** the existing attempt date controls eligibility through the same daily processor
