/**
 * Security forces and wounded prisoners through the real store and screens:
 * the Force Type picker, what a security force guards and is spared, and the
 * two places a wounded prisoner takes until the wounds heal.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { useStore } from 'zustand';

import type { ReadinessCampaignFacts } from '@/lib/campaign/readiness/selectUnitReadiness';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPrisoner } from '@/types/campaign/Prisoner';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { PrisonersCard } from '@/components/campaign/personnel/PrisonersCard';
import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import { serializeCampaign as serializeBody } from '@/lib/campaign/persistence/serializeCampaign';
import { prisonerCapacity } from '@/lib/campaign/prisoners/capacity';
import { capturePrisoners } from '@/lib/campaign/prisoners/capture';
import { openPrisonerDecision } from '@/lib/campaign/prisoners/decisions';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { getCombatTeamsForContract } from '@/lib/campaign/processors/scenarioGenerationProcessor';
import { selectUnitReadiness } from '@/lib/campaign/readiness/selectUnitReadiness';
import { loadStarMap } from '@/lib/starmap/starMap';
import { ForceRolePicker } from '@/pages-modules/gameplay/campaigns/ForceRolePicker';
import { ForceRole } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { type IContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  PilotFinalStatus,
  UnitFinalStatus,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { usePilotStore } from '../../usePilotStore';
import { campaignDayStores } from '../campaignDayStores';
import { assignForceType } from '../campaignForceActions';
import { assignForceRole } from '../contractBattleActions';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { useCampaignStore as campaignStore } from '../useCampaignStore';
import { bothSaves } from './bothSaves.test-helpers';
import { held as heldPrisoners } from './heldPrisoners.test-helpers';
import { signBorderRaid } from './signedContract.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

beforeAll(loadStarMap);

const CONTRACT = 'contract-1';
const state = () => campaignStore().getState();
const campaign = () => state().campaign!;
const roster = () => useCampaignRosterStore.getState();
const rootId = () => campaign().rootForceId;
const root = () => campaign().forces.get(rootId())!;
const capacity = () => prisonerCapacity(campaign(), roster());

const unit = (
  unitId: string,
  over: Partial<IRosterUnitProjection> = {},
): IRosterUnitProjection => ({
  unitId,
  unitName: unitId,
  chassisVariant: unitId,
  readiness: 'Ready',
  ...over,
});

/** A new campaign under contract whose root force holds these units. */
function sign(units: readonly IRosterUnitProjection[]): void {
  signBorderRaid({
    seed: 7,
    start: new Date('3025-01-01T00:00:00.000Z'),
    end: '3025-12-01T00:00:00.000Z',
    payments: [0, 0, 0],
    unitIds: units.map(({ unitId }) => unitId),
    options: {
      useRandomEvents: false,
      useContractEvents: false,
      payForSalaries: false,
      payForMaintenance: false,
      useRoleBasedSalaries: false,
      useTurnover: false,
    },
    beforeAccept: () => useCampaignRosterStore.setState({ units: [...units] }),
  });
}

const soldier = (
  pilotId: string,
  primaryRole: CampaignPersonnelRole,
): ICampaignRosterEntry => ({
  ...recruitRosterEntry(
    {
      id: pilotId,
      name: pilotId,
      role: primaryRole,
      skills: {},
      experienceLevel: MarketExperienceLevel.REGULAR,
    },
    campaign().currentDate,
  ),
  pilotId,
});

/** Whole and wounded prisoners of one list need ids of their own. */
const held = (count: number, over: Partial<IPrisoner> = {}) =>
  heldPrisoners(count, over, `prisoner-${over.wounds ?? 0}`);

beforeEach(() => {
  jest.useFakeTimers();
  registerBuiltinProcessors(campaignDayStores);
  usePilotStore.setState({ vaultLoaded: true });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('security forces', () => {
  it('raise capacity by 5 percent a fit guarding unit, up to 25', async () => {
    sign([unit('mech'), unit('tank', { unitRef: 'vehicles:scorpion' })]);
    expect(capacity().total).toBe(100);
    expect(await assignForceType(rootId(), ForceRole.SECURITY)).toBeNull();
    expect(capacity()).toMatchObject({ securityPercent: 10, total: 110 });

    sign([
      unit('wreck', { readiness: 'Destroyed' }),
      unit('hurt', { readiness: 'Damaged' }),
      unit('fighter', { unitRef: 'aerospace:stuka' }),
      unit('foot', { unitRef: 'infantry:foot-platoon' }),
      unit('suits', { unitRef: 'battlearmor:elemental' }),
      unit('mech'),
    ]);
    await assignForceType(rootId(), ForceRole.SECURITY);
    expect(capacity().total).toBe(105);

    sign(Array.from({ length: 8 }, (_, index) => unit(`mech-${index}`)));
    await assignForceType(rootId(), ForceRole.SECURITY);
    expect(capacity()).toMatchObject({ securityPercent: 25, total: 125 });
    state().updateCampaign({ prisonerCustody: { capacityPercent: 80 } });
    expect(capacity().total).toBe(100);
  });

  it('count the living troopers of its infantry one by one, each once', async () => {
    sign([
      unit('foot', { unitRef: 'infantry:foot-platoon', pilotId: 'leader' }),
      unit('suits', { unitRef: 'battlearmor:elemental', pilotId: 'sergeant' }),
    ]);
    roster().addPilot(soldier('leader', CampaignPersonnelRole.SOLDIER));
    roster().addPilot(soldier('sergeant', CampaignPersonnelRole.BATTLE_ARMOUR));
    const limits = (
      unitId: string,
      structure: Record<string, number>,
    ): IUnitMaxState => ({
      unitId,
      maxArmorPerLocation: {},
      maxStructurePerLocation: structure,
      maxAmmoPerBin: {},
    });
    const squad = { trooper_1: 1, trooper_2: 1, trooper_3: 1, trooper_4: 1 };
    await state().updateCampaign({
      unitMaxStates: {
        foot: limits('foot', { platoon: 28 }),
        suits: limits('suits', squad),
      },
      unitCombatStates: {
        foot: createInitialCombatState({
          unitId: 'foot',
          armorPerLocation: {},
          structurePerLocation: { platoon: 21 },
        }),
        suits: createInitialCombatState({
          unitId: 'suits',
          armorPerLocation: {},
          structurePerLocation: { ...squad, trooper_2: 0 },
        }),
      },
    });
    // Outside a security force only the two named people count.
    expect(capacity()).toMatchObject({ soldiers: 1, battleArmour: 1 });
    await assignForceType(rootId(), ForceRole.SECURITY);
    expect(capacity()).toMatchObject({
      soldiers: 21,
      battleArmour: 3,
      securityPercent: 0,
      total: 100 + 21 * 5 + 3 * 20,
    });
  });

  it('keep their units out of battle on every path that asks readiness', async () => {
    sign([unit('mech')]);
    const reasons = (forces: ReadinessCampaignFacts['forces']) =>
      selectUnitReadiness({ unit: unit('mech'), campaign: { forces } }).reasons;
    expect(reasons(campaign().forces).map(({ code }) => code)).not.toContain(
      'guard_duty',
    );
    await assignForceType(rootId(), ForceRole.SECURITY);
    // The browser holds a map, the Solo desk and co-op the saved pairs.
    for (const forces of [campaign().forces, serializeBody(campaign()).forces])
      expect(reasons(forces)).toContainEqual(
        expect.objectContaining({ code: 'guard_duty', severity: 'blocker' }),
      );
  });

  it('have no contract role and are not met by the enemy', async () => {
    sign([unit('mech')]);
    assignForceRole(rootId(), CombatRole.PATROL);
    const teams = () =>
      getCombatTeamsForContract(
        campaign(),
        campaign().missions.get(CONTRACT) as IContract,
      );
    expect(teams()).toHaveLength(1);
    await assignForceType(rootId(), ForceRole.SECURITY);
    expect(teams()).toEqual([]);
    expect(assignForceRole(rootId(), CombatRole.PATROL)).toMatchObject({
      applied: false,
    });
    await assignForceType(rootId(), ForceRole.STANDARD);
    expect(teams()).toHaveLength(1);
  });

  it('cannot take over a force with a battle waiting', async () => {
    sign([unit('mech')]);
    assignForceRole(rootId(), CombatRole.PATROL);
    const waiting = () => openBattles(campaign().missions.get(CONTRACT));
    for (let day = 0; day < 28 && !waiting().length; day += 1)
      state().advanceDay();
    expect(waiting()).toHaveLength(1);
    expect(await assignForceType(rootId(), ForceRole.SECURITY)).toBe(
      'This force has a battle waiting. Fight or decline it first.',
    );
    expect(root().forceType).toBe(ForceRole.STANDARD);
  });

  it('are set by the host alone, and survive both saves', async () => {
    sign([unit('mech')]);
    await assignForceType(rootId(), ForceRole.SECURITY);
    for (const loaded of bothSaves(campaign()))
      expect(loaded.forces.get(rootId())!.forceType).toBe(ForceRole.SECURITY);
    state().updateCampaign({
      coopSession: { mode: 'guest' } as never,
    });
    expect(await assignForceType(rootId(), ForceRole.STANDARD)).toBe(
      'Only the host can change this.',
    );
  });

  it('are chosen on the Forces page, and named on the prisoners card', async () => {
    sign([unit('mech')]);
    state().updateCampaign({ prisoners: held(1) });
    function Screens(): React.ReactElement {
      const current = useStore(campaignStore(), (one) => one.campaign)!;
      return (
        <>
          <ForceRolePicker
            campaign={current}
            force={current.forces.get(current.rootForceId)!}
          />
          <PrisonersCard campaign={current} />
        </>
      );
    }
    render(<Screens />);
    const picker = () => screen.getByTestId(`force-type-${rootId()}`);
    await act(async () => {
      fireEvent.change(picker(), { target: { value: ForceRole.SECURITY } });
    });
    expect(root().forceType).toBe(ForceRole.SECURITY);
    expect(screen.queryByTestId(`force-role-${rootId()}`)).toBeNull();
    expect(screen.getByText('Held / Capacity: 1 / 105')).toBeInTheDocument();
    expect(screen.getByTestId('prisoners-card')).toHaveTextContent(
      'Security Forces +5%',
    );
    await act(async () => {
      fireEvent.change(picker(), { target: { value: ForceRole.STANDARD } });
    });
    expect(screen.getByTestId(`force-role-${rootId()}`)).toBeInTheDocument();
  });
});

describe('wounded prisoners', () => {
  const captured = (wounds: number) =>
    capturePrisoners(
      campaign(),
      {
        matchId: 'match-1',
        contractId: CONTRACT,
        report: { log: [] },
        unitDeltas: [
          {
            unitId: 'enemy-1',
            side: GameSide.Opponent,
            destroyed: true,
            finalStatus: UnitFinalStatus.Destroyed,
            pilotState: {
              conscious: true,
              wounds,
              killed: false,
              finalStatus: PilotFinalStatus.Wounded,
            },
          },
        ],
      } as unknown as ICombatOutcome,
      true,
    ).prisoners!;

  it('keep the wounds they were taken with', () => {
    sign([]);
    expect(captured(2)[0].wounds).toBe(2);
    expect(captured(0)[0]).not.toHaveProperty('wounds');
  });

  it('take two places until the last wound heals, a week each', () => {
    sign([]);
    // 60 whole and 30 with two wounds take 120 places of 100.
    state().updateCampaign({
      prisoners: [...held(60), ...held(30, { wounds: 2 })],
      prisonerCustody: {
        decision: {
          kind: 'overflow',
          openedOn: '3025-01-01',
          freeIds: ['prisoner-0-0'],
          executeIds: ['prisoner-0-0'],
        },
      },
    });
    const on = (date: string) =>
      state().updateCampaign({ currentDate: new Date(date) });
    const stillOpen = () => openPrisonerDecision(campaign(), roster());
    expect(stillOpen()).toBeDefined();
    on('3025-01-14T00:00:00.000Z');
    expect(stillOpen()).toBeDefined();
    on('3025-01-15T00:00:00.000Z');
    expect(stillOpen()).toBeUndefined();
  });

  it('are shown on the card, counted twice, and kept through both saves', () => {
    sign([]);
    state().updateCampaign({ prisoners: held(1, { wounds: 3 }) });
    for (const loaded of bothSaves(campaign()))
      expect(loaded.prisoners![0].wounds).toBe(3);
    render(<PrisonersCard campaign={campaign()} />);
    expect(
      screen.getByText('Places Used / Capacity: 2 / 100'),
    ).toBeInTheDocument();
    expect(screen.getByText('Wounds 3, takes 2 places')).toBeInTheDocument();
  });
});
