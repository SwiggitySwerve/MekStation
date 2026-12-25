/**
 * The commander, the force rules, the healing waiting period and the award
 * switches, through the live campaign store, its day step and its screens.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CampaignOptionsPanel } from '@/components/campaign/command/CampaignOptionsPanel';
import { ServicePanel } from '@/components/campaign/personnel/ServicePanel';
import { holdsCommand } from '@/lib/campaign/personnel/statusRules';
import { ForceTree } from '@/pages-modules/gameplay/campaigns/ForceTree';
import {
  addForce,
  moveUnitToForce,
  setForceCommander,
} from '@/stores/campaign/campaignForceActions';
import { changeCampaignOption } from '@/stores/campaign/campaignOptionActions';
import {
  nameCommander,
  removeCommander,
  setLeave,
} from '@/stores/campaign/campaignPersonnelActions';
import { loadCampaignPresetFile } from '@/stores/campaign/campaignPresetFile';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { activeAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { campaignOptionSections } from '@/types/campaign/options/workingOptions';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => ({
      techBase: id.startsWith('clan') ? 'CLAN' : 'INNER_SPHERE',
    }),
  }),
}));

// A check that heals nothing when a test asks for one; else the real check.
const mockCheckDays: { record?: () => void } = {};
jest.mock('@/lib/campaign/medical/performMedicalCheck', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/medical/performMedicalCheck',
  );
  return {
    performMedicalCheck: (input: unknown) => {
      if (!mockCheckDays.record) return actual.performMedicalCheck(input);
      mockCheckDays.record();
      return { healingDaysReduced: 0 };
    },
  };
});

const live = (): ICampaign => campaignStore().getState().campaign!;
const roster = () => useCampaignRosterStore.getState();
const person = (id: string) =>
  roster().pilots.find((entry) => entry.pilotId === id)!;
const commanders = () =>
  roster()
    .pilots.filter((entry) => entry.isCommander)
    .map((entry) => entry.pilotId);

function entry(
  pilotId: string,
  patch: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: live().currentDate,
    ...patch,
  };
}

function setOptions(patch: Partial<ICampaign['options']>): void {
  campaignStore()
    .getState()
    .updateCampaign({ options: { ...live().options, ...patch } });
}

async function days(count: number): Promise<void> {
  for (let day = 0; day < count; day += 1)
    expect(await campaignStore().getState().advanceDay()).not.toBeNull();
}

beforeEach(() => {
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ vaultLoaded: true });
  const id = campaignStore().getState().createCampaign('Rules', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
});

afterEach(() => {
  delete mockCheckDays.record;
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

describe('the commander', () => {
  beforeEach(() => {
    useCampaignRosterStore.setState({
      pilots: [
        entry('ari'),
        entry('bo'),
        entry('hurt', { status: CampaignPilotStatus.Wounded }),
      ],
    });
  });

  it('is one person on active duty, moved by naming another', () => {
    expect(nameCommander('hurt')).toEqual({
      applied: false,
      reason: 'Only someone on active duty can be the commander.',
    });
    expect(nameCommander('ari')).toEqual({ applied: true });
    expect(nameCommander('bo')).toEqual({ applied: true });
    expect(commanders()).toEqual(['bo']);
    expect(removeCommander('ari').applied).toBe(false);
    expect(removeCommander('bo')).toEqual({ applied: true });
    expect(commanders()).toEqual([]);
  });

  it('is not named by a co-op guest', () => {
    campaignStore()
      .getState()
      .updateCampaign({ coopSession: createGuestCoopSession('s', 'ROOM') });
    expect(nameCommander('ari').applied).toBe(false);
    expect(commanders()).toEqual([]);
  });

  it.each([
    [CampaignPilotStatus.KIA],
    [CampaignPilotStatus.MIA],
    [CampaignPilotStatus.Retired],
    [CampaignPilotStatus.Deserted],
  ])('holds no title while %s', (status) => {
    expect(holdsCommand(entry('x', { isCommander: true, status }))).toBe(false);
  });

  it('is still the commander after a reload', async () => {
    nameCommander('bo');
    const saved = window.localStorage.getItem('campaign-roster-store')!;
    useCampaignRosterStore.getState().reset();
    window.localStorage.setItem('campaign-roster-store', saved);
    await useCampaignRosterStore.persist.rehydrate();
    expect(commanders()).toEqual(['bo']);
  });

  it('is named and removed from the Service tab', () => {
    render(<ServicePanel pilotId="ari" />);
    fireEvent.click(screen.getByRole('button', { name: 'Name Commander' }));
    expect(commanders()).toEqual(['ari']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Commander' }));
    expect(commanders()).toEqual([]);
  });

  it('sends someone on leave and calls them back from the Service tab', () => {
    setOptions({ useFatigue: true });
    render(<ServicePanel pilotId="ari" />);
    fireEvent.click(screen.getByRole('button', { name: 'Send on Leave' }));
    expect(person('ari').status).toBe(CampaignPilotStatus.OnLeave);
    // Leave can be ended after fatigue has been turned off.
    act(() => setOptions({ useFatigue: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Recall from Leave' }));
    expect(person('ari').status).toBe(CampaignPilotStatus.Active);
    // Somebody a battle wounded before their leave comes back to the sick bay.
    roster().applyPilotPatches(
      new Map([
        [
          'bo',
          { status: CampaignPilotStatus.OnLeave, wounds: 1, recoveryTime: 7 },
        ],
      ]),
    );
    expect(setLeave('bo', false)).toEqual({ applied: true });
    expect(person('bo').status).toBe(CampaignPilotStatus.Wounded);
    expect(
      screen.queryByRole('button', { name: 'Send on Leave' }),
    ).not.toBeInTheDocument();
  });

  it('gives no leave to the hurt, or to someone in an unfinished battle', () => {
    expect(setLeave('ari', true).reason).toBe('Fatigue is off.');
    setOptions({ useFatigue: true });
    expect(setLeave('hurt', true).reason).toBe(
      'Only someone on active duty can go on leave.',
    );
    roster().applyPilotPatches(new Map([['ari', { assignedUnitId: 'u1' }]]));
    campaignStore()
      .getState()
      .updateCampaign({
        battleUnitManifests: {
          match: { units: { one: { rosterUnitId: 'u1' } } },
        } as never,
      });
    expect(setLeave('ari', true).reason).toBe(
      'They are in a battle that is not finished.',
    );
    expect(setLeave('bo', false).reason).toBe('They are not on leave.');
    expect(person('ari').status).toBe(CampaignPilotStatus.Active);
  });

  it.each([
    [true, CampaignPilotStatus.Active],
    [false, CampaignPilotStatus.Retired],
  ])('with immunity %s is %s after turnover', async (immune, status) => {
    nameCommander('ari');
    expect(
      changeCampaignOption('turnoverCommanderImmune', immune).applied,
    ).toBe(true);
    // Nobody can roll this, so everyone checked leaves.
    setOptions({
      useTurnover: true,
      turnoverCheckFrequency: 'monthly',
      turnoverFixedTargetNumber: 40,
    });
    campaignStore()
      .getState()
      .updateCampaign({ currentDate: new Date('3025-01-28T00:00:00Z') });
    await days(7);
    expect(person('bo').status).not.toBe(CampaignPilotStatus.Active);
    expect(person('ari').status === CampaignPilotStatus.Active).toBe(
      status === CampaignPilotStatus.Active,
    );
  });
});

describe('force rules', () => {
  const unit = (unitId: string, unitRef: string): IRosterUnitProjection => ({
    unitId,
    unitRef,
    unitName: unitId,
    chassisVariant: unitRef,
    readiness: 'Ready',
  });
  const UNITS = [
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => unit(id, 'atlas-as7-d')),
    unit('wolf', 'clan-timber-wolf'),
  ];
  let lance: string;

  beforeEach(async () => {
    useCampaignRosterStore.setState({ units: UNITS });
    await addForce('Alpha');
    lance = [...live().forces.values()].find((f) => f.name === 'Alpha')!.id;
  });

  const held = () => live().forces.get(lance)!.unitIds;
  async function fill(...ids: string[]) {
    const refusals: (string | null)[] = [];
    for (const id of ids) refusals.push(await moveUnitToForce(id, lance));
    return refusals;
  }

  it('only warns while the rules are not enforced', async () => {
    changeCampaignOption('allowMixedFormations', false);
    expect(await fill('a', 'b', 'c', 'd', 'wolf')).toEqual(Array(5).fill(null));
    render(
      <ForceTree
        campaign={live()}
        root={live().forces.get(live().rootForceId)!}
      />,
    );
    expect(
      screen.getByText('Alpha: 5 units, and a lance holds at most 4.'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Alpha: a lance may not mix Inner Sphere and Clan technology.',
      ),
    ).toBeInTheDocument();
  });

  it('refuses a unit that breaks them, and keeps a lance that already does', async () => {
    await fill('a', 'b', 'c', 'd', 'e');
    changeCampaignOption('enforceFormationRules', true);
    expect(held()).toHaveLength(5);
    expect(await moveUnitToForce('f', lance)).toBe(
      'Alpha: 6 units, and a lance holds at most 4.',
    );
    // A unit already there is no new one, and any unit may leave.
    expect(await moveUnitToForce('e', lance)).toBeNull();
    expect(await moveUnitToForce('e', live().rootForceId)).toBeNull();
    expect(held()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('refuses mixed technology only while it is not allowed', async () => {
    changeCampaignOption('enforceFormationRules', true);
    changeCampaignOption('allowMixedFormations', false);
    expect(await fill('a', 'wolf')).toEqual([
      null,
      'Alpha: a lance may not mix Inner Sphere and Clan technology.',
    ]);
    changeCampaignOption('allowMixedFormations', true);
    expect(await fill('wolf')).toEqual([null]);
  });

  it.each([
    [CampaignType.CLAN, 5, 'star'],
    [CampaignType.COMSTAR, 6, 'Level II'],
  ])('lets a %s formation hold %i', async (campaignType, size, name) => {
    campaignStore().getState().updateCampaign({ campaignType });
    changeCampaignOption('enforceFormationRules', true);
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(await fill(...ids.slice(0, size))).toEqual(Array(size).fill(null));
    const extra = size === 6 ? 'wolf' : 'f';
    expect(await moveUnitToForce(extra, lance)).toBe(
      `Alpha: ${size + 1} units, and a ${name} holds at most ${size}.`,
    );
  });
});

describe('a chosen force commander who goes missing', () => {
  let lance: string;
  const chosen = () => live().forces.get(lance)!.commanderId;
  const saved = () =>
    campaignStore().getState().getForcesStore()!.getState().getForce(lance)!
      .commanderId;
  const patch = (status: CampaignPilotStatus) =>
    roster().applyPilotPatches(new Map([['bo', { status }]]));

  beforeEach(async () => {
    useCampaignRosterStore.setState({
      pilots: [
        entry('ari', { rankIndex: 1, assignedUnitId: 'a' }),
        entry('bo', { assignedUnitId: 'b' }),
      ],
      units: ['a', 'b'].map((unitId) => ({
        unitId,
        unitName: unitId,
        chassisVariant: unitId,
        readiness: 'Ready' as const,
        pilotId: unitId === 'a' ? 'ari' : 'bo',
      })),
    });
    await addForce('Alpha');
    lance = [...live().forces.values()].find((f) => f.name === 'Alpha')!.id;
    await moveUnitToForce('a', lance);
    await moveUnitToForce('b', lance);
    expect(await setForceCommander(lance, 'bo')).toBeNull();
  });

  it('is forgotten at once, so returning does not give the command back', () => {
    patch(CampaignPilotStatus.MIA);
    patch(CampaignPilotStatus.Active);
    expect([chosen(), saved()]).toEqual([undefined, undefined]);
  });

  it('is forgotten by the day step', async () => {
    // Written past the store's actions, so only the day can notice.
    useCampaignRosterStore.setState({
      pilots: [
        person('ari'),
        { ...person('bo'), status: CampaignPilotStatus.MIA },
      ],
    });
    await days(1);
    expect([chosen(), saved()]).toEqual([undefined, undefined]);
  });

  it('is forgotten when they change seats out of the force', () => {
    roster().unassignPilot('bo');
    roster().assignPilot('b', 'bo');
    expect(chosen()).toBeUndefined();
  });
});

describe('healing waiting period', () => {
  const DOCTOR = () =>
    entry('doc', { primaryRole: CampaignPersonnelRole.DOCTOR });
  const PATIENT = () =>
    entry('ann', {
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 60,
      injuries: [
        {
          id: 'i1',
          type: 'Broken Leg',
          location: 'Left Leg',
          severity: 1,
          daysToHeal: 60,
          permanent: false,
          acquired: live().currentDate,
        },
      ],
    });

  /** The days, counted from the injury, on which a doctor made a check. */
  async function checkDays(count: number, injured: number): Promise<number[]> {
    const seen: number[] = [];
    mockCheckDays.record = () =>
      seen.push(
        Math.round((live().currentDate.getTime() - injured) / 86_400_000),
      );
    await days(count);
    return seen;
  }

  beforeEach(() => {
    useCampaignRosterStore.setState({ pilots: [DOCTOR(), PATIENT()] });
  });

  it('checks every day at 1', async () => {
    expect(changeCampaignOption('healingWaitingPeriod', 1).applied).toBe(true);
    const seen = await checkDays(4, live().currentDate.getTime());
    expect(seen).toHaveLength(4);
    expect(new Set(seen).size).toBe(4);
  });

  it('checks every third day at 3, over a reload too, and rests between', async () => {
    changeCampaignOption('healingWaitingPeriod', 3);
    const injured = live().currentDate.getTime();
    const first = await checkDays(4, injured);
    const saved = window.localStorage.getItem('campaign-roster-store')!;
    useCampaignRosterStore.setState({ pilots: [] });
    window.localStorage.setItem('campaign-roster-store', saved);
    await useCampaignRosterStore.persist.rehydrate();
    const all = [...first, ...(await checkDays(6, injured))];
    expect(all).toHaveLength(3);
    expect([all[1] - all[0], all[2] - all[1]]).toEqual([3, 3]);
    // The day of the injury and nine after it; ten days of rest.
    expect(person('ann').recoveryTime).toBe(50);
  });
});

describe('the options page', () => {
  function Page(): React.ReactElement {
    const campaign = useStore(campaignStore(), (state) => state.campaign);
    return (
      <CampaignOptionsPanel
        options={campaign!.options}
        onChange={(id, value) => changeCampaignOption(id, value)}
      />
    );
  }
  const shown = () =>
    campaignOptionSections(live().options).flatMap((s) => s.fields);
  /** A section has nothing on the page until it is opened. */
  const open = (...titles: string[]) => {
    const jump = screen.getByLabelText('Go To Section');
    for (const title of titles)
      fireEvent.change(jump, { target: { value: title } });
  };

  it('offers the new options, each while it does something', () => {
    setOptions({ useTurnover: false });
    render(<Page />);
    open('Healing', 'Force Organization', 'Personnel', 'Awards');
    for (const label of [
      'Healing Waiting Period',
      'Units Per Lance',
      'Allow Mixed Formations',
      'Enforce Formation Rules',
    ])
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    expect(screen.getByLabelText('Commander Never Leaves')).toBeDisabled();
    expect(screen.getByLabelText('Kill Awards')).toBeDisabled();
    act(() => {
      changeCampaignOption('useTurnover', true);
      changeCampaignOption('automaticAwards', true);
    });
    expect(screen.getByLabelText('Commander Never Leaves')).toBeEnabled();
    expect(
      shown().filter((field) => field.id.startsWith('autoAwardConfig-')),
    ).toHaveLength(11);
  });

  it('gives every award category until one is switched off', () => {
    changeCampaignOption('automaticAwards', true);
    expect(live().options.autoAwardConfig).toBeUndefined();
    render(<Page />);
    open('Awards');
    const kills = screen.getByLabelText('Kill Awards');
    expect(kills).toBeChecked();
    fireEvent.click(kills);
    const categories = activeAutoAwardConfig(live().options)!.enabledCategories;
    expect(categories.kill).toBe(false);
    expect(Object.values(categories).filter(Boolean)).toHaveLength(10);
  });

  it('reads the award switches from a preset file', () => {
    changeCampaignOption('automaticAwards', true);
    const autoAwardConfig = { enabledCategories: { rank: false } };
    expect(loadCampaignPresetFile(JSON.stringify({ autoAwardConfig }))).toEqual(
      { applied: true },
    );
    expect(
      activeAutoAwardConfig(live().options)!.enabledCategories,
    ).toMatchObject({ rank: false, kill: true });
  });

  it('changes nothing in a campaign from before these options', () => {
    const {
      healingWaitingPeriod: _wait,
      turnoverCommanderImmune: _immune,
      enforceFormationRules: _enforce,
      allowMixedFormations: _mixed,
      ...old
    } = live().options;
    campaignStore()
      .getState()
      .updateCampaign({ options: old as ICampaign['options'] });
    const value = (id: string) =>
      campaignOptionSections({
        ...old,
        useTurnover: true,
      } as ICampaign['options'])
        .flatMap((s) => s.fields)
        .find((field) => field.id === id)!.value;
    expect(value('healingWaitingPeriod')).toBe(1);
    expect(value('turnoverCommanderImmune')).toBe(false);
    expect(value('enforceFormationRules')).toBe(false);
    expect(value('allowMixedFormations')).toBe(true);
  });
});
