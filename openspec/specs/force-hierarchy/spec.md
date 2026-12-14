# force-hierarchy Specification

## Purpose

Defines the force tree: force entity fields, traversal, unit and commander assignment, force types and formation levels, store operations, validation, persistence, full names and timestamps.

## Requirements

### Requirement: Force Entity

The system SHALL represent forces as a tree: each force has `id`, `name`, optional `parentForceId`, `subForceIds`, `unitIds`, `forceType` and `formationLevel`. A new force has empty `subForceIds` and `unitIds`, no parent, and defaults to `STANDARD` / `LANCE`.

#### Scenario: Create force with required fields

- **THEN** a new force has empty sub-force and unit lists, `STANDARD`, `LANCE` and no `parentForceId`

#### Scenario: Force has parent-child relationships

- **THEN** a force with `parentForceId` set is that parent's child

#### Scenario: Force contains sub-forces

- **THEN** `subForceIds` of length 3 means 3 child forces

### Requirement: Force Tree Traversal

The system SHALL provide `getAllParents` (nearest first) and `getAllSubForces` (recursive), both protected against circular references.

#### Scenario: Get all parent forces

- **THEN** a lance under a company under a battalion returns `[company, battalion]`

#### Scenario: Get all sub-forces recursively

- **THEN** a battalion of 3 companies × 3 lances returns 12 forces

#### Scenario: Circular reference protection

- **THEN** for A → B → A, traversal stops at the repeat and returns the visited forces

### Requirement: Unit Assignment

The system SHALL reference units by ID from MekStation's unit store, without duplicating unit data. `getAllUnits` SHALL return every unit ID in the subtree without duplicates.

#### Scenario: Assign units to force

- **THEN** setting 4 unit IDs gives the force 4 unit references

#### Scenario: Get all units from force tree

- **THEN** all unit IDs across the subtree are returned once each

#### Scenario: Units reference existing unit store

- **THEN** unit data is read from the unit store

### Requirement: Force Types and Formation Levels

The system SHALL support 8 force types and 8 formation levels per BattleTech canon, including LANCE (4 units), COMPANY (12), BATTALION (36) and REGIMENT (108).

#### Scenario: Force has type

- **THEN** `forceType` RECON marks a reconnaissance role

#### Scenario: Force has formation level

- **THEN** `formationLevel` COMPANY marks a 12-unit formation

#### Scenario: Formation levels follow BattleTech canon

- **THEN** LANCE 4, COMPANY 12, BATTALION 36 and REGIMENT 108 are available

### Requirement: Commander Assignment

The system SHALL record an optional `commanderId` referencing a person in the campaign personnel map.

#### Scenario: Assign commander to force

- **THEN** setting `commanderId` records that commander

#### Scenario: Commander is optional

- **THEN** a force created without one has `commanderId` undefined

#### Scenario: Commander references personnel

- **THEN** the commander is read from campaign personnel

### Requirement: Force Store CRUD Operations

The system SHALL provide `addForce`, `removeForce`, `updateForce` (persisted) and `getForce` by ID.

#### Scenario: Add force to store

- **THEN** an added force is retrievable by ID

#### Scenario: Remove force from store

- **THEN** a removed force is no longer retrievable

#### Scenario: Update force in store

- **THEN** updated fields are applied and persisted

#### Scenario: Get force by ID

- **THEN** `getForce(id)` returns the force

### Requirement: Force Tree Operations

The system SHALL provide `getSubForces` (direct children), `getForceUnits` (the force's unit IDs) and `getRootForce` (the force with no parent).

#### Scenario: Get sub-forces

- **THEN** 2 `subForceIds` return 2 force objects

#### Scenario: Get force units

- **THEN** 3 `unitIds` return 3 IDs

#### Scenario: Get root force

- **THEN** the force without `parentForceId` is returned

### Requirement: Force Hierarchy Validation

The system SHALL reject a force being its own parent and SHALL skip missing references during traversal.

#### Scenario: Prevent self-reference

- **THEN** setting `parentForceId` to the force's own id is rejected or fails validation

#### Scenario: Detect orphaned forces

- **THEN** `getAllParents` on a force whose parent does not exist returns `[]`

#### Scenario: Handle missing sub-forces

- **THEN** `getSubForces` returns only sub-forces that exist

### Requirement: Force Store Persistence

The system SHALL persist forces to IndexedDB under key `mekstation:campaign:{id}:forces` and restore them with the full tree.

#### Scenario: Forces persist to IndexedDB

- **THEN** saving writes every force under that key

#### Scenario: Forces restore from IndexedDB

- **THEN** loading restores all forces and the tree structure

#### Scenario: Force updates are persisted

- **THEN** an updated force is persisted on the next save

### Requirement: Immutable Force Fields

The system SHALL declare `IForce` fields readonly (including `readonly string[]` arrays); updates create a new force object.

#### Scenario: Force fields are readonly

- **THEN** `id`, `name`, `parentForceId`, `subForceIds` and `unitIds` are readonly

#### Scenario: Arrays are readonly

- **THEN** `subForceIds` is `readonly string[]`

#### Scenario: Updates require new objects

- **THEN** changing a field produces a new force object

### Requirement: Full Name Generation

The system SHALL build a force's full name as its own name followed by each ancestor's name, comma-separated, stopping at a missing parent.

#### Scenario: Generate full name for nested force

- **THEN** "Alpha Lance, 1st Company, Wolf Battalion"

#### Scenario: Root force has simple name

- **THEN** a root force returns only its name

#### Scenario: Handle missing parents in path

- **THEN** a force whose parent does not exist returns only its own name

### Requirement: Timestamp Tracking

The system SHALL set `createdAt` on creation and `updatedAt` on update as ISO 8601 strings.

#### Scenario: Force has creation timestamp

- **THEN** `createdAt` is set on creation

#### Scenario: Force has update timestamp

- **THEN** `updatedAt` is set on update

#### Scenario: Timestamps are ISO 8601 format

- **THEN** both parse as ISO 8601
