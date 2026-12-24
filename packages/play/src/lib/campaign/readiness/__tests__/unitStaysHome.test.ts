/**
 * A 'Mech MekHQ calls non-functional (Unit.java:1012-1031) stays home with a
 * sentence saying why, is not written off, and deploys again once repaired.
 */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IDestroyedComponent,
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { battleCondition } from '@/lib/campaign/battle/battleCondition';
import { selectSoloUnitReadiness } from '@/lib/campaign/battle/soloUnitReadiness';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { isBeyondRepair } from '@/lib/campaign/repair/beyondRepair';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { applyCompletedRepair } from '@/lib/campaign/repair/repairTicketLifecycle';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { whyUnitStaysHome } from '@/types/campaign/unitStaysHome';

import galahad from '../../../../../../../public/data/units/battlemechs/1-age-of-war/advanced/Galahad GLH-1D.json';
import { buildMissionReadinessProjection } from '../missionReadinessProjection';
import { selectUnitReadiness } from '../selectUnitReadiness';

const design = adaptUnitFromData(galahad as never);
const limits: IUnitMaxState = unitMaxStateFromAdapted('unit-1', design);
const whole = createInitialCombatState({
  unitId: 'unit-1',
  armorPerLocation: limits.maxArmorPerLocation,
  structurePerLocation: limits.maxStructurePerLocation,
  ammoPerBin: limits.maxAmmoPerBin,
});

const COCKPIT = "The cockpit is broken. Repair it before this 'Mech goes out.";
const HEAD = "The head is gone. Rebuild it before this 'Mech goes out.";
const ENGINE =
  "The engine has taken three hits. Repair it before this 'Mech goes out.";
const CENTER = "The center torso is gone, so this 'Mech cannot go out.";

function part(
  name: string,
  componentType: string,
  slots: readonly number[],
  location = 'center_torso',
): IDestroyedComponent {
  return {
    location,
    slot: slots[0] ?? 0,
    componentType,
    name,
    destroyedAt: 'match-1',
    hits: slots.map((slotIndex) => ({
      location,
      slotIndex,
      componentType: componentType as 'engine',
      componentName: name,
      effect: 'hit',
      destroyed: true,
    })),
  };
}
const broken = (
  ...destroyedComponents: IDestroyedComponent[]
): IUnitCombatState => ({ ...whole, destroyedComponents });
const headless: IUnitCombatState = {
  ...whole,
  destroyedLocations: ['head'],
  currentStructurePerLocation: {
    ...whole.currentStructurePerLocation,
    head: 0,
  },
};
const cockpit = broken(part('Cockpit', 'cockpit', [2], 'head'));

const unit: IRosterUnitProjection = {
  unitId: 'unit-1',
  unitName: 'Galahad',
  chassisVariant: 'GLH-1D',
  pilotId: 'pilot-1',
  readiness: 'Damaged',
};
const pilot = {
  pilotId: 'pilot-1',
  pilotName: 'Ari',
  status: CampaignPilotStatus.Active,
};

describe('whyUnitStaysHome', () => {
  it.each<[string, IUnitCombatState, string | undefined]>([
    ['a whole unit', whole, undefined],
    ['a broken cockpit', cockpit, COCKPIT],
    [
      'a cockpit an older record names',
      broken({
        location: 'unknown',
        slot: -1,
        componentType: 'unknown',
        name: 'Cockpit',
        destroyedAt: 'match-1',
      }),
      COCKPIT,
    ],
    ['a lost head', headless, HEAD],
    ['two engine hits', broken(part('Engine', 'engine', [0, 1])), undefined],
    ['three engine hits', broken(part('Engine', 'engine', [0, 1, 2])), ENGINE],
    [
      'a lost center torso',
      { ...whole, destroyedLocations: ['center_torso'] },
      CENTER,
    ],
    [
      'other damage',
      broken(part('Gyro', 'gyro', [3]), part('Sensors', 'sensor', [1], 'head')),
      undefined,
    ],
    [
      'a vehicle, which has no such rule here',
      {
        ...whole,
        currentStructurePerLocation: { Front: 3, Turret: 0 },
        destroyedLocations: ['Turret'],
      },
      undefined,
    ],
  ])('with %s', (_what, state, reason) => {
    const max =
      'Front' in state.currentStructurePerLocation ? undefined : limits;
    expect(whyUnitStaysHome(state, max)).toBe(reason);
  });

  it('counts the engine slots of a lost side torso', () => {
    const xl: IUnitMaxState = {
      ...limits,
      mountedParts: [0, 1, 2].map((slotIndex) => ({
        location: 'left_torso',
        slotIndex,
        slotCount: 1,
        componentType: 'engine' as const,
        componentName: 'Engine',
      })),
    };
    const lost = { ...whole, destroyedLocations: ['left_torso'] };
    expect(whyUnitStaysHome(lost, xl)).toBe(ENGINE);
    expect(whyUnitStaysHome(lost, limits)).toBeUndefined();
  });
});

describe.each([
  ['a broken cockpit', cockpit, COCKPIT],
  ['a lost head', headless, HEAD],
])('a unit with %s', (_what, state, reason) => {
  const campaign = {
    unitCombatStates: { 'unit-1': state },
    unitMaxStates: { 'unit-1': limits },
  };
  const blocker = { severity: 'blocker', message: reason };

  it('is damaged, can be repaired, and every launch check refuses it in words', () => {
    const readiness = selectUnitReadiness({ unit, pilot, campaign });
    expect(readiness).toMatchObject({
      readiness: 'Damaged',
      status: 'blocked',
      reasons: [blocker],
    });
    expect(isBeyondRepair(state, limits)).toBe(false);

    const mission = buildMissionReadinessProjection({
      campaignId: 'campaign-1',
      mission: undefined,
      units: [unit],
      pilots: [pilot as never],
      campaign,
      selectedRosterUnitIds: ['unit-1'],
    });
    expect(mission.canLaunch).toBe(false);
    expect(mission.unresolvedBlockers).toContainEqual(
      expect.objectContaining(blocker),
    );

    const solo = selectSoloUnitReadiness({
      unit,
      campaign,
      authority: { kind: 'snapshot' },
    });
    expect(
      solo.reasons.find(({ code }) => code === 'unit_stays_home')?.message,
    ).toBe(reason);

    expect(() =>
      battleCondition(design, { name: 'Galahad', state, pilotWounds: 0 }),
    ).toThrow(`Galahad cannot deploy. ${reason}`);
  });

  it('deploys again once the repair is done, with no further step', () => {
    let repaired = state;
    for (const ticket of buildTicketsFromUnitState({
      state,
      maxState: limits,
      matchId: 'match-1',
      createdAt: '3025-01-01T00:00:00.000Z',
    })) {
      repaired = applyCompletedRepair(
        repaired,
        ticket,
        limits,
        '3025-01-02T00:00:00.000Z',
      );
    }
    expect(whyUnitStaysHome(repaired, limits)).toBeUndefined();
    expect(
      selectUnitReadiness({
        unit,
        pilot,
        campaign: { ...campaign, unitCombatStates: { 'unit-1': repaired } },
      }),
    ).toMatchObject({ readiness: 'Ready', status: 'eligible' });
  });
});
