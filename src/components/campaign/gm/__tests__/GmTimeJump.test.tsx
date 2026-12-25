/**
 * A game master's time jump against the same days played with Advance Day:
 * the preview shows what the days do and writes nothing, accepting it leaves
 * the campaign those days leave, and a jump that no longer matches its preview
 * changes nothing.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { serializeCampaign } from '@/lib/campaign/persistence/serializeCampaign';
import { loadStarMap } from '@/lib/starmap/starMap';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { PilotStatus, PilotType, type IPilot } from '@/types/pilot';

import { GmCampaignInterventionControlPlane } from '../GmCampaignInterventionControlPlane';

/** While set, reading the designs of wrecks takes until it resolves. */
let mockDesignsRead: Promise<void> | null = null;
jest.mock('@/lib/campaign/salvage/wreckDesigns', () => ({
  ...jest.requireActual<object>('@/lib/campaign/salvage/wreckDesigns'),
  loadWreckDesigns: (outcomes: readonly unknown[]) =>
    outcomes.length > 0 ? mockDesignsRead : null,
}));

const START = new Date('3025-01-20T00:00:00.000Z');

const base = createCampaign('Jump Company', 'mercenary', {
  startingFunds: 5_000_000,
});

/** The record the days read for the pilot `open` gives the company. */
const VAULT_MIRA: IPilot = {
  id: 'pilot-mira',
  name: 'Mira Holt',
  type: PilotType.Persistent,
  status: PilotStatus.Active,
  skills: { gunnery: 4, piloting: 5 },
  wounds: 0,
  abilities: [],
  awards: [],
  createdAt: START.toISOString(),
  updatedAt: START.toISOString(),
};

/** A battle the next day counts. */
const WON_BATTLE: ICombatOutcome = {
  version: COMBAT_OUTCOME_VERSION,
  matchId: 'match-jump',
  contractId: null,
  scenarioId: null,
  endReason: CombatEndReason.Destruction,
  capturedAt: START.toISOString(),
  report: {
    version: 1,
    matchId: 'match-jump',
    winner: GameSide.Player,
    reason: 'destruction',
    turnCount: 3,
    units: [],
    mvpUnitId: null,
    log: [],
  },
  unitDeltas: [],
};

/** A company of two machines; `open` gives it a wounded pilot. */
function company(): ICampaign {
  return {
    ...base,
    id: 'campaign-jump',
    rngSeed: 11,
    currentDate: START,
    campaignStartDate: START,
    currentSystemId: 'terra',
    createdAt: START.toISOString(),
    updatedAt: START.toISOString(),
    forces: new Map([
      [
        base.rootForceId,
        {
          id: base.rootForceId,
          name: 'Command',
          subForceIds: [],
          unitIds: ['unit-1', 'unit-2'],
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
          createdAt: START.toISOString(),
          updatedAt: START.toISOString(),
        },
      ],
    ]),
  };
}

function open(campaign: ICampaign): void {
  resetCampaignStore();
  useCampaignStore().getState().switchCampaign(campaign);
  usePilotStore.setState({ pilots: [], vaultLoaded: true });
  const roster = useCampaignRosterStore.getState();
  roster.reset();
  roster.initRoster(campaign.id);
  roster.addPilot({
    pilotId: 'pilot-mira',
    pilotName: 'Mira Holt',
    status: CampaignPilotStatus.Wounded,
    wounds: 1,
    recoveryTime: 3,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3024-01-01T00:00:00.000Z'),
    injuries: [
      {
        id: 'injury-1',
        type: 'Concussion',
        location: 'Head',
        severity: 1,
        daysToHeal: 3,
        permanent: false,
        acquired: START,
      },
    ],
  });
}

/** The same company with dice that let its pilot learn within 45 days. */
const trainingCompany = (): ICampaign => ({ ...company(), rngSeed: 7 });

const { loadPilots: realLoadPilots } = usePilotStore.getState();

/**
 * Empty the vault as on a page that never loaded the pilots, and hold every
 * load until the returned function answers it: with the pilots, or with null
 * for a load that failed.
 */
function holdPilots(): (pilots: IPilot[] | null) => void {
  let waiting: (() => void)[] = [];
  usePilotStore.setState({
    pilots: [],
    vaultLoaded: false,
    loadPilots: () => {
      usePilotStore.setState({ isLoading: true, error: null });
      return new Promise((resolve) => waiting.push(resolve));
    },
  });
  return (pilots) => {
    usePilotStore.setState(
      pilots
        ? { pilots, vaultLoaded: true, isLoading: false }
        : { error: 'The pilots could not be loaded', isLoading: false },
    );
    waiting.forEach((resolve) => resolve());
    waiting = [];
  };
}

function live(): ICampaign {
  const { campaign } = useCampaignStore().getState();
  if (!campaign) throw new Error('No campaign is open');
  return campaign;
}

/**
 * The parts of the save a jump and the played days must agree on. New contract
 * offers get a random id, so the ids are left out.
 */
function outcome(): unknown {
  const {
    updatedAt: _updatedAt,
    timeCascadeEvents: _timeCascadeEvents,
    dailyBattleAudit: _dailyBattleAudit,
    ...saved
  } = serializeCampaign(live());
  return JSON.parse(
    JSON.stringify({
      saved,
      pilots: useCampaignRosterStore.getState().pilots,
    }).replace(/contract-\d+-[a-z0-9]+/g, 'contract'),
  );
}

function Ledger(): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  return campaign ? (
    <GmCampaignInterventionControlPlane
      campaign={campaign}
      onApplyCampaignUpdate={() => {
        throw new Error('A time jump is not a campaign update');
      }}
    />
  ) : null;
}

function type(testId: string, value: string): void {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
}

function previewJump(days: string, destination = ''): void {
  type('gm-ledger-correction-type', 'time');
  if (destination) {
    const search = screen.getByRole('combobox', { name: 'Travel To' });
    fireEvent.change(search, { target: { value: destination } });
    fireEvent.keyDown(search, { key: 'Enter' });
  }
  type('gm-ledger-days', days);
  type('gm-ledger-reason', 'Table ruling');
  fireEvent.click(screen.getByTestId('gm-ledger-preview-btn'));
}

async function approve(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
  });
}

describe('a game master time jump', () => {
  beforeAll(async () => {
    await loadStarMap();
    jest.useFakeTimers({ now: new Date('2026-12-23T12:00:00.000Z') });
  });
  afterAll(() => {
    jest.useRealTimers();
  });
  afterEach(() => {
    mockDesignsRead = null;
    act(() => {
      resetCampaignStore();
      useCampaignRosterStore.getState().reset();
    });
    usePilotStore.setState({
      pilots: [],
      vaultLoaded: false,
      isLoading: false,
      error: null,
      loadPilots: realLoadPilots,
    });
  });

  it('leaves the campaign 45 played days leave, healing and markets included', async () => {
    open(company());
    await useCampaignStore().getState().advanceDays(45);
    const played = outcome();
    expect(live().currentDate.toISOString()).toBe('3025-03-06T00:00:00.000Z');

    open(company());
    render(<Ledger />);
    previewJump('45');
    await approve();

    expect(screen.getByTestId('gm-ledger-approval-status')).toHaveTextContent(
      'Approved and applied to campaign state.',
    );
    expect(outcome()).toEqual(played);
    expect(live().timeCascadeEvents).toHaveLength(1);
  });

  it('shows money, people and events first, and writes nothing until accepted', async () => {
    open(company());
    const before = live();
    const pilots = useCampaignRosterStore.getState().pilots;
    render(<Ledger />);
    previewJump('45');

    expect(
      screen.getByTestId('gm-ledger-preview-time-effect'),
    ).toHaveTextContent(
      `${formatCampaignDate('3025-01-20')} → ${formatCampaignDate('3025-03-06')} (45 days)`,
    );
    expect(screen.getByTestId('gm-ledger-preview-costs')).toHaveTextContent(
      /: -[\d,]+ C-bills/,
    );
    expect(
      screen.getByTestId('gm-ledger-preview-external-effects'),
    ).toHaveTextContent('Mira Holt: wounded → active, recovery days 3 → 0');
    expect(screen.getByTestId('gm-ledger-preview-events')).toHaveTextContent(
      'Mira Holt',
    );
    expect(live()).toBe(before);
    expect(useCampaignRosterStore.getState().pilots).toBe(pilots);

    const shown = screen.getByTestId(
      'gm-ledger-preview-net-effect',
    ).textContent;
    await approve();
    expect(shown).toContain(live().finances.balance.format());
    const playerLog = within(screen.getByTestId('gm-ledger-player-log'));
    expect(
      playerLog.getByTitle(/Campaign time corrected by 45 days/),
    ).toHaveTextContent(/Campaign time corrected by 45 days/);
    expect(playerLog.queryByText(/Mira Holt|Table ruling/)).toBeNull();
  });

  it('travels like a journey, and stays for the days left over', async () => {
    open(company());
    const trip = useCampaignStore()
      .getState()
      .previewTravelToSystem('new-avalon');
    const days = trip?.elapsedDays ?? 0;
    await useCampaignStore().getState().travelToSystem('new-avalon');
    await useCampaignStore().getState().advanceDays(2);
    const played = outcome();

    open(company());
    render(<Ledger />);
    previewJump(String(days - 1), 'New Avalon');
    expect(screen.getByTestId('gm-ledger-input-error')).toHaveTextContent(
      `The trip to New Avalon takes ${days} days.`,
    );
    previewJump(String(days + 2), 'New Avalon');
    await approve();

    expect(live().currentSystemId).toBe('new-avalon');
    expect(outcome()).toEqual(played);
  });

  it('waits for the pilots before it previews days their records change', async () => {
    open(trainingCompany());
    usePilotStore.setState({ pilots: [VAULT_MIRA] });
    await useCampaignStore().getState().advanceDays(45);
    const played = outcome();
    expect(useCampaignRosterStore.getState().pilots[0].xp).toBeGreaterThan(0);

    open(trainingCompany());
    const arrive = holdPilots();
    render(<Ledger />);
    previewJump('45');
    expect(screen.getByTestId('gm-ledger-preview-missing')).toHaveTextContent(
      'Loading the pilots. The preview follows by itself.',
    );
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeDisabled();

    await act(async () => arrive([VAULT_MIRA]));
    expect(screen.queryByTestId('gm-ledger-preview-missing')).toBeNull();
    await approve();
    expect(screen.getByTestId('gm-ledger-approval-status')).toHaveTextContent(
      'Approved and applied to campaign state.',
    );
    expect(outcome()).toEqual(played);
  });

  it('plays days with the records of pilots this page had not loaded', async () => {
    open(trainingCompany());
    const arrive = holdPilots();
    const days = useCampaignStore().getState().advanceDays(45);
    await act(async () => arrive([VAULT_MIRA]));
    await days;
    expect(useCampaignRosterStore.getState().pilots[0].xp).toBeGreaterThan(0);
  });

  it('takes the last correction away while the next preview waits', async () => {
    open(company());
    render(<Ledger />);
    previewJump('1');
    await approve();
    expect(screen.getByTestId('gm-ledger-preview-time-effect')).toBeVisible();

    act(() => void holdPilots());
    previewJump('45');
    expect(screen.getByTestId('gm-ledger-preview-missing')).toBeVisible();
    expect(screen.queryByTestId('gm-ledger-preview-time-effect')).toBeNull();
  });

  it('says when the pilots could not be loaded, and tries again', async () => {
    open(company());
    const arrive = holdPilots();
    render(<Ledger />);
    previewJump('45');
    await act(async () => arrive(null));

    const notice = screen.getByTestId('gm-ledger-preview-missing');
    expect(notice).toHaveTextContent(
      'The pilots could not be loaded, and a time jump needs them.',
    );
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeDisabled();

    fireEvent.click(within(notice).getByRole('button', { name: 'Try Again' }));
    await act(async () => arrive([VAULT_MIRA]));
    expect(
      screen.getByTestId('gm-ledger-preview-time-effect'),
    ).toHaveTextContent(
      `${formatCampaignDate('3025-01-20')} → ${formatCampaignDate('3025-03-06')} (45 days)`,
    );
  });

  it.each([
    ['still counts on the next day', [WON_BATTLE], {}],
    [
      'was applied on its review page',
      [],
      {
        recentlyAppliedOutcomes: [WON_BATTLE],
        processedBattleIds: [WON_BATTLE.matchId],
      },
    ],
  ])(
    'waits for the salvage of a battle that %s',
    async (_, queued, applied) => {
      open({ ...company(), ...applied });
      useCampaignStore().setState({ pendingBattleOutcomes: queued });
      let arrive = (): void => undefined;
      mockDesignsRead = new Promise((resolve) => (arrive = resolve));
      render(<Ledger />);
      previewJump('45');
      expect(screen.getByTestId('gm-ledger-preview-missing')).toHaveTextContent(
        'Loading the salvage of the last battle. The preview follows by itself.',
      );

      await act(async () => arrive());
      expect(
        screen.getByTestId('gm-ledger-preview-time-effect'),
      ).toHaveTextContent(
        `${formatCampaignDate('3025-01-20')} → ${formatCampaignDate('3025-03-06')} (45 days)`,
      );
      await approve();
      expect(screen.getByTestId('gm-ledger-approval-status')).toHaveTextContent(
        'Approved and applied to campaign state.',
      );
    },
  );

  it('changes nothing when the company changed since the preview', async () => {
    open(company());
    render(<Ledger />);
    previewJump('5');
    act(() => {
      useCampaignRosterStore
        .getState()
        .applyPilotPatches(new Map([['pilot-mira', { recoveryTime: 9 }]]));
    });
    const before = live();
    const pilots = useCampaignRosterStore.getState().pilots;
    await approve();

    expect(screen.getByTestId('gm-ledger-approval-status')).toHaveTextContent(
      'Not applied to campaign state.',
    );
    expect(live().currentDate).toEqual(before.currentDate);
    expect(live().finances).toEqual(before.finances);
    expect(live().timeCascadeEvents).toBeUndefined();
    expect(useCampaignRosterStore.getState().pilots).toEqual(pilots);
  });

  it('blocks a preview of an older campaign and plays one accepted jump once', async () => {
    open(company());
    render(<Ledger />);
    previewJump('1');
    act(() => {
      void useCampaignStore().getState().updateCampaign({ name: 'Renamed' });
      jest.advanceTimersByTime(5);
      void useCampaignStore().getState().updateCampaign({ name: 'Again' });
    });
    await approve();
    expect(screen.getByTestId('gm-ledger-approval-status')).toHaveTextContent(
      'Approval blocked.',
    );
    expect(live().currentDate).toEqual(START);

    previewJump('1');
    const button = screen.getByTestId('gm-ledger-approve-btn');
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(live().currentDate.toISOString()).toBe('3025-01-21T00:00:00.000Z');
    expect(live().timeCascadeEvents).toHaveLength(1);
  });
});
