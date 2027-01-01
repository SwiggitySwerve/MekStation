/**
 * The pages where the host decides about contracts, forces, rented help and
 * prisoners: one press is one choice, a refused save is explained, and nothing
 * of it is shown for another campaign or a later visit.
 */
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { useHostChoice } from '@/components/campaign/useHostChoice';
import { toast, ToastProvider } from '@/components/shared/Toast';
import { loadStarMap } from '@/lib/starmap/starMap';
import ForcesPage from '@/pages/gameplay/campaigns/[id]/forces';
import MechBayPage from '@/pages/gameplay/campaigns/[id]/mech-bay';
import MissionsPage from '@/pages/gameplay/campaigns/[id]/missions';
import PersonnelPage from '@/pages/gameplay/campaigns/[id]/personnel';
import { battleRosterEntry } from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import { held } from '@/stores/campaign/__tests__/heldPrisoners.test-helpers';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums';
import { PrisonerEventType } from '@/types/campaign/events/randomEventTypes';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

const mockQuery: Record<string, string> = {};
jest.mock('next/router', () => ({
  useRouter: () => ({ query: mockQuery, push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => <nav />,
}));
jest.mock('@/components/campaign/coop', () => ({
  CampaignCoopRouteSurfaceConnected: () => null,
}));
jest.mock('@/components/campaign/bays/MechBay', () => ({
  MechBay: () => null,
}));
jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual<object>('@/components/shared/Toast'),
  toast: jest.fn(),
}));
jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => {
  const mock = jest
    .requireActual('./campaignPageShell.test-helpers')
    .campaignPageShellMock();
  return {
    ...mock,
    useCampaignPageShell: () => ({ ...mock.useCampaignPageShell(), query: {} }),
    CampaignPageFrame: mock.CampaignPageFrameFromShell,
    renderCampaignBaySaveError: () => null,
    renderCampaignPageGateForShell: () => null,
  };
});

const DAY = '3025-06-10';
const REFUSAL = 'MekStation answered with error 500';
const live = (): ICampaign => campaignStore().getState().campaign!;

const contractOf = (id: string, battles: IContract['battles']): IContract => ({
  ...createContract({
    id,
    name: id,
    employerId: 'Davion',
    targetId: 'Kurita',
    status: MissionStatus.ACTIVE,
    startDate: '3025-06-01T00:00:00.000Z',
    endDate: '3025-12-01T00:00:00.000Z',
  }),
  atbContractType: AtBContractType.GARRISON_DUTY,
  battles,
});

beforeAll(loadStarMap);
beforeEach(() => {
  jest.mocked(toast).mockClear();
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  const store = campaignStore();
  const id = store.getState().createCampaign('Clock', 'mercenary');
  mockQuery.id = id;
  const roster = useCampaignRosterStore.getState();
  roster.initRoster(id);
  roster.addUnit({
    unitId: 'unit-1',
    unitName: 'Atlas',
    chassisVariant: 'Atlas AS7-D',
    readiness: 'Ready',
  });
  roster.addPilot({
    ...battleRosterEntry('captive'),
    status: CampaignPilotStatus.MIA,
  });
  const force = live().forces.get(live().rootForceId)!;
  store.setState({
    campaign: {
      ...live(),
      currentDate: new Date(`${DAY}T00:00:00Z`),
      options: {
        ...live().options,
        useAtBScenarios: true,
        usePrisonerEvents: true,
        useMASHTheatres: true,
        rentedHospitalPrice: 5_000,
        rentedRepairBayPrice: 500,
      },
      finances: { ...live().finances, balance: new Money(1_000_000) },
      forces: new Map([[force.id, { ...force, unitIds: ['unit-1'] }]]),
      missions: new Map([
        [
          'job',
          contractOf('job', [
            {
              id: 'battle-1',
              forceId: force.id,
              role: CombatRole.FRONTLINE,
              enemy: 'Kurita',
              scenarioType: 'probe',
              conditions: {
                light: 'daylight',
                weather: 'clear',
                wind: 'none',
                gravity: 1,
                temperature: 20,
                atmosphere: 'standard',
              },
              strengthPercent: 100,
              offeredOn: DAY,
              dueOn: '3025-06-17',
            },
          ]),
        ],
        ['free', contractOf('free', [])],
      ]),
      prisoners: held(4),
      prisonerRansomOffer: {
        prisonerIds: ['prisoner-1'],
        amount: 5_000,
        offeredOn: '3025-06-01',
      },
      prisonerCustody: {
        decision: {
          kind: 'event',
          openedOn: DAY,
          eventType: PrisonerEventType.HOLIDAY,
        },
      },
      capturedPeople: [
        {
          pilotId: 'captive',
          faction: 'Kurita',
          capturedOn: '3025-06-01',
          contractId: 'job',
        },
      ],
      capturedRansomOffer: {
        pilotIds: ['captive'],
        amount: 250_000,
        offeredOn: '3025-06-01',
      },
    },
  });
});
afterEach(() => resetCampaignStore());

const click = (name: RegExp) => async () =>
  userEvent.click(screen.getAllByRole('button', { name })[0]);
const clickId = (id: string) => async () =>
  userEvent.click(screen.getByTestId(id));
const pick = (find: () => HTMLElement, option: string) => async () => {
  await userEvent.selectOptions(find(), option);
};

/** Each choice, by the page it is made on and what is pressed for it. */
const PRESSES: [
  string,
  () => React.ReactElement | null,
  (() => Promise<void>)[],
][] = [
  [
    'ending a contract',
    MissionsPage,
    [clickId('contract-end-job'), clickId('contract-end-confirm')],
  ],
  [
    'declining a battle',
    MissionsPage,
    [
      clickId('contract-battle-decline-battle-1'),
      clickId('contract-battle-decline-confirm'),
    ],
  ],
  [
    'ordering an interdiction',
    MissionsPage,
    [clickId('contract-interdict-free'), clickId('contract-interdict-confirm')],
  ],
  [
    'renting facilities',
    MissionsPage,
    [
      clickId('contract-rent-job'),
      click(/^More: MASH Theater$/),
      click(/^Rent$/),
    ],
  ],
  [
    'renting a repair bay',
    MechBayPage,
    [
      click(/^Rent Repair Bays$/),
      pick(
        () => screen.getByRole('combobox', { name: 'Repair Bay for Atlas' }),
        'factory',
      ),
      click(/^Confirm$/),
    ],
  ],
  [
    'a contract role',
    ForcesPage,
    [
      pick(
        () => screen.getByTestId(`force-role-${live().rootForceId}`),
        CombatRole.PATROL,
      ),
    ],
  ],
  [
    'the contract of a force',
    ForcesPage,
    [
      pick(
        () => screen.getByTestId(`force-contract-${live().rootForceId}`),
        'free',
      ),
    ],
  ],
  [
    'releasing a prisoner',
    PersonnelPage,
    [click(/^Release$/), click(/^Release Prisoner$/)],
  ],
  ['taking a ransom', PersonnelPage, [click(/^Accept Ransom$/)]],
  [
    'answering a prisoner matter',
    PersonnelPage,
    [click(/^Allow a Celebration$/)],
  ],
  ['buying people back', PersonnelPage, [click(/^Pay Ransom$/)]],
];

describe.each(PRESSES)('%s', (_choice, Page, steps) => {
  /** The choice pressed, with its save on the way: shown, and undone if refused. */
  async function pressed() {
    const answers: ((committed: boolean) => void)[] = [];
    campaignStore().setState({
      updateCampaign: (updates) => {
        const before = live();
        const next = { ...before, ...updates };
        campaignStore().setState({ campaign: next });
        return new Promise((resolve) => {
          answers.push((committed) => {
            if (!committed && live() === next)
              campaignStore().setState({ campaign: before });
            resolve(committed ? { committed } : { committed, reason: REFUSAL });
          });
        });
      },
    });
    render(<Page />, { wrapper: ToastProvider });
    for (const step of steps) await step();
    expect(answers).toHaveLength(1);
    return {
      answers,
      end: (committed: boolean) => act(async () => answers[0](committed)),
    };
  }
  /** What the player is told, on the page or beside it. */
  const told = () =>
    [
      document.body.textContent,
      ...jest.mocked(toast).mock.calls.map(([{ message }]) => message),
    ].filter((text) => text?.includes(REFUSAL));
  const open = (id: string) =>
    act(async () => campaignStore().setState({ campaign: { ...live(), id } }));

  it('says why it was not saved, once that is known', async () => {
    const { end } = await pressed();
    expect(told()).toEqual([]);
    await end(false);
    expect(told()).toHaveLength(1);
  });

  it('says nothing once it is saved', async () => {
    const { end } = await pressed();
    await end(true);
    expect(told()).toEqual([]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is one choice, however often it is pressed', async () => {
    const { answers, end } = await pressed();
    for (const step of steps) await step().catch(() => undefined);
    expect(answers).toHaveLength(1);
    await end(true);
  });

  it('shows nothing of it for another campaign or a later visit', async () => {
    const { id } = live();
    const { end } = await pressed();
    await open('another');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await open(id);
    await end(false);
    expect(told()).toEqual([]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

it('is one choice when both presses come before the button is disabled', async () => {
  const choose = jest.fn(async () => ({ applied: true }));
  const { result } = renderHook(() => useHostChoice());
  const { run } = result.current;
  await act(async () => {
    run(choose);
    run(choose);
  });
  expect(choose).toHaveBeenCalledTimes(1);
  // The next one counts again once the first is answered.
  await act(async () => result.current.run(choose));
  expect(choose).toHaveBeenCalledTimes(2);
});
