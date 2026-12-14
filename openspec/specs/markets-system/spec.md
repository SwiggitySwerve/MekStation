# markets-system Specification

## Purpose

Defines market rules: the unit market (rarity, item count, price rolls), the personnel market (daily generation, expiry), purchase and hire transactions, faction-standing modifiers, refresh cadence and options, the shared parts inventory, and local offer lifecycle, admission, recovery, initialization and identity.

## Requirements
### Requirement: Unit Market System

The system SHALL provide a unit market with 7 rarity levels and 6 market types, regenerated monthly. Item count SHALL be d6 + rarity value − 3; price percent SHALL follow a 2d6 roll, where 7 gives 100%.

#### Scenario: Generate unit offers monthly

- **THEN** on the 1st with `unitMarketMethod` 'atb_monthly', offers are generated for every market type and rarity

#### Scenario: Calculate item count by rarity

- **THEN** COMMON (3) with d6 = 4 gives 4

#### Scenario: Price varies by 2d6 roll

- **THEN** `calculatePricePercent` for a roll of 7 is 100

### Requirement: Personnel Market System

The system SHALL generate personnel offers daily by market style, expire them by experience (Elite after 3 days), and remove expired offers.

#### Scenario: Generate personnel daily

- **THEN** with `personnelMarketStyle` 'mekhq' new offers are generated daily

#### Scenario: Elite personnel expire faster

- **THEN** `getExpirationDays` for Elite is 3

#### Scenario: Remove expired offers

- **THEN** `removeExpiredOffers` drops offers past expiry

### Requirement: Market Purchase Functions

`hirePerson` SHALL debit the offer cost and add the person to the roster. `purchaseUnit` SHALL check funds before any mutation, then debit the cost and add the unit to the force atomically; insufficient funds SHALL return a failure with a reason and change nothing, and success SHALL never leave balance and force unchanged.

#### Scenario: Purchase unit deducts cost

- **THEN** 1,000,000 buying a 500,000 unit leaves 500,000 and adds the unit

#### Scenario: Hire person deducts cost

- **THEN** 100,000 hiring at 10,000 leaves 90,000 and adds the person

#### Scenario: Insufficient funds rejects the purchase without mutation

- **THEN** 100,000 against a 500,000 unit fails with a reason, balance stays 100,000, no unit added

#### Scenario: A successful purchase never no-ops

- **THEN** a successful purchase of a listed offer reduces the balance by the cost and adds the unit

### Requirement: Faction Standing Integration

The system SHALL apply faction-standing modifiers to markets through `getUnitMarketRarityModifier` and `getContractNegotiationModifier`, which currently return a neutral 0.

#### Scenario: Unit market rarity modifier stub

- **THEN** `getUnitMarketRarityModifier` returns 0 for any standing

#### Scenario: Contract negotiation modifier stub

- **THEN** `getContractNegotiationModifier` returns 0 for any standing

### Requirement: Market Day Processors

The system SHALL regenerate the unit and contract markets on the 1st of each month and refresh the personnel market daily (remove expired, add new).

#### Scenario: Unit market refreshes monthly

- **THEN** on the 1st all unit offers regenerate

#### Scenario: Personnel market refreshes daily

- **THEN** each day expired offers go and new ones arrive

#### Scenario: Contract market refreshes monthly

- **THEN** on the 1st contract offers regenerate

### Requirement: Market Configuration Options

The system SHALL default `unitMarketMethod` to 'none' and `personnelMarketStyle` to 'disabled' (both opt-in), and `contractMarketMethod` to 'atb_monthly'.

#### Scenario: Unit market disabled by default

- **THEN** default `unitMarketMethod` is 'none'

#### Scenario: Personnel market disabled by default

- **THEN** default `personnelMarketStyle` is 'disabled'

#### Scenario: Contract market enabled by default

- **THEN** default `contractMarketMethod` is 'atb_monthly'

### Requirement: Parts Inventory

The campaign SHALL keep one `partsInventory` pool on `ICampaign`, initially empty. Salvage awards and acquisition deliveries SHALL add to it and repair-ticket completion SHALL consume from it; there SHALL be no per-source pools.

#### Scenario: Salvage and acquisition feed the same pool

- **THEN** a salvaged part and a delivered part of the same kind both sit in `partsInventory`, and either can satisfy a matching ticket

#### Scenario: A new campaign starts with an empty inventory

- **THEN** a new campaign has an empty `partsInventory`

### Requirement: GM Inventory Lot Correction Proof

Market and base inventory state SHALL remain covered by the Wave 8 campaign ledger QC proof for GM inventory lot corrections that repair merchant or acquisition mistakes.

#### Scenario: Inventory correction proof covers replacement, patch, quantity delta, and removal roots

- **GIVEN** a GM corrects a base inventory lot after a merchant or acquisition mistake
- **WHEN** the campaign ledger QC validator runs
- **THEN** it SHALL validate source and test anchors proving inventory lots can be replaced, patched, quantity-adjusted, or removed through approved projected effects

### Requirement: Local Offer Lifecycle

Local market actions SHALL reject missing, declined, expired or consumed offers.
Acceptance SHALL consume the offer and remove its decline marker. Enrollment
or payment evidence SHALL prevent a second payment or enrollment.

#### Scenario: Declined or consumed contract

- **GIVEN** an offer was declined or its mission already exists
- **WHEN** local acceptance is requested
- **THEN** no mission, payment or market mutation SHALL occur.

#### Scenario: Payment before enrollment

- **GIVEN** a live hire or unit offer and sufficient funds
- **WHEN** the offer is accepted locally
- **THEN** its transaction and consumption SHALL precede enrollment
- **AND** loan metadata SHALL survive
- **AND** enrollment failure SHALL restore the payment, offer and roster.

#### Scenario: Insufficient funds or expired offer

- **GIVEN** insufficient funds or an expired offer
- **WHEN** local hiring or purchase is requested
- **THEN** the balance, transactions, roster and offers SHALL remain unchanged.

### Requirement: Local Market Admission

Local market actions and page seeding SHALL refuse mutations while day advance
is in flight or the campaign has a co-op session. The same owner SHALL supply
the refusal to store actions and pages. Existing co-op proposals SHALL remain
unchanged.

#### Scenario: Co-op market controls

- **GIVEN** a host or guest campaign
- **WHEN** local hire, purchase, accept, decline or page seeding is attempted
- **THEN** state SHALL remain unchanged
- **AND** the UI SHALL explain "Use the co-op proposal controls for market changes."

#### Scenario: Day advance

- **GIVEN** day advance is in flight
- **WHEN** a market page renders or a local market action is requested
- **THEN** seeding and actions SHALL be blocked with a sentence-case reason
- **AND** controls SHALL become available when the flag clears.

### Requirement: Compatible Offer Recovery

Both campaign loaders SHALL use one idempotent local offer normalizer. Existing
missions, enrollment and payment evidence SHALL take precedence over stale
market entries. Recovery SHALL NOT charge retroactively or invent payments.
Day processors SHALL prune expired and consumed carry-over offers and obsolete
decline IDs without resurrecting declined offers.

#### Scenario: Inconsistent old save

- **GIVEN** accepted and declined contract state or paid/enrolled offers in a local save
- **WHEN** either loader restores it, including a second round trip
- **THEN** market projections SHALL agree and remain stable
- **AND** balances, transaction history and existing enrollment SHALL be preserved.

#### Scenario: Refresh and expiry

- **GIVEN** retained expired or consumed offers and obsolete decline IDs
- **WHEN** day processors run, including with market generation disabled
- **THEN** obsolete entries SHALL be pruned without reviving a declined offer.

### Requirement: Initial Personnel Market

The system SHALL initialize an enabled personnel market in the shared campaign
store create action before publishing the campaign or its first save. It SHALL
reuse the personnel-market owner and campaign-seeded daily random stream.
Initialization SHALL preserve existing and explicitly empty pools, leave
disabled markets empty, and never invent offers for a guest mirror.

#### Scenario: Enabled local or co-op host creation

- **GIVEN** a new local or co-op host campaign with the personnel market enabled
- **WHEN** the shared create action returns, before page mount or day advance
- **THEN** its initial recruits are available and retained by both persistence paths
- **AND** authoritative HireOffer derives the recruit and price from that saved pool

#### Scenario: Disabled Standard and guest mirrors

- **GIVEN** a stock Standard campaign or a guest mirror without a host market
- **WHEN** creation completes
- **THEN** no personnel offers are invented
- **AND** the Standard preset remains disabled

#### Scenario: Enable a local market after creation

- **GIVEN** a local campaign created with its personnel market disabled
- **WHEN** the player enables that market before its first hiring-page open
- **THEN** the absent pool is initialized on first open
- **AND** creation has not marked the disabled market as an exhausted empty pool

#### Scenario: Local old-save first-open fallback

- **GIVEN** a local saved campaign whose personnel market is absent
- **WHEN** the hiring page first opens with the clock idle
- **THEN** the same domain initializer provides its enabled market
- **AND** existing and explicitly empty pools remain unchanged on later opens
- **AND** co-op campaigns never use this local fallback

### Requirement: Deterministic Personnel Offer Identity

The system SHALL derive generated personnel offer identities from campaign
identity, resolved seed, UTC calendar date and candidate ordinal. It SHALL NOT
consume additional attribute rolls or depend on ambient time or randomness.
It SHALL preserve stored offer identities and require no save migration.

#### Scenario: Repeated generation

- **GIVEN** the same campaign identity, seed, date and personnel random stream
- **WHEN** generation runs under different wall-clock times and ambient randomness
- **THEN** complete offers, including identities, are identical
- **AND** candidate attributes, costs and expiry retain their existing rolls

#### Scenario: Advancing from creation

- **GIVEN** a newly created enabled market
- **WHEN** the campaign advances its first day
- **THEN** the existing processor retains unexpired initial recruits and adds distinct next-day offers
- **AND** hiring and journal projection continue consuming offers by their stored identity
