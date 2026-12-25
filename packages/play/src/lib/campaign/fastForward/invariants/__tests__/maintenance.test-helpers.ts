/**
 * Maintenance and repair invariants for the headless campaign
 * fast-forward suites (spec "Maintenance and Repair Invariants Across a
 * Fast-Forwarded Run").
 *
 * @module lib/campaign/fastForward/invariants/__tests__/maintenance.test-helpers
 */

import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

// =============================================================================
// (a) Repairs never exceed unit max-state caps
// =============================================================================

/**
 * Assert no unit's current armor, structure, or ammo exceeds its
 * declared maximum (spec scenario: "Repairs never exceed unit caps").
 * A unit with no `unitMaxStates` entry is skipped — nothing to cap
 * against.
 */
export function assertRepairsWithinMaxCaps(
  unitCombatStates: Readonly<Record<string, IUnitCombatState>>,
  unitMaxStates: Readonly<Record<string, IUnitMaxState>>,
): void {
  for (const [unitId, state] of Object.entries(unitCombatStates)) {
    const maxState = unitMaxStates[unitId];
    if (!maxState) continue;

    for (const [location, value] of Object.entries(
      state.currentArmorPerLocation,
    )) {
      const max = maxState.maxArmorPerLocation[location];
      if (max !== undefined && value > max) {
        throw new Error(
          `assertRepairsWithinMaxCaps: unit ${unitId} location ${location} armor ${value} exceeds max ${max}.`,
        );
      }
    }
    for (const [location, value] of Object.entries(
      state.currentStructurePerLocation,
    )) {
      const max = maxState.maxStructurePerLocation[location];
      if (max !== undefined && value > max) {
        throw new Error(
          `assertRepairsWithinMaxCaps: unit ${unitId} location ${location} structure ${value} exceeds max ${max}.`,
        );
      }
    }
    for (const [binId, value] of Object.entries(state.ammoRemaining)) {
      const max = maxState.maxAmmoPerBin[binId];
      if (max !== undefined && value > max) {
        throw new Error(
          `assertRepairsWithinMaxCaps: unit ${unitId} ammo bin ${binId} rounds ${value} exceeds max ${max}.`,
        );
      }
    }
  }
}

// =============================================================================
// (b) Ticket idempotency across a day re-run
// =============================================================================

/**
 * Assert no repair ticket id appears more than once in the queue (spec
 * scenario: "Ticket processing is idempotent across re-runs" — the
 * structural half). `repairQueueBuilderProcessor` computes deterministic
 * `ticketId`s and checks `existingTicketIds` before appending
 * (`repairQueueBuilderProcessor.ts:78-84,101`); a duplicate id means
 * that guard was bypassed.
 */
export function assertNoDuplicateRepairTickets(
  repairQueue: readonly IRepairTicket[],
): void {
  const counts = new Map<string, number>();
  for (const ticket of repairQueue) {
    counts.set(ticket.ticketId, (counts.get(ticket.ticketId) ?? 0) + 1);
  }
  const duplicates = Array.from(counts.entries()).filter(
    ([, count]) => count > 1,
  );
  if (duplicates.length > 0) {
    throw new Error(
      `assertNoDuplicateRepairTickets: ${duplicates.length} repair ticket id(s) appear more than once in campaign.repairQueue: ${duplicates
        .map(([id, count]) => `${id} (x${count})`)
        .join(', ')}.`,
    );
  }
}
