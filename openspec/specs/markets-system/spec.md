# markets-system Specification

## Purpose

Defines Markets System requirements for Unit Market System, Personnel Market System, Market Purchase Functions, and Faction Standing Integration, preserving the source-of-truth scope introduced by archived change add-markets-system.
## Requirements
### Requirement: Unit Market System

The system SHALL provide a unit market with 7 rarity levels, 6 market types, and monthly refresh.

#### Scenario: Generate unit offers monthly

- **GIVEN** a campaign on the 1st of the month with unitMarketMethod='atb_monthly'
- **WHEN** the unit market processor runs
- **THEN** unit offers are generated for all market type/rarity combinations

#### Scenario: Calculate item count by rarity

- **GIVEN** a COMMON rarity (value=3)
- **WHEN** calculateItemCount is called with d6 roll of 4
- **THEN** item count is 4 (roll 4 + rarity 3 - 3 = 4)

#### Scenario: Price varies by 2d6 roll

- **GIVEN** a 2d6 roll of 7
- **WHEN** calculatePricePercent is called
- **THEN** price percent is 100 (no modifier)

### Requirement: Personnel Market System

The system SHALL provide a personnel market with daily generation and experience-based expiration.

#### Scenario: Generate personnel daily

- **GIVEN** a campaign with personnelMarketStyle='mekhq'
- **WHEN** the personnel market processor runs daily
- **THEN** new personnel offers are generated based on market style

#### Scenario: Elite personnel expire faster

- **GIVEN** an Elite personnel offer
- **WHEN** getExpirationDays is called
- **THEN** expiration is 3 days

#### Scenario: Remove expired offers

- **GIVEN** personnel offers with expiration dates in the past
- **WHEN** removeExpiredOffers is called
- **THEN** expired offers are removed from the market

### Requirement: Market Purchase Functions

The system SHALL provide purchase and hire functions with transaction
integration. A unit purchase SHALL validate available funds before any mutation,
debit the offer's cost from campaign finances, and add the purchased unit to the
force as a single atomic operation; on insufficient funds it SHALL return a
failure with a reason and SHALL NOT mutate finances or the force. A purchase
SHALL NOT report success while leaving the balance and force unchanged.

#### Scenario: Purchase unit deducts cost

- **GIVEN** a campaign with balance 1,000,000 and a unit offer costing 500,000
- **WHEN** purchaseUnit is called
- **THEN** campaign balance is 500,000 and unit is added to force

#### Scenario: Hire person deducts cost

- **GIVEN** a campaign with balance 100,000 and a personnel offer costing 10,000
- **WHEN** hirePerson is called
- **THEN** campaign balance is 90,000 and person is added to roster

#### Scenario: Insufficient funds rejects the purchase without mutation

- **GIVEN** a campaign with balance 100,000 and a unit offer costing 500,000
- **WHEN** purchaseUnit is called
- **THEN** the call SHALL return a failure with a reason
- **AND** the campaign balance SHALL remain 100,000 and no unit SHALL be added.

#### Scenario: A successful purchase never no-ops

- **GIVEN** a unit offer that exists in the provided offers list and sufficient funds
- **WHEN** purchaseUnit returns success
- **THEN** the campaign balance SHALL be reduced by the offer cost
- **AND** the force SHALL contain the purchased unit.

### Requirement: Faction Standing Integration

The system SHALL integrate faction standing modifiers for all markets via stub functions.

#### Scenario: Unit market rarity modifier stub

- **GIVEN** a campaign with any faction standing
- **WHEN** getUnitMarketRarityModifier is called
- **THEN** modifier is 0 (neutral default until Plan 5 built)

#### Scenario: Contract negotiation modifier stub

- **GIVEN** a campaign with any faction standing
- **WHEN** getContractNegotiationModifier is called
- **THEN** modifier is 0 (neutral default until Plan 5 built)

### Requirement: Market Day Processors

The system SHALL process markets via day processors with appropriate frequencies.

#### Scenario: Unit market refreshes monthly

- **GIVEN** a campaign on the 1st of the month
- **WHEN** the unit market processor runs
- **THEN** all unit offers are regenerated

#### Scenario: Personnel market refreshes daily

- **GIVEN** a campaign on any day
- **WHEN** the personnel market processor runs
- **THEN** expired offers are removed and new offers are added

#### Scenario: Contract market refreshes monthly

- **GIVEN** a campaign on the 1st of the month
- **WHEN** the contract market processor runs
- **THEN** contract offers are regenerated

### Requirement: Market Configuration Options

The system SHALL provide 3 campaign options for market configuration.

#### Scenario: Unit market disabled by default

- **GIVEN** a new campaign with default options
- **WHEN** the campaign is created
- **THEN** unitMarketMethod is 'none' (opt-in)

#### Scenario: Personnel market disabled by default

- **GIVEN** a new campaign with default options
- **WHEN** the campaign is created
- **THEN** personnelMarketStyle is 'disabled' (opt-in)

#### Scenario: Contract market enabled by default

- **GIVEN** a new campaign with default options
- **WHEN** the campaign is created
- **THEN** contractMarketMethod is 'atb_monthly' (existing behavior)

### Requirement: Parts Inventory

The campaign SHALL carry a single parts inventory (warehouse) pool on
`ICampaign`. Both salvage award and acquisition delivery SHALL materialize parts
into this single pool, and the repair-ticket completion processor SHALL read its
required parts from this same pool. The system SHALL NOT maintain separate
per-source parts pools that a reader must reconcile.

#### Scenario: Salvage and acquisition feed the same pool

- **GIVEN** a campaign that accepts a salvage part and later takes delivery of an
  acquired part of the same kind
- **WHEN** the parts inventory is inspected
- **THEN** both parts SHALL be present in the single `partsInventory` pool
- **AND** the repair processor SHALL be able to consume either to satisfy a matching
  ticket.

#### Scenario: A new campaign starts with an empty inventory

- **GIVEN** a newly created campaign
- **WHEN** the campaign is initialized
- **THEN** `partsInventory` SHALL be present and empty.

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
