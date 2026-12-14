# financial-management Specification

## Purpose

Defines financial rules: role-based salaries, loan amortization, taxes, price multipliers, overhead, food and housing, transaction types and the financial summary.

## Requirements

### Requirement: Role-Based Salary Calculation

The system SHALL compute monthly salary as role base salary × experience multiplier × campaign `salaryMultiplier`. With `payForSecondaryRole`, the secondary role adds half its base. The campaign total SHALL sum all salaries with a breakdown by role category.

#### Scenario: Calculate pilot salary at regular experience

- **THEN** pilot base 1500 × 1.0 (regular) = 1500 C-bills

#### Scenario: Calculate pilot salary at elite experience

- **THEN** 1500 × 1.5 (elite) = 2250 C-bills

#### Scenario: Apply salary multiplier option

- **THEN** 1500 × 1.0 × `salaryMultiplier` 2.0 = 3000 C-bills

#### Scenario: Calculate secondary role salary

- **THEN** pilot 1500 + tech 1000 × 0.5 = 2000 C-bills

#### Scenario: Calculate total monthly salary for campaign

- **THEN** the sum of all salaries is returned with a per-role-category breakdown

### Requirement: Loan Amortization

The system SHALL compute monthly loan payments with the standard fixed-rate amortization formula. Each payment SHALL split into interest and principal, reduce remaining principal and decrement payments remaining. A missed payment SHALL incur a default penalty under the loan terms.

#### Scenario: Calculate monthly payment for 100,000 C-bill loan

- **THEN** 100,000 at 5% annual over 12 months ≈ 8,560.75 per month

#### Scenario: Make loan payment

- **THEN** the payment splits into interest and principal, principal falls and payments remaining decrements

#### Scenario: Detect loan paid off

- **THEN** after the last payment the loan is paid off with principal 0

#### Scenario: Calculate loan default penalty

- **THEN** a missed payment is assessed a penalty fee per the loan terms

### Requirement: Tax Calculation

The system SHALL tax positive profit at a flat rate. Losses SHALL pay 0, and no tax applies when `useTaxes` is false.

#### Scenario: Calculate tax on positive profits

- **THEN** 10,000 profit at 10% = 1,000

#### Scenario: No tax on negative profits

- **THEN** a −5,000 loss pays 0

#### Scenario: No tax when disabled

- **THEN** `useTaxes` false pays 0

### Requirement: Price Multipliers

The system SHALL multiply unit price by a tech-base multiplier (Clan 2.0, Mixed 1.5) and a condition multiplier (used 0.5, damaged 0.33). The multipliers combine by product.

#### Scenario: Clan equipment price multiplier

- **THEN** 1,000,000 × 2.0 = 2,000,000

#### Scenario: Mixed tech price multiplier

- **THEN** 1,000,000 × 1.5 = 1,500,000

#### Scenario: Used equipment condition multiplier

- **THEN** 1,000,000 × 0.5 = 500,000

#### Scenario: Damaged equipment condition multiplier

- **THEN** 1,000,000 × 0.33 = 330,000

#### Scenario: Combined tech and condition multipliers

- **THEN** used Clan: 1,000,000 × 2.0 × 0.5 = 1,000,000

### Requirement: Monthly Overhead Costs

The system SHALL compute monthly overhead as total monthly salary × overhead percent.

#### Scenario: Calculate 5% overhead

- **THEN** 50,000 × 5% = 2,500

#### Scenario: Overhead scales with salary

- **THEN** 100,000 × 5% = 5,000

### Requirement: Food and Housing Costs

The system SHALL charge monthly food and housing per person by tier: officer 1,260 (780 housing + 480 food), enlisted 552 (312 + 240), prisoner 348 (228 + 120).

#### Scenario: Officer food and housing

- **THEN** a commander costs 1,260

#### Scenario: Enlisted food and housing

- **THEN** an enlisted pilot costs 552

#### Scenario: Prisoner food and housing

- **THEN** a prisoner of war costs 348

#### Scenario: Total food and housing for campaign

- **THEN** 5 officers, 20 enlisted and 2 prisoners cost 5×1260 + 20×552 + 2×348 = 17,736

### Requirement: Extended Transaction Types

The system SHALL support 10 additional transaction types, including Salary, LoanPayment (split into interest and principal), LoanDisbursement (principal credited), Tax and Overhead (debited).

#### Scenario: Record salary transaction

- **THEN** processed salaries record a Salary transaction with total and date

#### Scenario: Record loan payment transaction

- **THEN** a LoanPayment transaction records the interest and principal split

#### Scenario: Record loan disbursement transaction

- **THEN** a new loan records a LoanDisbursement crediting the principal

#### Scenario: Record tax transaction

- **THEN** paid taxes record a Tax debit

#### Scenario: Record overhead transaction

- **THEN** processed overhead records an Overhead debit

### Requirement: Financial Summary

The system SHALL produce a summary with income, per-category and total expenses, net profit (income − expenses) and current balance.

#### Scenario: Calculate net profit

- **THEN** 100,000 income − 60,000 expenses = 40,000

#### Scenario: Summary includes all expense categories

- **THEN** salary, maintenance, loan and tax totals appear with an overall total

#### Scenario: Summary includes current balance

- **THEN** the balance field shows the current balance
