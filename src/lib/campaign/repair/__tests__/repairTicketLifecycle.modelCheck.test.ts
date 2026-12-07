import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import {
  canTransitionRepairTicketStatus,
  completeRepairTicket,
  isActiveRepairTicket,
} from '../repairTicketLifecycle';

interface IRepairModelState {
  readonly ticket: IRepairTicket;
  readonly hasParts: boolean;
  readonly armorCT: number;
}

type RepairAction =
  | 'start-work'
  | 'block-on-parts'
  | 'requeue'
  | 'receive-parts'
  | 'lose-parts'
  | 'complete'
  | 'cancel';

const ACTIONS: readonly RepairAction[] = [
  'start-work',
  'block-on-parts',
  'requeue',
  'receive-parts',
  'lose-parts',
  'complete',
  'cancel',
];

const INITIAL_TICKET: IRepairTicket = {
  ticketId: 'ticket-bfs',
  unitId: 'unit-1',
  kind: 'armor',
  location: 'CT',
  pointsToRestore: 6,
  expectedHours: 4,
  remainingHours: 4,
  partsRequired: [{ partId: 'std-armor', quantity: 1, matched: false }],
  source: 'combat',
  matchId: 'match-1',
  createdAt: '3025-01-01T00:00:00.000Z',
  status: 'queued',
};

const MAX_STATE = {
  unitId: 'unit-1',
  maxArmorPerLocation: { CT: 10 },
  maxStructurePerLocation: { CT: 6 },
  maxAmmoPerBin: {},
};

function makeInventory(hasParts: boolean): IPartsInventory {
  return hasParts
    ? [
        {
          inventoryId: 'inv-1',
          partId: 'std-armor',
          partName: 'Standard Armor',
          quantity: 1,
          source: 'acquisition',
          acquiredAt: '3025-01-01T00:00:00.000Z',
        },
      ]
    : [];
}

describe('repairTicketLifecycle exhaustive BFS model check', () => {
  it('proves terminal absorption, parts gating, and armor bounds across all reachable ticket states', () => {
    const result = verifyStateMachine<IRepairModelState, RepairAction>({
      initialState: {
        ticket: INITIAL_TICKET,
        hasParts: false,
        armorCT: 4,
      },
      actions: ACTIONS,
      step: (s, action) => {
        const combatState = createInitialCombatState({
          unitId: 'unit-1',
          armorPerLocation: { CT: s.armorCT },
          structurePerLocation: { CT: 6 },
          ammoPerBin: {},
        });
        switch (action) {
          case 'receive-parts':
            return { ...s, hasParts: true };
          case 'lose-parts':
            return { ...s, hasParts: false };
          case 'start-work':
            return canTransitionRepairTicketStatus(
              s.ticket.status,
              'in-progress',
            )
              ? { ...s, ticket: { ...s.ticket, status: 'in-progress' } }
              : null;
          case 'block-on-parts':
            return canTransitionRepairTicketStatus(
              s.ticket.status,
              'parts-needed',
            )
              ? { ...s, ticket: { ...s.ticket, status: 'parts-needed' } }
              : null;
          case 'requeue':
            return canTransitionRepairTicketStatus(s.ticket.status, 'queued')
              ? { ...s, ticket: { ...s.ticket, status: 'queued' } }
              : null;
          case 'cancel':
            return canTransitionRepairTicketStatus(s.ticket.status, 'cancelled')
              ? { ...s, ticket: { ...s.ticket, status: 'cancelled' } }
              : null;
          case 'complete': {
            const outcome = completeRepairTicket(
              s.ticket,
              makeInventory(s.hasParts),
              combatState,
              MAX_STATE,
              '3025-01-02T00:00:00.000Z',
            );
            if (outcome.kind === 'blocked') return null;
            return {
              ticket: outcome.ticket,
              hasParts: outcome.inventory.some((i) => i.quantity > 0),
              armorCT: outcome.state?.currentArmorPerLocation.CT ?? s.armorCT,
            };
          }
        }
      },
      stateKey: (s) =>
        `${s.ticket.status}|${s.ticket.remainingHours ?? 'u'}|${Number(s.hasParts)}|${s.armorCT}`,
      invariants: [
        {
          name: 'completed-ticket-has-zero-remaining-hours',
          check: (s) =>
            s.ticket.status !== 'completed' || s.ticket.remainingHours === 0,
        },
        {
          name: 'armor-never-exceeds-max',
          check: (s) => s.armorCT <= MAX_STATE.maxArmorPerLocation.CT,
        },
        {
          name: 'active-predicate-matches-non-terminal-statuses',
          check: (s) =>
            isActiveRepairTicket(s.ticket) ===
            (s.ticket.status !== 'completed' &&
              s.ticket.status !== 'cancelled'),
        },
        {
          name: 'terminal-statuses-have-no-outgoing-edges-in-table',
          check: (s) =>
            isActiveRepairTicket(s.ticket) ||
            (
              [
                'queued',
                'in-progress',
                'parts-needed',
                'completed',
                'cancelled',
              ] as const
            ).every(
              (target) =>
                !canTransitionRepairTicketStatus(s.ticket.status, target),
            ),
        },
      ],
      transitionInvariants: [
        {
          name: 'terminal-ticket-never-changes-status-or-armor',
          check: (from, _action, to) =>
            isActiveRepairTicket(from.ticket) ||
            (to.ticket.status === from.ticket.status &&
              to.armorCT === from.armorCT),
        },
        {
          name: 'completion-requires-and-consumes-parts',
          check: (from, action, to) =>
            action !== 'complete' || (from.hasParts && !to.hasParts),
        },
      ],
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBeGreaterThan(8);
  });
});
