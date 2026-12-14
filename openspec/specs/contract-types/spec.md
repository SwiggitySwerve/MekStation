# contract-types Specification

## Purpose

Defines the 19 AtB contract types, variable contract length, negotiation, monthly contract events, and contract fulfillment and final payment.

## Requirements
### Requirement: 19 AtB Contract Types

The system SHALL provide 19 AtB contract types with type-specific definitions.

#### Scenario: Contract type has all required properties

- **GIVEN** a contract type definition
- **WHEN** the definition is accessed
- **THEN** it includes constantLengthMonths, opsTempo, defaultCombatRole, and partsAvailabilityMod

#### Scenario: Garrison contracts have lower ops tempo

- **GIVEN** a CADRE_DUTY contract
- **WHEN** opsTempo is checked
- **THEN** opsTempo is 0.8 (lower than standard 1.0)

### Requirement: Variable Contract Length

The system SHALL calculate variable contract lengths using the formula: round(constantLength × 0.75) + random(round(constantLength × 0.5)).

#### Scenario: Variable length for 18-month contract

- **GIVEN** a GARRISON_DUTY contract with constantLength 18 months
- **WHEN** calculateVariableLength is called
- **THEN** length ranges from 14 to 23 months (13.5 + 0-9)

### Requirement: Contract Negotiation

The system SHALL provide 4-clause negotiation with skill and faction standing modifiers.

#### Scenario: Negotiation with skill modifier

- **GIVEN** a negotiator with Negotiation skill 7
- **WHEN** negotiation roll is made
- **THEN** target number is modified by skill level

#### Scenario: Faction standing affects negotiation

- **GIVEN** a campaign with positive faction standing
- **WHEN** negotiation roll is made
- **THEN** negotiation modifier from faction standing is applied

### Requirement: Contract Events

The system SHALL check for 10 monthly contract event types.

#### Scenario: Monthly event check

- **GIVEN** an active contract on the 1st of the month
- **WHEN** contract events are processed
- **THEN** event roll is made for the contract

#### Scenario: Event affects contract

- **GIVEN** a LOGISTICS_FAILURE event
- **WHEN** the event is processed
- **THEN** parts availability is reduced

### Requirement: Contract Fulfillment Event

When `PostBattleProcessor` applies the outcome that brings a contract to a terminal status, it SHALL publish `ContractFulfilled`. In that same apply step it SHALL:

- credit the final payment to the balance;
- append a `TransactionType.Income` transaction with id `tx-contract-close-<contractId>-<iso>`, as `applyContractClosure` produces (not `TransactionType.ContractPayment`);
- stamp the contract id into `processedFulfilledContractIds` (not `pendingFulfilledContractIds`);
- emit a `contract_payment` day event and a `finances` activity-log entry.

All of these changes SHALL land in the single returned campaign object, so the payout is all-or-nothing and posts at most once. The payout SHALL post at mission completion whether the day pipeline or the interactive review / GM apply path applied the outcome.

#### Scenario: Final scenario triggers fulfillment event

- **GIVEN** 5 required scenarios and `scenariosPlayed = 4`
- **WHEN** an outcome raises it to 5
- **THEN** `ContractFulfilled` SHALL be published with the contract id
- **AND** `fulfilled` SHALL be true

#### Scenario: Non-final scenario does not publish event

- **GIVEN** 5 required and `scenariosPlayed` going from 2 to 3
- **THEN** no `ContractFulfilled` SHALL be published and `fulfilled` SHALL remain false

#### Scenario: Fulfillment posts the final payment at the apply commit point

- **WHEN** an outcome flips a contract terminal, via either path
- **THEN** the returned campaign SHALL contain the credited balance, the `Income` transaction, the id in `processedFulfilledContractIds`, the `contract_payment` day event and the `finances` log entry

#### Scenario: Payout posts exactly once across apply and day advance

- **GIVEN** apply already posted the payout and stamped the id
- **WHEN** the next day advances
- **THEN** no second payout transaction SHALL be appended and contract closure SHALL leave the balance unchanged

### Requirement: Contract Processor Listens For Fulfillment

`contractProcessor` SHALL remain an idempotent fallback that closes legacy saves. It SHALL close only contracts whose id is in `pendingFulfilledContractIds` and not in `processedFulfilledContractIds`. For each one it SHALL apply the final payment, faction standing and removal from the active list, then move the id to `processedFulfilledContractIds`. It SHALL skip contracts already posted at apply and SHALL NOT pay them again.

#### Scenario: Legacy fulfilled contract is closed once on the next processor run

- **GIVEN** contract C is pending and not processed, and unpaid
- **WHEN** `contractProcessor` runs
- **THEN** C's final payment SHALL be applied exactly once, faction standing SHALL update per its success modifier, and C SHALL leave the active list with its id moved to processed

#### Scenario: Already-posted contract is not re-paid on drain

- **GIVEN** the contract id is already in `processedFulfilledContractIds`
- **THEN** the contract SHALL be skipped with no additional payment
