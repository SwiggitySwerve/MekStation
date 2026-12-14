# campaign-finances Specification

## Purpose

Defines campaign finance rules: the cents-based Money value object, transactions and balance, daily salary and maintenance costs with rank pay, contract payments, transaction types, acquisition delivery into inventory, and travel/time cost projection.

## Requirements
### Requirement: Money Value Object

The system SHALL represent money as an immutable `Money` storing integer cents, so arithmetic has no floating-point error.

#### Scenario: Create money from C-bills

- **THEN** `new Money(1234.56)` stores 123456 cents

#### Scenario: Money arithmetic is immutable

- **THEN** `m1.add(m2)` (1000 + 500) returns 1500 and leaves `m1` at 1000

#### Scenario: No floating-point errors

- **THEN** 0.1 + 0.2 is exactly 0.3

### Requirement: Money Arithmetic Operations

The system SHALL provide add, subtract, multiply (scalar), and divide (scalar), each returning a new `Money`.

#### Scenario: Add money amounts

- **THEN** 1000 + 500 = 1500

#### Scenario: Subtract money amounts

- **THEN** 1000 − 300 = 700

#### Scenario: Multiply by scalar

- **THEN** 100 × 1.5 = 150

#### Scenario: Divide by scalar

- **THEN** 1000 ÷ 4 = 250

### Requirement: Money Formatting

`format` SHALL render thousand separators, two decimals, a leading minus for negatives, and the suffix " C-bills".

#### Scenario: Format with thousand separators

- **THEN** 1234567.89 → "1,234,567.89 C-bills"

#### Scenario: Format with two decimal places

- **THEN** 100 → "100.00 C-bills"

#### Scenario: Format negative amounts

- **THEN** −500.50 → "-500.50 C-bills"

### Requirement: Money Comparison

The system SHALL provide `equals` and `compareTo` (1 greater, −1 less).

#### Scenario: Compare equal amounts

- **THEN** 1000 equals 1000

#### Scenario: Compare greater than

- **THEN** 1500 vs 1000 → 1

#### Scenario: Compare less than

- **THEN** 500 vs 1000 → −1

### Requirement: Money Predicates

The system SHALL provide `isZero`, `isPositive`, and `isNegative`.

#### Scenario: Check if zero

- **THEN** 0 is zero

#### Scenario: Check if positive

- **THEN** 100 is positive

#### Scenario: Check if negative

- **THEN** −50 is negative

### Requirement: Transaction Recording

`recordTransaction` SHALL append transactions with type, signed amount (expenses negative), ISO 8601 date, and description.

#### Scenario: Record income transaction

- **THEN** CONTRACT_PAYMENT +100000 "Monthly payment" is appended

#### Scenario: Record expense transaction

- **THEN** SALARY −5000 "Daily salaries" is appended with a negative amount

#### Scenario: Transaction has timestamp

- **THEN** every transaction has an ISO 8601 date

### Requirement: Balance Calculation

`getBalance` SHALL return the sum of all transaction amounts (0 when none).

#### Scenario: Calculate balance from transactions

- **THEN** +100000 −5000 −800 +50000 = 144200

#### Scenario: Empty transactions have zero balance

- **THEN** no transactions → 0

#### Scenario: Balance reflects all transaction types

- **THEN** every type contributes to the sum

### Requirement: Daily Cost Calculation

`calculateDailyCosts` SHALL compute salaries (base per person × `salaryMultiplier`) plus maintenance (base per unit × `maintenanceCostMultiplier`). Each person's salary SHALL include the rank pay multiplier (MekHQ's dominant salary driver) as well as the experience-level multiplier and any secondary-role base, so equal experience at different ranks costs different amounts.

#### Scenario: Calculate salary costs

- **THEN** 10 personnel at 500/day cost 5000

#### Scenario: Calculate maintenance costs

- **THEN** 8 units at 100/day cost 800

#### Scenario: Apply cost multipliers

- **THEN** (10 × 500 × 1.5) + (8 × 100 × 0.8) = 8140

#### Scenario: Rank multiplier raises senior personnel salary

- **THEN** a senior rank with pay multiplier > 1.0 costs experience salary × that multiplier, more than the base-rank peer

### Requirement: Contract Payment Processing

`processContractPayment` SHALL credit each payment as its own transaction whose description names the contract and payment type.

#### Scenario: Credit contract payment

- **THEN** a 50000 monthly payment adds 50000 and records it

#### Scenario: Payment includes description

- **THEN** the description includes contract name and payment type

#### Scenario: Multiple payments are tracked

- **THEN** each payment is a separate transaction

### Requirement: Transaction Types

The system SHALL support 10 transaction types, including CONTRACT_PAYMENT, SALARY, MAINTENANCE, and SALVAGE.

#### Scenario: Contract payment transaction

- **THEN** contract payments are CONTRACT_PAYMENT

#### Scenario: Salary transaction

- **THEN** salaries are SALARY

#### Scenario: Maintenance transaction

- **THEN** maintenance is MAINTENANCE

#### Scenario: Salvage transaction

- **THEN** salvage is SALVAGE

### Requirement: Financial Service

The system SHALL provide `FinanceService` with `recordTransaction`, `getBalance`, and `calculateDailyCosts`.

#### Scenario: Service records transactions

- **THEN** `recordTransaction` appends to finances

#### Scenario: Service calculates balance

- **THEN** `getBalance` returns the correct balance

#### Scenario: Service calculates daily costs

- **THEN** `calculateDailyCosts` returns total daily costs

### Requirement: Immutable Finances

`IFinances` (transactions, balance) SHALL be readonly; adding a transaction creates a new finances object, and `Money` operations never mutate.

#### Scenario: Finances fields are readonly

- **THEN** transactions and balance are readonly

#### Scenario: Updates require new objects

- **THEN** adding a transaction produces a new finances object

#### Scenario: Money objects are immutable

- **THEN** operations return new `Money` values

### Requirement: Test Coverage

The system SHALL test Money arithmetic, comparison and formatting, every transaction type, balance combinations, and edge cases (zero, negative, large amounts, rounding).

#### Scenario: Money class fully tested

- **THEN** all Money operations are covered

#### Scenario: Transaction recording tested

- **THEN** every transaction type is covered

#### Scenario: Balance calculation tested

- **THEN** varied transaction combinations are covered

#### Scenario: Edge cases tested

- **THEN** zero, negative, large, and rounding cases are covered

### Requirement: Parts Acquisition Delivery Destination

On its delivery date an acquisition SHALL become `delivered` and add its part(s) to the parts inventory, where repair tickets can consume them.

#### Scenario: A delivered part enters the inventory

- **THEN** delivery sets `delivered` and increments the inventory

#### Scenario: A delivered part is consumable by repair

- **THEN** a ticket needing that part can consume it and complete

### Requirement: GM Funds Transaction Correction Proof

The Wave 8 campaign ledger QC proof SHALL continue to cover GM funds corrections, including merchant reversals.

#### Scenario: Funds correction proof covers net balance and transaction history

- **THEN** the validator checks test anchors proving the resulting balance and history are projected before approval and applied only after it

### Requirement: Travel and time cost projection

Campaign finances SHALL project travel fees, daily upkeep, payroll, loans, maintenance, repair, and other time-passage costs before travel or time-cascade commands commit.

#### Scenario: Travel preview shows funds delta

- **THEN** a multi-day travel preview itemises costs and the projected balance on arrival

#### Scenario: Committed ledger matches preview

- **THEN** committed ledger and activity entries match the previewed categories or record an explicit drift warning
