/** The Forces page's controls, on the real campaign and roster stores. */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICoopSession } from '@/types/campaign/CoopSession';

import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import { AddForce } from '../AddForce';
import { ForceTree } from '../ForceTree';

const UNITS = ['Atlas', 'Marauder'].map((unitName) => ({
  unitId: `unit-${unitName.toLowerCase()}`,
  unitName,
  chassisVariant: unitName,
  readiness: 'Ready' as const,
}));

function Page() {
  const campaign = useStore(getCampaignStore(), (state) => state.campaign);
  return (
    campaign && (
      <>
        <ForceTree
          campaign={campaign}
          root={campaign.forces.get(campaign.rootForceId)!}
        />
        <AddForce campaign={campaign} />
      </>
    )
  );
}

function open(
  coopSession?: ICoopSession,
  change?: (base: ICampaign) => Partial<ICampaign>,
): string {
  const store = getCampaignStore();
  const id = store.getState().createCampaign('Two Forces', 'mercenary');
  const base = store.getState().campaign!;
  const root = base.forces.get(base.rootForceId)!;
  store.getState().switchCampaign({
    ...base,
    coopSession,
    forces: new Map([
      [root.id, { ...root, unitIds: UNITS.map(({ unitId }) => unitId) }],
    ]),
    ...change?.(base),
  });
  useCampaignRosterStore.setState({ campaignId: id, units: UNITS });
  render(<Page />);
  return root.id;
}

/** Unit names by force name, as the campaign's saved copy holds them. */
function saved(): Record<string, string[]> {
  act(() => {
    void getCampaignStore().getState().saveCampaign();
  });
  const { forces } = getCampaignStore().getState().campaign!;
  return Object.fromEntries(
    Array.from(forces.values()).map((force) => [force.name, force.unitIds]),
  );
}

async function addForce(name: string): Promise<void> {
  fireEvent.change(screen.getByLabelText('New Force Name'), {
    target: { value: name },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add Force' }));
  });
}

async function move(unit: string, force: string): Promise<void> {
  const select = screen.getByLabelText(
    new RegExp(`^Move ${unit}\\b.* To Force$`),
  );
  const option = within(select).getByRole<HTMLOptionElement>('option', {
    name: force,
  });
  await act(async () => {
    fireEvent.change(select, { target: { value: option.value } });
  });
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
});
afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  jest.restoreAllMocks();
});

it('makes a force and moves a unit into it and back', async () => {
  const rootId = open();
  await addForce('Second Lance');
  expect(screen.getByLabelText('New Force Name')).toHaveValue('');

  await move('Marauder', 'Second Lance');
  expect(saved()).toEqual({
    'Two Forces': ['unit-atlas'],
    'Second Lance': ['unit-marauder'],
  });
  const added = Array.from(
    getCampaignStore().getState().campaign!.forces.values(),
  ).find((force) => force.name === 'Second Lance')!;
  expect(added.parentForceId).toBe(rootId);
  expect(
    getCampaignStore().getState().campaign!.forces.get(rootId)!.subForceIds,
  ).toEqual([added.id]);

  await move('Marauder', 'Two Forces');
  expect(saved()).toEqual({
    'Two Forces': ['unit-atlas', 'unit-marauder'],
    'Second Lance': [],
  });
});

it('says beside the unit why it was not moved', async () => {
  open(createHostCoopSession('ABC234', 'match-1'));
  const save = jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockResolvedValue({ status: 'saved' } as never);
  await addForce('Second Lance');
  save.mockResolvedValue({ status: 'error', errorMessage: 'offline' });
  await move('Marauder', 'Second Lance');
  const line = screen.getByText('Marauder').closest('li')!;
  await waitFor(() =>
    expect(within(line).getByRole('alert')).toHaveTextContent('was not saved'),
  );
  expect(saved()['Second Lance']).toEqual([]);
});

it('refuses a second force with the same name', async () => {
  open();
  await addForce('Second Lance');
  await addForce('second lance');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Another force already has this name.',
  );
  expect(Object.keys(saved())).toHaveLength(2);
});

it('puts the forces back when a co-op save is refused', async () => {
  open(createHostCoopSession('ABC234', 'match-1'));
  jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockResolvedValue({ status: 'error', errorMessage: 'offline' });
  await addForce('Second Lance');
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('was not saved'),
  );
  expect(Object.keys(saved())).toEqual(['Two Forces']);
});

it('offers a guest nothing to change', () => {
  open(createGuestCoopSession('match-1', 'ABC234'));
  expect(screen.queryByLabelText('New Force Name')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  // They still read which units a force has.
  expect(
    within(screen.getByRole('list', { name: 'Units Of Two Forces' })).getByText(
      'Marauder',
    ),
  ).toBeInTheDocument();
});

async function pick(testId: string, label: string): Promise<void> {
  const select = screen.getByTestId(testId);
  const option = within(select).getByRole<HTMLOptionElement>('option', {
    name: label,
  });
  await act(async () => {
    fireEvent.change(select, { target: { value: option.value } });
  });
}

const forceNamed = (name: string) =>
  Array.from(getCampaignStore().getState().campaign!.forces.values()).find(
    (force) => force.name === name,
  )!;

it('makes a company, puts a lance in it and names its commander', async () => {
  const rootId = open();
  useCampaignRosterStore.setState({
    units: UNITS.map((unit) => ({ ...unit, pilotId: `p-${unit.unitName}` })),
    pilots: UNITS.map(
      ({ unitName }, rankIndex) =>
        ({
          pilotId: `p-${unitName}`,
          pilotName: `${unitName} Pilot`,
          rankIndex: 0,
          status: 'Active',
          primaryRole: 'Pilot',
          experienceLevel: rankIndex === 0 ? 'elite' : 'green',
        }) as never,
    ),
  });
  jest
    .spyOn(usePilotStore.getState(), 'loadPilots')
    .mockResolvedValue(undefined);
  await act(async () => {
    fireEvent.change(screen.getByLabelText('New Force Name'), {
      target: { value: 'First Company' },
    });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add Company' }));
  });
  await addForce('Second Lance');
  const company = forceNamed('First Company');
  const lance = forceNamed('Second Lance');
  expect(company.parentForceId).toBe(rootId);
  // A company takes no unit.
  expect(
    within(screen.getByLabelText(/^Move Atlas\b/)).queryByRole('option', {
      name: 'First Company',
    }),
  ).toBeNull();

  await pick(`force-parent-${lance.id}`, 'First Company');
  expect(forceNamed('Second Lance').parentForceId).toBe(company.id);

  // The settings are folded; their line says what they are.
  const settings = screen.getByTestId(`force-settings-${rootId}`);
  expect(settings).not.toHaveAttribute('open');
  expect(settings.querySelector('summary')).toHaveTextContent(
    /Commander: Atlas Pilot.*Type: Standard/,
  );
  await pick(`force-commander-${rootId}`, 'Marauder Pilot');
  expect(settings.querySelector('summary')).toHaveTextContent(
    'Commander: Marauder Pilot',
  );
  expect(forceNamed('Two Forces').commanderId).toBe('p-Marauder');
  // The chosen commander leaves with their unit.
  await move('Marauder', 'Second Lance');
  expect(forceNamed('Two Forces').commanderId).toBeUndefined();
});

it('tells two units of one name apart by their pilots', () => {
  open();
  act(() =>
    useCampaignRosterStore.setState({
      units: UNITS.map((unit, i) => ({
        ...unit,
        unitName: 'Atlas',
        pilotId: ['p-1', undefined][i],
      })),
      pilots: [
        {
          pilotId: 'p-1',
          pilotName: 'Ada',
          rankIndex: 0,
          status: 'Active',
        } as never,
      ],
    }),
  );
  expect(screen.getByLabelText('Move Atlas (Ada) To Force')).toBeEnabled();
  expect(screen.getByLabelText('Move Atlas To Force')).toBeEnabled();
});

it('lets a guest read the commander but not pick one', () => {
  open(createGuestCoopSession('match-1', 'ABC234'));
  act(() =>
    useCampaignRosterStore.setState({
      units: [{ ...UNITS[0], pilotId: 'p-1' }],
      pilots: [
        {
          pilotId: 'p-1',
          pilotName: 'Ada',
          rankIndex: 0,
          status: 'Active',
        } as never,
      ],
    }),
  );
  jest
    .spyOn(usePilotStore.getState(), 'loadPilots')
    .mockResolvedValue(undefined);
  expect(screen.getByText('Ada', { selector: 'span' })).toBeInTheDocument();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('group')).toBeNull();
});

it.each([
  ['its contract', ['Garrison', 'Raid'], 'Raid', 'Assigned To: Raid'],
  [
    'that it serves all',
    ['Garrison', 'Raid'],
    '',
    'Assigned To: All Contracts',
  ],
  ['nothing of a single contract', ['Raid'], 'Raid', null],
])('tells a guest %s', (_, names, assigned, text) => {
  open(createGuestCoopSession('match-1', 'ABC234'), (base) => ({
    options: { ...base.options, useAtBScenarios: true },
    missions: new Map(
      names.map((name) => [
        name,
        createContract({
          id: name,
          name,
          employerId: 'davion',
          targetId: 'kurita',
          status: MissionStatus.ACTIVE,
          startDate: '3020-01-01',
          endDate: '3090-01-01',
        }),
      ]),
    ),
    combatTeams: [
      {
        forceId: base.rootForceId,
        role: CombatRole.PATROL,
        battleChance: 60,
        contractId: assigned || undefined,
      },
    ],
  }));
  const line = screen.getByText(/^Role:/).parentElement!;
  if (text) expect(line).toHaveTextContent(text);
  else expect(line).not.toHaveTextContent('Assigned To');
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('goes on with the next unit after a move by keyboard', async () => {
  open();
  await addForce('Second Lance');
  const field = (unit: string) =>
    screen.getByLabelText(new RegExp(`^Move ${unit}\\b.* To Force$`));
  field('Atlas').focus();
  await move('Atlas', 'Second Lance');
  expect(field('Marauder')).toHaveFocus();
  // The last one of a list keeps the focus itself.
  await move('Marauder', 'Second Lance');
  expect(field('Marauder')).toHaveFocus();

  // Whoever has gone on to something else stays there.
  const name = screen.getByLabelText('New Force Name');
  name.focus();
  await move('Marauder', 'Two Forces');
  expect(name).toHaveFocus();
});
