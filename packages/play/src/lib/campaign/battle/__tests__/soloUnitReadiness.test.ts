import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';

/**
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import {
  selectUnitReadiness,
  type ReadinessAuthority,
  type ReadinessCampaignFacts,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  createInitialCombatState,
  type IUnitCombatState,
} from '@/types/campaign/UnitCombatState';

import {
  selectSoloUnitReadiness,
  soloDeploymentBlocker,
} from '../soloUnitReadiness';

const CATAPULT = 'catapult-cplt-c1';
const design = adaptUnitFromData(
  getNodeCanonicalUnitService().getByIdSync(CATAPULT, { strict: true })!,
);
const limits = unitMaxStateFromAdapted('bravo', design);
const unit: IRosterUnitProjection = {
  unitId: 'bravo',
  unitRef: CATAPULT,
  pilotId: 'p1',
  unitSource: 'canonical',
  unitName: 'Catapult',
  chassisVariant: 'CPLT-C1',
  readiness: 'Damaged',
};
const pilot = {
  pilotId: 'p1',
  pilotName: 'One',
  status: CampaignPilotStatus.Active,
  wounds: 3,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 1,
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  hireDate: '3025-01-01',
  assignedUnitId: 'bravo',
  unitRef: CATAPULT,
} as SerializedCampaignRosterEntry;
const full = createInitialCombatState({
  unitId: 'bravo',
  armorPerLocation: limits.maxArmorPerLocation,
  structurePerLocation: limits.maxStructurePerLocation,
  ammoPerBin: limits.maxAmmoPerBin,
});
const [emptyBin] = Object.keys(limits.maxAmmoPerBin);
/** Non-blocking damage: armor loss, a spent bin and residual heat. */
const worn: IUnitCombatState = {
  ...full,
  heatEnd: 4,
  currentArmorPerLocation: { ...full.currentArmorPerLocation, left_torso: 1 },
  ammoRemaining: { ...full.ammoRemaining, [emptyBin]: 0 },
};
const snapshot: ReadinessAuthority = { kind: 'snapshot' };
const journal = (
  status: 'operational' | 'damaged' | 'destroyed',
): ReadinessAuthority => ({ kind: 'journal', units: { bravo: status } });
const ticket = (status: IRepairTicket['status']): IRepairTicket => ({
  ticketId: `m1:bravo:armor:left_torso:${status}`,
  unitId: 'bravo',
  kind: 'armor',
  location: 'left_torso',
  pointsToRestore: 9,
  expectedHours: 1,
  partsRequired: [],
  source: 'combat',
  matchId: 'm1',
  createdAt: '3025-01-02T00:00:00.000Z',
  status,
});
function campaign(
  state?: IUnitCombatState,
  repairQueue: IRepairTicket[] = [],
): ReadinessCampaignFacts {
  return {
    unitCombatStates: state ? { bravo: state } : {},
    unitMaxStates: { bravo: limits },
    repairQueue,
  };
}
const codes = (input: Parameters<typeof selectSoloUnitReadiness>[0]) =>
  selectSoloUnitReadiness(input).reasons.map(
    (reason) => `${reason.severity}:${reason.code}`,
  );

it.each([
  [
    'ready and unfought',
    { ...unit, readiness: 'Ready' as const },
    undefined,
    [],
    snapshot,
  ],
  ['full condition', unit, full, [], snapshot],
  [
    'injured pilot, spent bin, heat and queued repair',
    unit,
    worn,
    [ticket('queued')],
    snapshot,
  ],
  [
    'active repair',
    unit,
    worn,
    [ticket('in-progress'), ticket('parts-needed')],
    snapshot,
  ],
  [
    'journal damaged with its condition',
    unit,
    worn,
    [ticket('queued')],
    journal('damaged'),
  ],
  ['journal destroyed', unit, worn, [], journal('destroyed')],
] as const)(
  'returns the campaign verdict unchanged for %s',
  (_label, row, state, queue, authority) => {
    const facts = campaign(state, [...queue]);
    expect(
      selectSoloUnitReadiness({ unit: row, pilot, campaign: facts, authority }),
    ).toEqual(
      selectUnitReadiness({ unit: row, pilot, campaign: facts, authority }),
    );
  },
);

it('keeps non-blocking damage launchable with its warnings', () => {
  const verdict = selectSoloUnitReadiness({
    unit,
    pilot,
    campaign: campaign(worn, [ticket('queued')]),
    authority: snapshot,
  });
  expect(verdict).toMatchObject({
    status: 'risky',
    readiness: 'Damaged',
    repairTicketCount: 1,
    blockingRepairTicketCount: 0,
  });
  expect(soloDeploymentBlocker(verdict)).toBeUndefined();
});

it.each([
  [
    'destroyed component',
    {
      ...worn,
      destroyedComponents: [
        {
          location: 'LT',
          slot: 3,
          componentType: 'ammo',
          name: 'LRM 15 Ammo',
          destroyedAt: 'm1',
        },
      ],
    },
  ],
  ['destroyed location', { ...worn, destroyedLocations: ['left_arm'] }],
])('blocks a %s behind the existing warnings', (_label, state) => {
  for (const authority of [snapshot, journal('damaged')]) {
    expect(
      codes({ unit, pilot, campaign: campaign(state), authority }),
    ).toEqual([
      'warning:unit_damaged',
      'blocker:unit_condition_unrepresentable',
    ]);
  }
});

it('blocks a journal-operational unit whose saved condition is destroyed', () => {
  const state = {
    ...full,
    combatReady: false,
    currentStructurePerLocation: {
      ...full.currentStructurePerLocation,
      center_torso: 0,
    },
  };
  const verdict = selectSoloUnitReadiness({
    unit,
    pilot,
    campaign: campaign(state),
    authority: journal('operational'),
  });
  expect(verdict.readiness).toBe('Ready');
  expect(soloDeploymentBlocker(verdict)).toBe(
    'This unit has destroyed locations or components that cannot be deployed',
  );
});

it('blocks a damaged unit without a saved condition under either authority, but not a ready one', () => {
  expect(
    codes({ unit, pilot, campaign: campaign(), authority: snapshot }),
  ).toEqual(['warning:unit_damaged', 'blocker:unit_condition_missing']);
  expect(
    codes({
      unit: { ...unit, readiness: 'Ready' },
      pilot,
      campaign: campaign(),
      authority: journal('damaged'),
    }),
  ).toEqual(['warning:unit_damaged', 'blocker:unit_condition_missing']);
  expect(
    codes({
      unit,
      pilot,
      campaign: campaign(),
      authority: journal('operational'),
    }),
  ).toEqual([]);
});

it('reports roster disagreement before campaign readiness, as the launch does', () => {
  const foreign = { ...worn, unitId: 'alpha' };
  expect(
    codes({
      unit,
      pilot: { ...pilot, assignedUnitId: 'alpha' },
      campaign: campaign(foreign, [ticket('in-progress')]),
      authority: snapshot,
    }),
  ).toEqual([
    'blocker:pilot_assignment_mismatch',
    'blocker:unit_condition_invalid',
    'warning:unit_damaged',
    'blocker:repair_blocking',
  ]);
  const verdict = selectSoloUnitReadiness({
    unit,
    pilot: { ...pilot, unitRef: 'atlas-as7-d' },
    campaign: campaign(worn),
    authority: snapshot,
  });
  expect(soloDeploymentBlocker(verdict)).toBe(
    'The assigned pilot does not match the campaign roster',
  );
  expect(
    codes({
      unit,
      pilot: { ...pilot, unitRef: undefined },
      campaign: campaign(worn),
      authority: snapshot,
    }),
  ).toEqual(['warning:unit_damaged']);
});
