# force-management Specification

## Purpose

Defines force rules: hierarchical forces, pilot-unit assignments, force CRUD and composition validation, status integrity, plus the force store, API and display contracts.

## Requirements
### Requirement: Force Entity Model

The system SHALL define forces with required id and name and optional affiliation, parent force, and icon, organised hierarchically (typically Battalion → Company → Lance). `totalBV` and `totalTonnage` SHALL sum assigned units; `unitCount` SHALL count assignments.

#### Scenario: Force properties

- **THEN** a force MUST have id and name and MAY have affiliation, parent, icon

#### Scenario: Force hierarchy

- **THEN** parent-child links are maintained through traversal

#### Scenario: Calculated properties

- **THEN** totals sum assigned unit BV and tonnage and count assignments

### Requirement: Pilot-Mech Assignment

The system SHALL link one pilot to one mech within a force: a pilot SHALL NOT hold two mechs in the same force, nor a mech two pilots. Statblock pilots SHALL be stored inline with no database reference. Removing an assignment SHALL free both for reuse.

#### Scenario: Create assignment

- **THEN** the pilot is linked to the mech, one-to-one within the force

#### Scenario: Assignment with statblock pilot

- **THEN** a statblock pilot is stored inline with no database row

#### Scenario: Remove assignment

- **THEN** pilot and mech are unlinked and available again

### Requirement: Force CRUD Operations

The system SHALL create (unique id, persisted), update (persisted, recalculated totals), delete (removes assignments; child forces orphaned or deleted, configurable), and clone (same structure and pilot/mech references, new id, modified name) forces.

#### Scenario: Create force

- **THEN** a new force gets a unique id and is persisted

#### Scenario: Update force

- **THEN** changes persist and totals recalculate

#### Scenario: Delete force

- **THEN** the force and its assignments are removed and children follow the configured policy

#### Scenario: Clone force

- **THEN** the clone has the same structure and references, a new id, and a modified name

### Requirement: Force Validation

The system SHALL warn, without blocking, when a lance has other than 4 units, when Inner Sphere and Clan tech are mixed, and when opposing forces' BV differs by more than a threshold (e.g. 20%), showing the imbalance percentage.

#### Scenario: Lance composition warning

- **THEN** a lance with ≠ 4 units warns and is allowed

#### Scenario: Mixed tech base warning

- **THEN** mixed IS/Clan warns and is allowed

#### Scenario: BV imbalance warning

- **THEN** imbalance over the threshold warns with its percentage

### Requirement: Force Persistence

The system SHALL store force properties, assignments, and hierarchy; loading SHALL restore them with resolved pilot/mech data and loadable children; listing SHALL return the user's forces with name, unit count, and BV, paginated.

#### Scenario: Save force

- **THEN** properties, assignments, and hierarchy are stored

#### Scenario: Load force

- **THEN** all are restored with resolved pilot/mech data

#### Scenario: Force list query

- **THEN** the list returns summaries with pagination

### Requirement: Force Store State Management

The system SHALL provide a Zustand store for force state management in the UI.

**Source**: `src/stores/useForceStore.ts:useForceStore`

#### Scenario: Store initialization

- **GIVEN** application startup
- **WHEN** force store is created
- **THEN** store SHALL initialize with empty forces array
- **AND** selectedForceId SHALL be null
- **AND** isLoading SHALL be false
- **AND** error SHALL be null
- **AND** searchQuery SHALL be empty string
- **AND** validations cache SHALL be empty Map

#### Scenario: Load forces from API

- **GIVEN** force store
- **WHEN** loadForces() is called
- **THEN** store SHALL set isLoading to true
- **AND** store SHALL fetch from `/api/forces` endpoint
- **AND** store SHALL update forces array with response
- **AND** store SHALL set isLoading to false
- **AND** on error, store SHALL set error message

**Source**: `src/stores/useForceStore.apiActions.ts:loadForcesAction`

#### Scenario: Get force by ID

- **GIVEN** forces loaded in store
- **WHEN** getForce(id) is called
- **THEN** store SHALL return force matching ID
- **AND** return undefined if not found

**Source**: `src/stores/useForceStore.ts:getForce`

#### Scenario: Select force

- **GIVEN** force store with loaded forces
- **WHEN** selectForce(id) is called
- **THEN** selectedForceId SHALL be set to id
- **AND** getSelectedForce() SHALL return the selected force
- **AND** selectForce(null) SHALL clear selection

**Source**: `src/stores/useForceStore.ts:selectForce`

#### Scenario: Search forces

- **GIVEN** forces loaded in store
- **WHEN** setSearchQuery(query) is called
- **THEN** searchQuery SHALL be updated
- **AND** getFilteredForces() SHALL return forces matching query
- **AND** search SHALL match against name, affiliation, description (case-insensitive)

**Source**: `src/stores/useForceStore.ts:getFilteredForces`

#### Scenario: Get force summaries

- **GIVEN** forces with hierarchy
- **WHEN** getForceSummaries() is called
- **THEN** store SHALL return flattened IForceSummary array
- **AND** summaries SHALL include depth for indentation
- **AND** summaries SHALL be ordered with children after parents
- **AND** root forces (no parentId) SHALL have depth 0

**Source**: `src/stores/useForceStore.helpers.ts:getForceSummariesLogic`

### Requirement: Force CRUD via API Routes

The system SHALL provide force CRUD operations via API routes using fetch.

**Source**: `src/stores/useForceStore.apiActions.ts:createForceApiActions`

#### Scenario: Create force via store

- **GIVEN** ICreateForceRequest with name and forceType
- **WHEN** createForce(request) is called
- **THEN** store SHALL POST to `/api/forces` with request body
- **AND** store SHALL set isLoading during operation
- **AND** on success, store SHALL reload forces
- **AND** store SHALL return new force ID
- **AND** on failure, store SHALL set error and return null

**Source**: `src/stores/useForceStore.apiActions.ts:createForceAction`

#### Scenario: Update force via store

- **GIVEN** existing force ID and IUpdateForceRequest
- **WHEN** updateForce(id, request) is called
- **THEN** store SHALL PATCH to `/api/forces/{id}` with request body
- **AND** store SHALL set isLoading during operation
- **AND** on success, store SHALL reload forces and return true
- **AND** on failure, store SHALL set error and return false

**Source**: `src/stores/useForceStore.apiActions.ts:updateForceAction`

#### Scenario: Delete force via store

- **GIVEN** existing force ID
- **WHEN** deleteForce(id) is called
- **THEN** store SHALL DELETE to `/api/forces/{id}`
- **AND** store SHALL set isLoading during operation
- **AND** if deleted force is selected, store SHALL clear selection
- **AND** on success, store SHALL reload forces and return true
- **AND** on failure, store SHALL set error and return false

**Source**: `src/stores/useForceStore.apiActions.ts:deleteForceAction`

#### Scenario: Clone force via store

- **GIVEN** existing force ID and new name
- **WHEN** cloneForce(id, newName) is called
- **THEN** store SHALL POST to `/api/forces/{id}/clone` with newName
- **AND** store SHALL set isLoading during operation
- **AND** on success, store SHALL reload forces and return new force ID
- **AND** on failure, store SHALL set error and return null

**Source**: `src/stores/useForceStore.apiActions.ts:cloneForceAction`

### Requirement: Force Validation via Store

The system SHALL provide force validation through the store with caching.

**Source**: `src/stores/useForceStore.apiActions.ts:validateForceAction`

#### Scenario: Validate force composition

- **GIVEN** force ID
- **WHEN** validateForce(id) is called
- **THEN** store SHALL fetch from `/api/forces/{id}/validate`
- **AND** store SHALL return IForceValidation result
- **AND** store SHALL cache validation in validations Map
- **AND** on error, store SHALL return null

**Source**: `src/stores/useForceStore.apiActions.ts:validateForceAction`

#### Scenario: Cached validation retrieval

- **GIVEN** force previously validated
- **WHEN** accessing validations Map
- **THEN** cached IForceValidation SHALL be available by force ID
- **AND** cache SHALL persist until store reset

**Source**: `src/stores/useForceStore.types.ts:ForceStoreState`

### Requirement: Assignment Operations via Store

The system SHALL provide assignment operations through the store.

**Source**: `src/stores/useForceStore.apiActions.ts:createForceApiActions`

#### Scenario: Assign pilot to slot

- **GIVEN** assignment ID and pilot ID
- **WHEN** assignPilot(assignmentId, pilotId) is called
- **THEN** store SHALL PUT to `/api/forces/assignments/{assignmentId}/pilot`
- **AND** store SHALL reload forces on success
- **AND** store SHALL return true on success, false on failure

**Source**: `src/stores/useForceStore.apiActions.ts:assignPilotAction`

#### Scenario: Assign unit to slot

- **GIVEN** assignment ID and unit ID
- **WHEN** assignUnit(assignmentId, unitId) is called
- **THEN** store SHALL PUT to `/api/forces/assignments/{assignmentId}/unit`
- **AND** store SHALL reload forces on success
- **AND** store SHALL return true on success, false on failure

**Source**: `src/stores/useForceStore.apiActions.ts:assignUnitAction`

#### Scenario: Assign both pilot and unit

- **GIVEN** assignment ID, pilot ID, and unit ID
- **WHEN** assignPilotAndUnit(assignmentId, pilotId, unitId) is called
- **THEN** store SHALL PUT to `/api/forces/assignments/{assignmentId}` with both IDs
- **AND** store SHALL reload forces on success
- **AND** store SHALL return true on success, false on failure

**Source**: `src/stores/useForceStore.apiActions.ts:assignPilotAndUnitAction`

#### Scenario: Clear assignment

- **GIVEN** assignment ID
- **WHEN** clearAssignment(assignmentId) is called
- **THEN** store SHALL DELETE to `/api/forces/assignments/{assignmentId}`
- **AND** store SHALL reload forces on success
- **AND** store SHALL return true on success, false on failure

**Source**: `src/stores/useForceStore.apiActions.ts:clearAssignmentAction`

#### Scenario: Swap two assignments

- **GIVEN** two assignment IDs
- **WHEN** swapAssignments(assignmentId1, assignmentId2) is called
- **THEN** store SHALL POST to `/api/forces/assignments/swap` with both IDs
- **AND** store SHALL reload forces on success
- **AND** store SHALL return true on success, false on failure

**Source**: `src/stores/useForceStore.apiActions.ts:swapAssignmentsAction`

#### Scenario: Set assignment position

- **GIVEN** assignment ID and ForcePosition
- **WHEN** setAssignmentPosition(assignmentId, position) is called
- **THEN** store SHALL PUT to `/api/forces/assignments/{assignmentId}/position`
- **AND** position SHALL be one of: Commander, Executive, Lead, Member, Scout, FireSupport
- **AND** store SHALL reload forces on success
- **AND** store SHALL return true on success, false on failure

**Source**: `src/stores/useForceStore.apiActions.ts:setAssignmentPositionAction`

#### Scenario: Promote assignment to lead

- **GIVEN** assignment ID
- **WHEN** promoteToLead(assignmentId) is called
- **THEN** store SHALL POST to `/api/forces/assignments/{assignmentId}/promote`
- **AND** store SHALL reload forces on success
- **AND** store SHALL return true on success, false on failure

**Source**: `src/stores/useForceStore.apiActions.ts:promoteToLeadAction`

### Requirement: Custom Unit Name Resolution in Force Display

Force display surfaces — the force detail page and the pre-battle force review — SHALL resolve every assigned unit's display name through the merged canonical + custom unit lookup, so that custom units (ids `custom-*`) render their `${chassis} ${variant}` name and their assignment state. A custom unit assigned to a slot SHALL NOT render as a `Slot N` placeholder or as an empty "+ Select Unit" slot, and custom units SHALL be selectable in the assignable-unit picker. When the custom-unit source cannot be loaded, the surface SHALL degrade to the existing placeholder rather than fail.

**Rationale**: Custom units live outside the static canonical index; force display surfaces that resolve names from the canonical index alone show a placeholder for a custom unit, and one surface renders an assigned custom unit as an empty slot — misrepresenting assignment state.

**Priority**: Medium

#### Scenario: Custom unit shows its real name on a pre-battle force card

- **GIVEN** a force with a slot assigned to a custom unit (id `custom-…`)
- **WHEN** the pre-battle force card renders that assignment
- **THEN** the card SHALL display the custom unit's `${chassis} ${variant}` name
- **AND** it SHALL NOT display the `Slot N` placeholder for that assignment

#### Scenario: Custom unit renders as assigned on the force detail page

- **GIVEN** the force detail page for a force with a slot assigned to a custom unit
- **WHEN** the page derives its unit map from the merged canonical + custom lookup
- **THEN** the assigned custom unit SHALL render as an assigned slot showing its name
- **AND** it SHALL NOT render as an empty "+ Select Unit" slot
- **AND** the custom unit SHALL appear among the assignable units in the picker

#### Scenario: Canonical unit behavior is preserved

- **GIVEN** a force with a slot assigned to a canonical unit
- **WHEN** the force display surfaces render that assignment
- **THEN** the canonical unit's name SHALL resolve exactly as before this change

#### Scenario: Custom-unit source failure degrades to placeholder

- **GIVEN** a force display surface whose custom-unit source fails to load
- **WHEN** the surface resolves an assigned unit name
- **THEN** it SHALL degrade to the existing placeholder for the unresolved unit
- **AND** it SHALL NOT crash the surface

### Requirement: Force Status Validation

Force PATCH SHALL accept a supplied status only if it exactly matches `ForceStatus`; an invalid one SHALL return HTTP 400 with no field changed, at both the API and repository boundary. Omitted status SHALL keep the stored value. All transitions between valid statuses SHALL be allowed.

#### Scenario: Invalid force status leaves a mixed update untouched

- **THEN** a PATCH with a new name plus an invalid, null, or non-string status returns 400 with one short sentence-case error and changes nothing

#### Scenario: Valid and omitted status

- **THEN** an exact `ForceStatus` is accepted; omission preserves the status

### Requirement: Unknown Pilot Status Refuses Assignment

Force assignment and validation SHALL treat unknown persisted pilot statuses as unavailable; Active/Injured remain available and MIA/KIA/Retired remain refused.

#### Scenario: Invalid legacy status cannot enable assignment

- **THEN** assigning such a pilot (alone or with a unit), or validating its force, is refused with a useful reason and leaves the force unchanged

### Requirement: Force swap result feedback

The force detail page SHALL show swap feedback that reflects the force store's result, including after refreshing force details.

#### Scenario: Failed assignment swap

- **GIVEN** the user selects two assignment slots to swap
- **WHEN** the force store reports failure
- **THEN** the page SHALL show an error toast stating that the assignments could not be swapped
- **AND** refreshing the force details SHALL NOT suppress that feedback

#### Scenario: Successful assignment swap

- **GIVEN** the user selects two assignment slots to swap
- **WHEN** the force store reports success
- **THEN** the page SHALL refresh force details and show a success toast

### Requirement: Assignment lookup and live force totals

Checking a pilot assignment SHALL look for a duplicate in the target force without hydrating unrelated forces or calculating their unit statistics. Resolution SHALL preserve slot order, same-slot updates, cross-force reuse and missing-assignment results. Force totals SHALL use the current unit contents and live equipment dependencies.

#### Scenario: Reassigning a slot with other forces in the vault

- **WHEN** the same pilot occupies the target slot or a slot only in another force
- **THEN** the duplicate check allows the update
- **AND** a different slot in this force still produces the original duplicate refusal

#### Scenario: A bound construction or live design changes

- **WHEN** the next calculation receives different design content or a changed equipment dependency
- **THEN** it cannot reuse a stale score
- **AND** a bound construction that fails verification cannot fall back to a live design

## Data Model Requirements

Sources: `src/types/force/ForceInterfaces.ts`, `src/stores/useForceStore.types.ts`.

- `IForce` (extends `IEntity`): name, forceType, status, affiliation?, parentId?, childIds, assignments, stats, description?, createdAt, updatedAt.
- `IForceSummary`: id, name, forceType, status, affiliation?, stats, depth (indentation), parentId?.
- `IForceValidation`: isValid, errors, warnings; each error/warning has code, message, slot?, assignmentId?.
- `ICreateForceRequest`: name, forceType, affiliation?, parentId?, description?.
- `IUpdateForceRequest`: name?, forceType?, status?, affiliation?, parentId? (nullable), description?.
- `ForcePosition`: commander, executive, lead, member, scout, fire_support.
- `ListForcesResponse`: forces, count. `CreateForceResponse`: success, id?, force?, error?.

## API Route Patterns

The force store uses the following API route patterns:

| Operation               | Method | Endpoint                                          | Request Body                                       | Response Type         |
| ----------------------- | ------ | ------------------------------------------------- | -------------------------------------------------- | --------------------- |
| List forces             | GET    | `/api/forces`                                     | -                                                  | ListForcesResponse    |
| Create force            | POST   | `/api/forces`                                     | ICreateForceRequest                                | CreateForceResponse   |
| Update force            | PATCH  | `/api/forces/{id}`                                | IUpdateForceRequest                                | UpdateForceResponse   |
| Delete force            | DELETE | `/api/forces/{id}`                                | -                                                  | DeleteForceResponse   |
| Clone force             | POST   | `/api/forces/{id}/clone`                          | `{ newName: string }`                              | CreateForceResponse   |
| Validate force          | GET    | `/api/forces/{id}/validate`                       | -                                                  | ValidateForceResponse |
| Assign pilot            | PUT    | `/api/forces/assignments/{assignmentId}/pilot`    | `{ pilotId: string }`                              | AssignmentResponse    |
| Assign unit             | PUT    | `/api/forces/assignments/{assignmentId}/unit`     | `{ unitId: string }`                               | AssignmentResponse    |
| Assign pilot and unit   | PUT    | `/api/forces/assignments/{assignmentId}`          | `{ pilotId: string, unitId: string }`              | AssignmentResponse    |
| Clear assignment        | DELETE | `/api/forces/assignments/{assignmentId}`          | -                                                  | AssignmentResponse    |
| Swap assignments        | POST   | `/api/forces/assignments/swap`                    | `{ assignmentId1: string, assignmentId2: string }` | AssignmentResponse    |
| Set assignment position | PUT    | `/api/forces/assignments/{assignmentId}/position` | `{ position: ForcePosition }`                      | AssignmentResponse    |
| Promote to lead         | POST   | `/api/forces/assignments/{assignmentId}/promote`  | -                                                  | AssignmentResponse    |

**Source**: `src/stores/useForceStore.apiActions.ts:createForceApiActions`

## Non-Goals

- Direct database access from the store (uses API routes to avoid bundling SQLite in browser)
- Real-time synchronization (uses explicit reload after mutations)
- Optimistic updates (waits for API confirmation before updating state)
- Assignment validation in store (delegated to API routes)
