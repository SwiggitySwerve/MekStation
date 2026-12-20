## ADDED Requirements

### Requirement: Redeploy the same custom machine

An enrolled Solo campaign SHALL keep the assigned construction revision separate from current combat condition and use both for subsequent deployments.

#### Scenario: Edit the library after settlement

- **WHEN** the player edits the original library design after the first mission and reopens the company
- **THEN** the next deployment uses the original assigned construction and the saved remaining armor, structure, heat, bin contents and pilot wounds, including only confirmed changes
- **AND** applying the next result preserves the first receipt and replay

### Requirement: Optional recovery between Solo missions

The source SHALL offer recovery only between operations. Before confirmation it SHALL show the elapsed campaign days, completion date, cost, resulting balance, affected stock, applicable XP and projected readiness or a reason the order is blocked.

#### Scenario: Work on one machine

- **WHEN** the owner orders a repair, a reload or full service
- **THEN** the workshop verifies the assigned construction and outstanding work, uses available parts first, buys only the required shortfall and completes only selected tickets
- **AND** replacing one component clears only its damaged slot and a full shift of work takes one day

#### Scenario: Spend campaign time

- **WHEN** the source accepts an order
- **THEN** the campaign date advances by the quoted calendar days, hot roster units cool, eligible wounded pilots recover over those days and the available contract offers refresh
- **AND** any missing campaign start date is filled from the pre-order date, the journal reflects the new campaign day and recent outcomes follow the existing retention rule
- **AND** the previous date's offers are refused and earlier settled matches keep their receipts

#### Scenario: Treat and train a pilot

- **WHEN** the owner chooses paid clinic care, ordinary rest or simulator practice
- **THEN** care can shorten an ordinary wound clock, rest can complete it and practice can earn campaign XP for a fit pilot
- **AND** a separate confirmed skill purchase spends campaign XP and improves the vault rating used at the next deployment without rewriting past missions

#### Scenario: Protect an active deployment

- **WHEN** a review, mission or unapplied result is pending, or the quote is stale, unaffordable, blocked or from another company
- **THEN** a new order is refused without a charge, time advance, pilot change or inventory change

### Requirement: Record each accepted Solo recovery order once

The source SHALL authenticate the workspace, derive the confirmed order from its current state and commit all changes with an expense dated at completion and any journal checkpoint in one transaction. It SHALL reject client-supplied prices, elapsed time and outcomes.

#### Scenario: Lost reply or interrupted write

- **WHEN** a write fails after the pilot update
- **THEN** the pilot and campaign remain as they were before the order
- **WHEN** the same authorized confirmation is repeated after a successful commit, including after reopening or another deployment
- **THEN** it returns the current desk without applying the order again, including for zero-cost rest
