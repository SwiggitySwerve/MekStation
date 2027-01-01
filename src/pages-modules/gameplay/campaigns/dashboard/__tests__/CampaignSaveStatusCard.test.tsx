/**
 * The save-status card's conflict block (umbrella task 8.3).
 *
 * A refused save used to offer two buttons, and the dangerous one was
 * the default: "Keep My Version" re-sent the same stale envelope at the
 * version the server had just reported, which the server accepts,
 * discarding whatever the other writer committed. These rows pin what
 * replaced it - the server's typed reason, and exactly one action.
 *
 * The launch-conflict rows also pin when resync may clear its banner.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { registerCampaignStoreAccessor } from '@/stores/campaign/campaignStoreAccessor';
import {
  __resetCampaignPersistenceCoordinationForTests,
  CAMPAIGN_BLOCKED,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { Money } from '@/types/campaign/Money';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { downloadTextFile } from '@/utils/downloadTextFile';

import { CampaignSaveStatusCard } from '../CampaignSaveStatusCard';
import { jsonResponse as answer } from './jsonResponse.test-support';

jest.mock('@/utils/downloadTextFile', () => ({ downloadTextFile: jest.fn() }));

describe('CampaignSaveStatusCard launch resync', () => {
  const base = buildPopulatedCampaign();
  const localDate = new Date('3025-09-14T00:00:00.000Z');
  const serverDate = new Date('3025-10-20T00:00:00.000Z');
  const newerOnServer = buildSerializedCampaign(
    { ...base, currentDate: serverDate },
    'other-device',
    5,
  );

  beforeEach(() => {
    // A copy left by the row before would be a campaign read from storage.
    localStorage.clear();
    resetCampaignStore();
    useCampaignStore()
      .getState()
      .switchCampaign({ ...base, currentDate: localDate });
    registerCampaignStoreAccessor(() => useCampaignStore());
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignPersistenceStore.getState().initializeCreatedCampaign(base.id);
    useCampaignPersistenceStore.getState().reportLaunchConflict({
      code: 'STALE_REVISION',
      reason: 'The campaign moved on',
      activeHead: { branchId: 'main', revision: 7, effectiveGeneration: 1 },
      resyncAction: 'resync-to-active-head',
    });
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    resetCampaignStore();
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('keeps save evidence visible without offering a write to a read-only campaign', () => {
    render(<CampaignSaveStatusCard readOnly />);
    expect(screen.getByTestId('campaign-last-saved')).toBeVisible();
    expect(screen.queryByTestId('campaign-save-now-btn')).toBeNull();
    expect(screen.queryByTestId('campaign-launch-resync-btn')).toBeNull();
    expect(
      screen.getByTestId('campaign-launch-conflict'),
    ).not.toHaveTextContent(/Resync to launch/);
  });

  const getCampaignStore = useCampaignStore;
  function liveDate(): Date | undefined {
    return getCampaignStore().getState().campaign?.currentDate;
  }

  async function clickResync(): Promise<void> {
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Resync to Current' }),
      );
    });
  }

  function expectBannerGone(): void {
    expect(
      screen.queryByTestId('campaign-launch-conflict'),
    ).not.toBeInTheDocument();
    expect(useCampaignPersistenceStore.getState().launchConflict).toBeNull();
    expect(
      screen.queryByTestId('campaign-launch-resync-failed'),
    ).not.toBeInTheDocument();
  }

  function expectBannerKept(): void {
    expect(screen.getByTestId('campaign-launch-conflict')).toHaveTextContent(
      'STALE_REVISION',
    );
    expect(
      useCampaignPersistenceStore.getState().launchConflict,
    ).not.toBeNull();
  }

  it('keeps a refusal that is shown while the resync still runs', async () => {
    let respond: (response: Response) => void = () => undefined;
    jest.spyOn(globalThis, 'fetch').mockReturnValue(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    render(<CampaignSaveStatusCard />);
    await clickResync();
    act(() =>
      useCampaignPersistenceStore.getState().reportLaunchConflict({
        code: 'STALE_REVISION',
        reason: 'The campaign moved on',
        activeHead: { branchId: 'main', revision: 9, effectiveGeneration: 1 },
        resyncAction: 'resync-to-active-head',
      }),
    );
    await act(async () => respond(answer(200, newerOnServer)));
    await waitFor(() =>
      expect(useCampaignStore().getState().campaign?.currentDate).toEqual(
        serverDate,
      ),
    );
    expect(screen.getByTestId('campaign-launch-conflict')).toHaveTextContent(
      'moved on to revision 9',
    );
  });

  it('reloads the server record for a launch-only conflict and clears the banner', async () => {
    let respond: (response: Response) => void = () => undefined;
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockReturnValue(
      new Promise<Response>((resolve) => {
        respond = resolve;
      }),
    );
    render(<CampaignSaveStatusCard />);

    await clickResync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/campaigns/${base.id}`,
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(
      screen.getByRole('button', { name: 'Resync to Current' }),
    ).toBeDisabled();
    expectBannerKept();

    await act(async () => respond(answer(200, newerOnServer)));

    await waitFor(expectBannerGone);
    expect(liveDate()).toEqual(serverDate);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(5);
  });

  it('saves unsaved edits before it reloads', async () => {
    let stored = newerOnServer;
    const methods: string[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      methods.push(init?.method ?? 'GET');
      if (init?.method === 'PUT') {
        stored = JSON.parse(String(init.body)).envelope;
      }
      return answer(200, stored);
    });
    useCampaignPersistenceStore.getState().markDirty();
    render(<CampaignSaveStatusCard />);

    await clickResync();

    await waitFor(expectBannerGone);
    expect(methods).toEqual(['PUT', 'GET']);
    expect(stored.body.currentDate).toBe(localDate.toISOString());
    expect(liveDate()).toEqual(localDate);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
  });

  it.each([
    [
      'conflicts',
      409,
      {
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 5,
        current: newerOnServer,
      },
      'campaign-save-conflict',
    ],
    [
      'is refused',
      403,
      { kind: 'refused', code: 'HOST_SESSION_REQUIRED', error: 'host only' },
      'campaign-save-refused',
    ],
    [
      'meets a damaged history',
      409,
      {
        kind: 'blocked',
        reason: 'journal-damaged',
        error: "Step 3 of the 8 in this campaign's history is missing.",
      },
      'campaign-save-refused',
    ],
  ])(
    'keeps the local edits and the banner when the save %s',
    async (_name, status, body, shownBlock) => {
      const fetchMock = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(answer(status, body));
      useCampaignPersistenceStore.getState().markDirty();
      render(<CampaignSaveStatusCard />);

      await clickResync();

      await waitFor(() =>
        expect(screen.getByTestId(shownBlock)).toBeInTheDocument(),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1]?.method).toBe('PUT');
      expectBannerKept();
      expect(liveDate()).toEqual(localDate);
      expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
      expect(
        screen.queryByTestId('campaign-launch-resync-failed'),
      ).not.toBeInTheDocument();
    },
  );

  it('keeps the banner and says so when the record cannot be fetched', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(answer(500, null));
    render(<CampaignSaveStatusCard />);

    await clickResync();

    await waitFor(() =>
      expect(
        screen.getByTestId('campaign-launch-resync-failed'),
      ).toHaveTextContent('The campaign could not be resynced. Try again.'),
    );
    expectBannerKept();
    expect(liveDate()).toEqual(localDate);
    expect(
      screen.getByRole('button', { name: 'Resync to Current' }),
    ).toBeEnabled();

    fetchMock.mockResolvedValue(answer(200, newerOnServer));
    await clickResync();

    await waitFor(expectBannerGone);
    expect(liveDate()).toEqual(serverDate);
  });

  it('does not reload over edits it has no way to save', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch');
    useCampaignPersistenceStore.setState({ legacyUnadopted: true });
    useCampaignPersistenceStore.getState().markDirty();
    render(<CampaignSaveStatusCard />);

    await clickResync();

    expect(
      screen.getByTestId('campaign-launch-resync-failed'),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expectBannerKept();
    expect(liveDate()).toEqual(localDate);
  });

  it('takes the held server record without fetching when a save conflict holds one', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch');
    useCampaignPersistenceStore.setState({
      saveState: 'conflict',
      conflictServerRecord: newerOnServer,
      saveConflict: null,
    });
    render(<CampaignSaveStatusCard />);

    await clickResync();

    await waitFor(expectBannerGone);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(liveDate()).toEqual(serverDate);
  });
});

describe('CampaignSaveStatusCard conflict block', () => {
  afterEach(() => {
    cleanup();
    useCampaignPersistenceStore.getState().reset();
  });

  /** Put the store in the state a refused save leaves behind. */
  function seedConflict(
    conflict: ReturnType<
      typeof useCampaignPersistenceStore.getState
    >['saveConflict'] = {
      reason: 'base-state-unavailable',
      recoveryAction: 'resync-to-active-head',
      conflictingFields: [],
      currentVersion: 7,
    },
  ): void {
    useCampaignPersistenceStore.setState({
      saveState: 'conflict',
      saveConflict: conflict,
    });
  }

  it('says in plain words why nothing was saved and what the choice does', () => {
    seedConflict();

    render(<CampaignSaveStatusCard />);

    const message = screen.getByTestId('campaign-save-conflict');
    expect(message).toHaveTextContent(
      'Not saved: this campaign was changed in another window or on another device.',
    );
    expect(message).toHaveTextContent('drops them');
    expect(message).not.toHaveTextContent('base-state-unavailable');
  });

  it('offers exactly one action, and it is not an overwrite', () => {
    seedConflict();

    render(<CampaignSaveStatusCard />);

    expect(
      screen.getByTestId('campaign-conflict-take-server-btn'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('campaign-conflict-keep-local-btn'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Keep My Version/i)).not.toBeInTheDocument();
  });

  it('still reports a conflict when the server sent no typed detail', () => {
    // An older server, or a body this client could not read: the state is
    // still honest and the recovery is still available, so the card must
    // not go blank or invent a reason.
    seedConflict(null);

    render(<CampaignSaveStatusCard />);

    expect(screen.getByTestId('campaign-save-conflict')).toHaveTextContent(
      /changed in another window/i,
    );
    expect(
      screen.getByTestId('campaign-conflict-take-server-btn'),
    ).toBeInTheDocument();
  });
});

describe('CampaignSaveStatusCard refusal block (CAMPAIGN-LIVE-WRITE-1)', () => {
  afterEach(() => {
    resetCampaignStore();
    localStorage.clear();
    cleanup();
    useCampaignPersistenceStore.getState().reset();
  });

  it('shows the server\'s refusal reason, keeps the unsaved-changes flag and never says "playing offline"', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'error',
      dirty: true,
      errorMessage: 'only the host session that started it can change it',
      saveRefusal: {
        code: 'HOST_SESSION_REQUIRED',
        reason: 'malformed',
        message: 'only the host session that started it can change it',
      },
    });

    render(<CampaignSaveStatusCard />);

    const refused = screen.getByTestId('campaign-save-refused');
    expect(refused).toHaveTextContent('HOST_SESSION_REQUIRED');
    expect(refused).toHaveTextContent(
      'only the host session that started it can change it',
    );
    expect(refused).toHaveTextContent('unsaved changes are kept');
    // One badge, and it says the save did not happen - never "Saved".
    expect(screen.getByText('Save Failed')).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    expect(screen.queryByText(/playing offline/i)).not.toBeInTheDocument();
  });

  it('says what is missing from a damaged history, without a code', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'error',
      dirty: true,
      saveRefusal: {
        code: CAMPAIGN_BLOCKED,
        reason: 'journal-damaged',
        message:
          "Step 3 of the 8 in this campaign's history is missing. New changes cannot be saved.",
      },
    });

    render(<CampaignSaveStatusCard />);

    expect(screen.getByTestId('campaign-save-refused')).toHaveTextContent(
      /^Step 3 of the 8 in this campaign's history is missing\. New changes cannot be saved\. Your unsaved changes are kept in this window\.$/,
    );
  });

  it('does not say that a co-op change which was taken back is kept', () => {
    useCampaignStore()
      .getState()
      .createCampaign('Shared', 'davion', undefined, {
        coopSession: createHostCoopSession('ROOM01', 'match-1'),
      });
    useCampaignPersistenceStore.setState({
      saveState: 'error',
      changesUndone: true,
      dirty: false,
      errorMessage: 'network down',
      saveRefusal: null,
    });

    render(<CampaignSaveStatusCard />);

    const card = screen.getByTestId('campaign-save-status-card');
    expect(screen.getByRole('alert')).toHaveTextContent('network down');
    expect(card).toHaveTextContent('Changes since the last save were undone.');
    expect(card).toHaveTextContent(
      'Check the shared campaign before repeating them.',
    );
    expect(card).not.toHaveTextContent(/kept locally|playing offline/);
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('shows when the last save succeeded while an automatic retry is pending', () => {
    const when = '3025-10-20T10:03:00.000Z';
    useCampaignPersistenceStore.setState({
      saveState: 'error',
      errorMessage: 'network down.',
      dirty: true,
      retriesFailedSave: true,
      metadata: {
        ...useCampaignPersistenceStore.getState().metadata,
        lastSavedAt: when,
      },
    });

    render(<CampaignSaveStatusCard />);

    const notice = screen.getByText(/network down/);
    expect(notice).toHaveTextContent(
      'network down. You’re playing offline. Changes are kept locally. MekStation will retry automatically.',
    );
    expect(notice).not.toHaveTextContent(/Reconnect and retry/);
    expect(screen.getByRole('button', { name: 'Retry Save' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Retry Save' })).not.toHaveClass(
      'bg-accent',
    );
    const last = screen.getByTestId('campaign-last-saved');
    expect(last).toHaveTextContent('Last successful save');
    expect(last.querySelector('time')).toHaveAttribute('datetime', when);
  });

  it('still says "playing offline" for a plain failure (pinned)', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'error',
      errorMessage: 'network down',
      saveRefusal: null,
    });

    render(<CampaignSaveStatusCard />);

    expect(screen.getByText(/network down/)).toHaveTextContent(
      'playing offline. Changes are kept locally. Reconnect and retry.',
    );
    expect(screen.getByRole('button', { name: 'Retry Save' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Retry Save' })).toHaveClass(
      'bg-accent',
    );
    expect(screen.getByTestId('campaign-last-saved')).toHaveTextContent(
      /Last successful save|Never saved/,
    );
    expect(
      screen.queryByTestId('campaign-save-refused'),
    ).not.toBeInTheDocument();
  });
});

describe('CampaignSaveStatusCard single derived badge', () => {
  afterEach(() => {
    resetCampaignStore();
    localStorage.clear();
    cleanup();
    useCampaignPersistenceStore.getState().reset();
  });

  function badges(): string[] {
    return [
      'Saved',
      'Unsaved Changes',
      'Recovered Unsaved Changes',
      'Idle',
      'Saving…',
      'Save Failed',
      'Conflict',
    ].filter((label) =>
      screen.queryAllByText(label).some((node) => node.tagName === 'SPAN'),
    );
  }

  it.each([
    ['clean and saved', { saveState: 'saved', dirty: false }, 'Saved'],
    [
      'edited after a save',
      { saveState: 'idle', dirty: true },
      'Unsaved Changes',
    ],
    ['saving', { saveState: 'saving', dirty: true }, 'Saving…'],
    [
      'recovered from an earlier document',
      { saveState: 'idle', dirty: true, recoveredPendingWrite: true },
      'Recovered Unsaved Changes',
    ],
    [
      'failed with edits pending',
      { saveState: 'error', dirty: true, errorMessage: 'offline' },
      'Save Failed',
    ],
    ['never saved', { saveState: 'idle', dirty: false }, 'Idle'],
  ] as const)('shows exactly one badge when %s', (_name, patch, label) => {
    useCampaignPersistenceStore.setState({ ...patch });
    render(<CampaignSaveStatusCard />);
    expect(badges()).toEqual([label]);
  });

  it('says once that a save is running, as the reason the button is off', () => {
    useCampaignPersistenceStore.setState({ saveState: 'saving', dirty: true });
    render(<CampaignSaveStatusCard />);
    const save = screen.getByRole('button', { name: 'Save Now' });
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription('Saving…');
    expect(screen.getAllByText('Saving…')).toHaveLength(1);

    act(() =>
      useCampaignPersistenceStore.setState({
        saveState: 'saved',
        dirty: false,
      }),
    );
    expect(save).toBeEnabled();
    expect(save).not.toHaveAccessibleDescription();
    // The colour of a button that is off must not fade out on one that is on.
    expect(save).toHaveClass('!transition-none');
    // Saving again remains possible, but the saved page needs no prompt: the
    // button has text only, and gets its frame with the next edit.
    expect(save).toHaveClass('border-transparent', 'bg-transparent');
    act(() => useCampaignPersistenceStore.getState().markDirty());
    expect(save).toHaveClass('border-edge-press', 'bg-transparent');
  });

  it('can never read Saved while edits are pending, whatever the status says', () => {
    // The reducer and discriminated union hold this line; intentionally bypass
    // the type to verify UI defense-in-depth against a corrupt runtime snapshot.
    useCampaignPersistenceStore.setState({
      saveState: 'saved',
      dirty: true,
    } as unknown as Partial<
      ReturnType<typeof useCampaignPersistenceStore.getState>
    >);
    render(<CampaignSaveStatusCard />);
    expect(badges()).toEqual(['Unsaved Changes']);
  });

  it('explains a recovered copy and what happens next', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'idle',
      dirty: true,
      recoveredPendingWrite: true,
    });
    render(<CampaignSaveStatusCard />);
    expect(
      screen.getByTestId('campaign-save-pending-detail'),
    ).toHaveTextContent(
      'Found changes from your last session that the server does not have.',
    );
  });

  it('asks a co-op host to save instead of promising an automatic write', () => {
    useCampaignStore()
      .getState()
      .createCampaign('Shared', 'davion', undefined, {
        coopSession: createHostCoopSession('ROOM01', 'match-1'),
      });
    useCampaignPersistenceStore.setState({ saveState: 'idle', dirty: true });
    render(<CampaignSaveStatusCard />);
    expect(badges()).toEqual(['Unsaved Changes']);
    expect(
      screen.getByTestId('campaign-save-pending-detail'),
    ).toHaveTextContent('Save Now');
    const save = screen.getByRole('button', { name: 'Save Now' });
    expect(save).toBeEnabled();
    expect(save).toHaveClass('bg-accent');
    const guidance = screen.getByTestId('campaign-save-pending-detail');
    expect(guidance).toContainElement(save);
    expect(guidance).toHaveTextContent(/edits are local to this browser/i);
    expect(guidance).not.toHaveTextContent(/co-op mission results/i);
    expect(screen.queryByText(/automatically/)).not.toBeInTheDocument();
  });

  it('confirms the host’s own version without claiming every player is in sync', () => {
    useCampaignPersistenceStore.setState({ saveState: 'saved', dirty: false });
    const { unmount } = render(<CampaignSaveStatusCard />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Synced with the server.',
    );
    unmount();

    useCampaignStore()
      .getState()
      .createCampaign('Shared', 'davion', undefined, {
        coopSession: createHostCoopSession('ROOM01', 'match-1'),
      });
    useCampaignPersistenceStore.setState({ saveState: 'saved', dirty: false });
    render(<CampaignSaveStatusCard />);
    expect(badges()).toEqual(['Saved']);
    // "Synced" would promise the progress of everyone in the session.
    expect(screen.getByRole('status')).toHaveTextContent(
      /^The server has your version\.$/,
    );
  });

  it('says an ordinary pending edit will be saved automatically', () => {
    useCampaignPersistenceStore.setState({ saveState: 'idle', dirty: true });
    render(<CampaignSaveStatusCard />);
    expect(
      screen.getByTestId('campaign-save-pending-detail'),
    ).toHaveTextContent('Saving automatically in a moment');
  });

  it('tells the player when the copy is too large to save on close', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'idle',
      dirty: true,
      flushSkip: {
        reason: 'envelope-over-keepalive-cap',
        campaignId: 'c',
        byteLength: 70_000,
        capBytes: 65_536,
      },
    });
    render(<CampaignSaveStatusCard />);
    expect(screen.getByTestId('campaign-flush-skipped')).toHaveTextContent(
      'Too large to save when closing. Use Save Now.',
    );
  });
});

describe('CampaignSaveStatusCard pending-write conflict', () => {
  const server = buildPopulatedCampaign();
  const localCampaign = {
    ...server,
    currentDate: new Date('3025-09-14T00:00:00.000Z'),
  };
  const dateText = formatCampaignDate;

  beforeEach(() => {
    jest.mocked(downloadTextFile).mockReset();
    // The battles of the row before would join the same campaign again.
    useCampaignStore().setState({
      campaign: null,
      pendingBattleOutcomes: [],
      processedBattleIds: [],
    });
    useCampaignStore().getState().switchCampaign(localCampaign);
    useCampaignPersistenceStore.setState({
      saveState: 'conflict',
      campaignId: server.id,
      dirty: true,
      conflictServerRecord: buildSerializedCampaign(server, 'device', 9),
      saveConflict: {
        reason: 'local-edits-predate-server',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 9,
        localBaseVersion: 7,
      },
    });
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    useCampaignPersistenceStore.getState().reset();
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('explains a read-only conflict without directing the player to replace the local copy', () => {
    useCampaignStore().setState({ processedBattleIds: ['only-here'] });
    render(<CampaignSaveStatusCard readOnly />);
    const card = screen.getByTestId('campaign-save-status-card');
    expect(card).toHaveTextContent('Changes stay local and unsent');
    expect(card).not.toHaveTextContent('Never saved');
    expect(card).toHaveTextContent('version 7');
    expect(card).toHaveTextContent('version 9');
    expect(card).toHaveTextContent(/only this browser counts/i);
    expect(card).not.toHaveTextContent(
      /use server version|until you choose|server.s version discards/i,
    );
    expect(
      screen.queryByRole('button', { name: 'Use Server Version' }),
    ).toBeNull();
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('separates the confirmed server save from recovered browser edits when read only', () => {
    const lastSavedAt = '2026-12-21T13:00:00.000Z';
    useCampaignPersistenceStore.setState({
      saveState: 'idle',
      dirty: true,
      recoveredPendingWrite: true,
      saveConflict: null,
      conflictServerRecord: null,
      metadata: {
        ...useCampaignPersistenceStore.getState().metadata,
        version: 6,
        lastSavedAt,
      },
    });
    render(<CampaignSaveStatusCard readOnly />);
    const card = screen.getByTestId('campaign-save-status-card');
    expect(card).toHaveTextContent(
      `Name in this browser · ${localCampaign.name}`,
    );
    expect(card).toHaveTextContent(/last session/i);
    expect(card).toHaveTextContent('Changes stay local and unsent');
    expect(card).toHaveTextContent(/autosave is off/i);
    expect(card).toHaveTextContent(
      /repair leaves out edits held only in this browser/i,
    );
    expect(card).toHaveTextContent(/note .*before opening the copy/i);
    expect(card).toHaveTextContent(/no complete list of edits/i);
    const saved = screen.getByTestId('campaign-last-saved');
    expect(saved).toHaveTextContent(/Last Server Save.*version 6/);
    expect(saved).toHaveTextContent(new Date(lastSavedAt).toLocaleString());
    expect(saved.querySelector('time')).toHaveAttribute(
      'datetime',
      lastSavedAt,
    );
    expect(card).not.toHaveTextContent(
      /saving now|saving automatically|recovered unsaved changes/i,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Back to Recovery Options' }),
    ).toHaveAttribute('href', '#campaign-repair');
  });

  it('compares versions once when the campaign dates and clocks match, ignoring stale metadata', () => {
    useCampaignStore().setState({ campaign: server });
    useCampaignPersistenceStore.setState({
      metadata: {
        ...useCampaignPersistenceStore.getState().metadata,
        version: 88,
        lastSavedAt: '2025-01-01T00:00:00.000Z',
      },
    });
    render(<CampaignSaveStatusCard readOnly />);
    const card = screen.getByTestId('campaign-save-status-card');
    expect(card).toHaveTextContent('Nothing was replaced.');
    expect(card).toHaveTextContent(
      /repair leaves out edits held only in this browser/i,
    );
    expect(card).toHaveTextContent(/autosave is off/i);
    expect(screen.queryByTestId('campaign-last-saved')).toBeNull();
    const local = screen.getByTestId('campaign-pending-write-local');
    const remote = screen.getByTestId('campaign-pending-write-server');
    expect(local).toHaveTextContent(/this browser.*based on version 7/i);
    expect(remote).toHaveTextContent(/server.*version 9.*newer/i);
    expect(card.textContent?.split(dateText(server.currentDate))).toHaveLength(
      2,
    );
    expect(
      card.textContent?.split(new Date(server.updatedAt).toLocaleString()),
    ).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the actual server name for a read-only conflict when names differ', () => {
    useCampaignStore().setState({
      campaign: { ...server, name: 'Renamed here' },
    });
    render(<CampaignSaveStatusCard readOnly />);
    expect(
      screen.getByTestId('campaign-pending-write-server'),
    ).toHaveTextContent(server.name);
    expect(screen.getByTestId('campaign-save-status-card')).toHaveTextContent(
      'Renamed here',
    );
    expect(screen.getByTestId('campaign-save-status-card')).toHaveTextContent(
      /no complete list of edits/i,
    );
  });

  it.each([undefined, 9, 11])(
    'does not rank a server version above a browser base of %s',
    (localBaseVersion) => {
      const { saveConflict } = useCampaignPersistenceStore.getState();
      if (!saveConflict) throw new Error('Expected a pending conflict');
      useCampaignPersistenceStore.setState({
        saveConflict: { ...saveConflict, localBaseVersion },
      });
      render(<CampaignSaveStatusCard readOnly />);
      const local = screen.getByTestId('campaign-pending-write-local');
      const remote = screen.getByTestId('campaign-pending-write-server');
      expect(local).toHaveTextContent(
        `Based on version ${localBaseVersion ?? 'unknown'}`,
      );
      expect(local).toHaveTextContent(dateText(localCampaign.currentDate));
      expect(remote).toHaveTextContent(dateText(server.currentDate));
      expect(remote).not.toHaveTextContent(/higher|newer/i);
    },
  );

  it('states what the browser holds and what the server holds', () => {
    render(<CampaignSaveStatusCard />);

    const local = screen.getByTestId('campaign-pending-write-local');
    expect(local).not.toBeVisible();
    fireEvent.click(screen.getByText('Compare Save Details'));
    expect(local).toBeVisible();
    expect(local).toHaveTextContent(dateText(localCampaign.currentDate));
    expect(local).toHaveTextContent('version 7');
    const remote = screen.getByTestId('campaign-pending-write-server');
    expect(remote).toHaveTextContent(dateText(server.currentDate));
    expect(remote).toHaveTextContent('version 9');
    expect(local.textContent).not.toBe(remote.textContent);
  });

  it('warns once about losing edits and distinguishes the download from a recovery file', () => {
    // Different totals alone are not proof of a ledger conflict.
    useCampaignStore().setState({
      campaign: {
        ...localCampaign,
        finances: { ...localCampaign.finances, balance: new Money(123456) },
      },
    });
    render(<CampaignSaveStatusCard />);
    const card = screen.getByTestId('campaign-save-status-card');
    expect(
      screen.getByRole('button', { name: 'Use Server Version' }),
    ).toHaveAccessibleDescription(
      'Only way to resume saving. Discards local edits.',
    );
    expect(card.textContent?.match(/discards/gi)).toHaveLength(1);
    // The optional copy comes first and stays quiet. The way on stands last,
    // as a danger that opens a question: yellow would urge the player to lose
    // edits.
    const download = screen.getByRole('button', { name: 'Download Copy' });
    const replace = screen.getByRole('button', { name: 'Use Server Version' });
    expect(screen.getAllByRole('button')).toEqual([download, replace]);
    expect(download).toHaveAccessibleDescription(
      'Optional, for reference. Can’t be imported.',
    );
    expect(download).not.toHaveClass('bg-accent');
    expect(download).not.toHaveClass('text-danger');
    expect(replace).not.toHaveClass('bg-accent');
    expect(replace).toHaveClass('text-danger');
    expect(card).not.toHaveTextContent(/C-bill|payment/i);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Conflict')).toBeInTheDocument();
  });

  it('says that Use Server Version keeps a waiting battle result before the player clicks', () => {
    const store = useCampaignStore();
    store.getState().enqueueOutcome({
      version: COMBAT_OUTCOME_VERSION,
      matchId: 'conflicted-battle',
      contractId: null,
      scenarioId: 'scenario-1',
      capturedAt: '2026-11-10T00:00:00.000Z',
      endReason: CombatEndReason.ObjectiveMet,
      report: {
        version: 1,
        matchId: 'conflicted-battle',
        winner: GameSide.Player,
        reason: 'objective',
        turnCount: 1,
        units: [],
        mvpUnitId: null,
        log: [],
      },
      unitDeltas: [],
    });
    render(<CampaignSaveStatusCard />);
    expect(
      screen.getByTestId('campaign-conflict-kept-battles'),
    ).toHaveTextContent(
      'Only this browser has the result of 1 battle. Use Server Version keeps it for review.',
    );
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: 'Use Server Version' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use Server Version' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /1 battle result.*review/i,
    );
    expect(
      screen.getByTestId('campaign-conflict-take-server-btn'),
    ).toHaveAccessibleDescription(
      'Only way to resume saving. Discards other local edits.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    act(() => store.getState().markBattleReviewed('conflicted-battle'));
    expect(
      screen.queryByTestId('campaign-conflict-kept-battles'),
    ).not.toBeInTheDocument();

    // Counted here, with no result left to offer again.
    act(() => store.setState({ processedBattleIds: ['long-ago'] }));
    expect(
      screen.getByTestId('campaign-conflict-battle-warning'),
    ).toHaveTextContent(
      'Use Server Version discards the result of 1 battle that only this browser counts',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use Server Version' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /lose 1 battle result/i,
    );
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/keep|review/i);
  });

  it('says which copy is newer', () => {
    useCampaignPersistenceStore.setState({
      conflictServerRecord: buildSerializedCampaign(
        { ...server, updatedAt: '2026-12-25T12:00:00.000Z' },
        'device',
        9,
      ),
    });
    const store = useCampaignStore();
    const changeHere = (updatedAt: string) =>
      store.setState({ campaign: { ...localCampaign, updatedAt } });
    changeHere('2026-12-25T11:00:00.000Z');
    render(<CampaignSaveStatusCard />);
    const local = screen.getByTestId('campaign-pending-write-local');
    const remote = screen.getByTestId('campaign-pending-write-server');
    const line = screen.getByText('Compare Save Details').closest('summary');
    // Said once, for the whole save. The times are there without a verdict.
    const card = screen.getByTestId('campaign-pending-write-conflict');
    expect(line).toHaveTextContent('Server Save Changed Last');
    expect(card.textContent?.match(/changed last|\(newer\)/gi)).toHaveLength(1);
    for (const copy of [local, remote])
      expect(copy).toHaveTextContent(/Last Changed\d/);
    expect(screen.queryByText('Same in Both Saves')).toBeNull();

    act(() => changeHere('2026-12-25T13:00:00.000Z'));
    expect(line).toHaveTextContent('This Browser Changed Last');

    act(() => changeHere('2026-12-25T12:00:00.000Z'));
    expect(line).not.toHaveTextContent('Changed Last');
  });

  it('says that the server has the battle, and speaks only of results it lacks', () => {
    const record = buildSerializedCampaign(server, 'device', 9);
    const battle = { matchId: 'sent-battle' } as never;
    useCampaignPersistenceStore.setState({
      conflictServerRecord: {
        ...record,
        body: {
          ...record.body,
          pendingBattleOutcomes: [
            ...(record.body.pendingBattleOutcomes ?? []),
            battle,
          ],
        },
      },
    });
    const store = useCampaignStore();
    render(<CampaignSaveStatusCard />);
    expect(
      screen.getByTestId('campaign-conflict-server-battles'),
    ).toHaveTextContent(
      "Only the server's version has the result of 1 battle.",
    );

    // The page closed before the answer: both have it, so nothing is lost.
    act(() => store.setState({ pendingBattleOutcomes: [battle] }));
    expect(
      screen.queryByTestId('campaign-conflict-server-battles'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('campaign-conflict-kept-battles'),
    ).not.toBeInTheDocument();
  });

  it('offers a local download and the server version, never an overwrite', () => {
    render(<CampaignSaveStatusCard />);

    expect(
      screen.getByRole('button', { name: 'Use Server Version' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Download Copy' })).toBeEnabled();
    expect(
      screen.queryByTestId('campaign-save-now-btn'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/keep (my|mine|local)/i)).not.toBeInTheDocument();
    // The generic copy tells the player to redo their edits; here nothing
    // was refused, and the edits are still held.
    expect(
      screen.queryByTestId('campaign-save-conflict'),
    ).not.toBeInTheDocument();
  });

  it('explains further edits are unsent and Save now is paused, with a stable link target', () => {
    // A previous over-cap diagnostic must not suggest Save now in conflict.
    useCampaignPersistenceStore.setState({
      flushSkip: {
        reason: 'envelope-over-keepalive-cap',
        campaignId: server.id,
        byteLength: 70_000,
        capBytes: 65_536,
      },
    });
    render(<CampaignSaveStatusCard />);
    act(() => useCampaignPersistenceStore.getState().markDirty());
    expect(screen.getByRole('status')).toHaveTextContent(
      /saving is paused.*only in this browser/i,
    );
    expect(
      screen.getByRole('heading', { name: 'Save Conflict' }),
    ).toHaveAttribute('id', 'campaign-save-status');
    expect(
      screen.queryByRole('button', { name: 'Save Now' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('campaign-flush-skipped'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('compares C-bill records even at the same version and does not claim the server moved on', () => {
    const conflict = useCampaignPersistenceStore.getState().saveConflict!;
    useCampaignPersistenceStore.setState({
      saveConflict: {
        ...conflict,
        localBaseVersion: conflict.currentVersion,
        conflictingFields: ['finances.transactions'],
      },
    });
    useCampaignStore().setState({
      campaign: {
        ...server,
        description: 'Unsaved deployment notes',
        finances: {
          ...server.finances,
          transactions: server.finances.transactions.slice(0, 1),
          balance: new Money(500000),
        },
      },
    });
    render(<CampaignSaveStatusCard />);
    const detail = screen.getByTestId('campaign-pending-write-conflict');
    expect(
      screen.getByRole('heading', { name: 'Saving Paused' }),
    ).toHaveAttribute('id', 'campaign-save-status');
    expect(screen.getByRole('status')).toHaveTextContent(
      'This browser and the server have different C-bill records. Your edits stay here.',
    );
    expect(detail).not.toHaveTextContent(/moved on|nothing was sent|payment/i);
    const table = within(
      screen.getByRole('table', { name: 'C-bill records by save' }),
    );
    expect(
      table.getAllByRole('columnheader').map((cell) => cell.textContent),
    ).toEqual(['Version', 'C-bills', 'Ledger Entries']);
    expect(
      table.getByRole('row', { name: 'This Browser 500,000 1' }),
    ).toBeVisible();
    expect(
      table.getByRole('row', { name: 'Server Save 380,000 2' }),
    ).toBeVisible();
    expect(screen.getByText('Notes Differ')).toBeVisible();
    expect(screen.getByText(/Unsaved deployment notes/)).not.toBeVisible();
    fireEvent.click(screen.getByText('Compare Save Details'));
    expect(screen.getByText(/Unsaved deployment notes/)).toBeVisible();
    // Both saves have the same version and dates. The notes are the only
    // columns left. They must say which copy each note belongs to.
    for (const label of ['This Browser', 'Server Save']) {
      const heading = within(detail).getByRole('heading', { name: label });
      expect(heading).toBeVisible();
      expect(heading.closest('.sr-only')).toBeNull();
    }
    expect(detail).toHaveTextContent(server.description!);
    expect(screen.getByText('Same in Both Saves')).toBeVisible();
    expect(screen.getByText('Save Version')).toBeVisible();
    expect(screen.getByText('Campaign Date')).toBeVisible();
    expect(screen.getByText('Last Changed')).toBeVisible();
    expect(detail).toHaveTextContent(
      /Notes.*This Browser.*Unsaved deployment notes.*Server Save.*Same in Both Saves.*Save Version.*9/,
    );
    expect(
      detail.textContent?.split(dateText(server.currentDate)),
    ).toHaveLength(2);
    expect(
      detail.textContent?.split(new Date(server.updatedAt).toLocaleString()),
    ).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Use Server Version' }));
    const confirmation = within(screen.getByRole('dialog'));
    expect(
      confirmation.getByRole('row', { name: 'Discard My Edits 500,000 1' }),
    ).toBeVisible();
    expect(
      confirmation.getByRole('row', { name: 'Load Server Save 380,000 2' }),
    ).toBeVisible();
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'replace your unsaved changes in this browser, including the notes. This cannot be undone.',
    );
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /for reference only, can’t be imported/i,
    );
    fireEvent.click(confirmation.getByRole('button', { name: 'Cancel' }));
    expect(
      useCampaignStore().getState().campaign?.finances.balance.amount,
    ).toBe(500000);
  });

  it('keeps the C-bill warning even when balances and entry counts are identical', () => {
    const { saveConflict } = useCampaignPersistenceStore.getState();
    if (!saveConflict) throw new Error('Expected a pending conflict');
    useCampaignPersistenceStore.setState({
      saveConflict: {
        ...saveConflict,
        conflictingFields: ['finances.transactions'],
      },
    });
    render(<CampaignSaveStatusCard />);
    expect(screen.getByRole('status')).toHaveTextContent(
      /browser and the server have different C-bill records/i,
    );
    const table = within(
      screen.getByRole('table', { name: 'C-bill records by save' }),
    );
    expect(
      table.getByRole('row', { name: 'Both Copies 380,000 2' }),
    ).toBeVisible();
    expect(table.getAllByRole('row')).toHaveLength(2);
    expect(screen.queryByText('Notes Differ')).toBeNull();
  });

  it.each(['missing', 'wrong envelope', 'wrong body'] as const)(
    'withholds comparison and replacement for a %s server record',
    (kind) => {
      const { saveConflict, conflictServerRecord } =
        useCampaignPersistenceStore.getState();
      if (!saveConflict || !conflictServerRecord)
        throw new Error('Missing conflict fixture');
      useCampaignPersistenceStore.setState({
        saveConflict: {
          ...saveConflict,
          conflictingFields: ['finances.transactions'],
        },
        conflictServerRecord:
          kind === 'missing'
            ? null
            : {
                ...conflictServerRecord,
                campaignId: kind === 'wrong envelope' ? 'unrelated' : server.id,
                body: {
                  ...conflictServerRecord.body,
                  id: kind === 'wrong body' ? 'unrelated' : server.id,
                  description: 'Unrelated notes',
                },
              },
      } as unknown as Partial<
        ReturnType<typeof useCampaignPersistenceStore.getState>
      >);
      render(<CampaignSaveStatusCard />);
      const card = screen.getByTestId('campaign-save-status-card');
      expect(card).not.toHaveTextContent(/C-bill|Unrelated notes/);
      expect(card).toHaveTextContent(/server save is unavailable/i);
      expect(screen.queryByRole('table')).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Use Server Version' }),
      ).toBeNull();
      expect(screen.queryByRole('button', { name: 'Save Now' })).toBeNull();
    },
  );

  it('downloads the current local campaign without sending it, replacing it or exporting the server envelope', () => {
    render(<CampaignSaveStatusCard />);
    const next = { ...localCampaign, name: 'My unsaved campaign' };
    act(() => useCampaignStore().setState({ campaign: next }));
    const fetchMock = jest.spyOn(globalThis, 'fetch');
    fireEvent.click(screen.getByRole('button', { name: 'Download Copy' }));
    expect(downloadTextFile).toHaveBeenCalledTimes(1);
    const [file] = jest.mocked(downloadTextFile).mock.calls[0];
    expect(file.filename).toMatch(/\.json$/);
    expect(file.mimeType).toBe('application/json');
    const body = JSON.parse(file.content);
    expect(body).toMatchObject({
      name: next.name,
      id: next.id,
      currentDate: next.currentDate.toISOString(),
    });
    expect(body).not.toHaveProperty('originDeviceId');
    expect(body).not.toHaveProperty('signIn');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useCampaignStore().getState().campaign).toBe(next);
    expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the local copy on a failed download, with an option to try again', () => {
    jest.mocked(downloadTextFile).mockImplementationOnce(() => {
      throw new Error('Unavailable');
    });
    render(<CampaignSaveStatusCard />);
    const download = screen.getByRole('button', {
      name: 'Download Copy',
    });
    expect(download).toHaveClass('w-full');
    expect(download.parentElement?.parentElement).toHaveClass('grid-cols-2');
    const actions = download.parentElement?.parentElement;
    fireEvent.click(download);
    const message = screen.getByText(/download failed/i);
    expect(message).toBeVisible();
    // In the block of the two buttons, on a row of its own below both notes:
    // it is near the button to press again, and neither button moves.
    expect(actions).toContainElement(
      screen.getByRole('button', { name: 'Retry Download' }),
    );
    expect(actions).toContainElement(message);
    expect(actions?.lastElementChild).toContainElement(message);
    expect(actions?.lastElementChild).toHaveClass('col-span-full');
    expect(actions?.lastElementChild).not.toHaveTextContent(/resume saving/i);
    // Nothing was lost: red stays with the button that discards the edits.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen
        .getAllByRole('status')
        .filter((note) => /keep this tab open.*allow/i.test(note.textContent!)),
    ).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Retry Download' })).toHaveClass(
      'w-full',
    );
    expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
    fireEvent.click(screen.getByRole('button', { name: 'Retry Download' }));
    expect(downloadTextFile).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByText(/download failed|downloaded|download complete/i),
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Download Copy' })).toBeEnabled();
  });

  it('uses one name for each save in the table and in the details', () => {
    const conflict = useCampaignPersistenceStore.getState().saveConflict!;
    useCampaignPersistenceStore.setState({
      saveConflict: {
        ...conflict,
        conflictingFields: ['finances.transactions'],
      },
    });
    useCampaignStore().setState({
      campaign: {
        ...localCampaign,
        finances: { ...localCampaign.finances, balance: new Money(500000) },
      },
    });
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByText('Compare Save Details'));
    const names = within(
      screen.getByRole('table', { name: 'C-bill records by save' }),
    )
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent);
    expect(names).toEqual(['This Browser', 'Server Save']);
    for (const name of names)
      expect(screen.getByRole('heading', { name: name! })).toBeVisible();
  });

  it('offers the download inside the question, and answers a failed one there', () => {
    jest.mocked(downloadTextFile).mockImplementationOnce(() => {
      throw new Error('Unavailable');
    });
    const held = useCampaignStore().getState().campaign;
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Use Server Version' }));
    const dialog = within(screen.getByRole('dialog'));
    const download = dialog.getByRole('button', { name: 'Download Copy' });
    expect(download).toHaveAccessibleDescription(
      'For reference only, can’t be imported.',
    );
    fireEvent.click(download);
    expect(dialog.getByRole('status')).toHaveTextContent(/download failed/i);
    expect(screen.getAllByText(/download failed/i)).toHaveLength(1);

    fireEvent.click(dialog.getByRole('button', { name: 'Retry Download' }));
    expect(downloadTextFile).toHaveBeenCalledTimes(2);
    expect(dialog.queryByRole('status')).toBeNull();
    // A copy settles nothing: the question and both campaigns are still there.
    expect(
      dialog.getByRole('button', { name: 'Discard My Edits' }),
    ).toBeEnabled();
    expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
    expect(useCampaignStore().getState().campaign).toBe(held);
  });

  it('keeps launch resync from bypassing the choice, even when the player cancels', async () => {
    useCampaignPersistenceStore.getState().reportLaunchConflict({
      code: 'STALE_REVISION',
      reason: 'The campaign moved on',
      activeHead: { branchId: 'main', revision: 7, effectiveGeneration: 1 },
      resyncAction: 'resync-to-active-head',
    });
    render(<CampaignSaveStatusCard />);
    expect(screen.queryByTestId('campaign-launch-resync-btn')).toBeNull();
    expect(
      screen.getByTestId('campaign-launch-conflict'),
    ).not.toHaveTextContent(/resync to launch/i);
    const choose = () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Use Server Version' }),
      );
    choose();
    expect(
      screen.getByRole('dialog', { name: 'Discard My Edits?' }),
    ).toHaveTextContent(/in this browser\. This cannot be undone/i);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
    expect(useCampaignStore().getState().campaign?.currentDate).toEqual(
      localCampaign.currentDate,
    );
    choose();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Discard My Edits' }));
    });
    expect(useCampaignStore().getState().campaign?.currentDate).toEqual(
      server.currentDate,
    );
    expect(useCampaignPersistenceStore.getState().saveState).toBe('saved');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Server save loaded.');
    expect(
      screen.getByRole('heading', { name: 'Campaign Saved' }),
    ).toBeVisible();
    expect(
      screen.getByTestId('campaign-last-saved').querySelector('time'),
    ).toHaveAttribute(
      'datetime',
      useCampaignPersistenceStore.getState().metadata.lastSavedAt,
    );
    expect(screen.getByTestId('campaign-save-status-card')).toHaveTextContent(
      /Loaded Balance.*380,000 C-bills.*Ledger Entries.*2/,
    );
    expect(screen.getByRole('button', { name: 'Save Now' })).not.toHaveClass(
      'bg-accent',
    );
    // The loaded facts are there to be checked, so nothing is quiet yet, also
    // without the refused launch.
    act(() => useCampaignPersistenceStore.getState().clearLaunchConflict());
    expect(screen.getByRole('button', { name: 'Save Now' })).toHaveClass(
      'border-edge-press',
    );
    act(() => useCampaignPersistenceStore.getState().markDirty());
    expect(screen.queryByText(/server save loaded/i)).toBeNull();
    expect(screen.queryByText(/380,000 C-bills/)).toBeNull();
  });

  it('reports an error if opening the server copy fails and lets the player try again', async () => {
    const held = useCampaignStore().getState().campaign;
    jest
      .spyOn(
        useCampaignPersistenceStore.getState(),
        'resolveConflictTakeServer',
      )
      .mockRejectedValueOnce(new Error('Could not load record'));
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Use Server Version' }));
    // The question asks for what its button does.
    expect(
      screen.getByRole('dialog', { name: 'Discard My Edits?' }),
    ).toBeVisible();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Discard My Edits' }));
    });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/could not open the server save/i);
    expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
    expect(useCampaignStore().getState().campaign).toBe(held);
    const replace = screen.getByRole('button', { name: 'Use Server Version' });
    expect(replace).toBeEnabled();
    expect(replace.parentElement?.parentElement).toContainElement(alert);
  });

  it.each([
    {
      kind: 'an edit',
      change: () => useCampaignPersistenceStore.getState().markDirty(),
    },
    {
      kind: 'another server record',
      change: () =>
        useCampaignPersistenceStore.setState({
          conflictServerRecord: buildSerializedCampaign(server, 'device', 10),
        }),
    },
  ])(
    'discards nothing when $kind arrives just before the player confirms',
    async ({ change }) => {
      const held = useCampaignStore().getState().campaign;
      render(<CampaignSaveStatusCard />);
      const ask = () =>
        fireEvent.click(
          screen.getByRole('button', { name: 'Use Server Version' }),
        );
      const confirm = () =>
        screen.getByRole('button', { name: 'Discard My Edits' }).click();
      ask();
      // Both in one step: the question is still on the screen at the click.
      await act(async () => {
        change();
        confirm();
      });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(useCampaignStore().getState().campaign).toBe(held);
      expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');

      ask();
      await act(async () => confirm());
      expect(useCampaignStore().getState().campaign?.currentDate).toEqual(
        server.currentDate,
      );
    },
  );

  it('closes the question if the copy the player was considering changes', () => {
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Use Server Version' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    act(() => useCampaignPersistenceStore.getState().markDirty());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
  });

  it('closes the question if a different server record arrives', () => {
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Use Server Version' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    act(() =>
      useCampaignPersistenceStore.setState({
        conflictServerRecord: buildSerializedCampaign(server, 'device', 10),
      }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useCampaignStore().getState().campaign?.currentDate).toEqual(
      localCampaign.currentDate,
    );
  });

  /** Each fact of one copy, as the label and value a screen reader pairs. */
  const factsOf = (copy: HTMLElement) =>
    within(copy)
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
  const notesSection = () => screen.getByRole('region', { name: 'Notes' });

  it.each([
    {
      kind: 'long local',
      here: `Rotate the lance. ${'W'.repeat(200)}`,
      there: 'Hold the line.',
    },
    { kind: 'absent local', here: undefined, there: 'Hold the line.' },
    { kind: 'empty server', here: 'Rotate the lance.', there: '' },
  ])(
    'names each copy once, above its own name, notes and times ($kind notes)',
    ({ here, there }) => {
      const { saveConflict } = useCampaignPersistenceStore.getState();
      const changedHere = '2026-12-25T13:00:00.000Z';
      const changedThere = '2026-12-25T12:00:00.000Z';
      useCampaignStore().setState({
        campaign: {
          ...localCampaign,
          name: 'Renamed Here',
          description: here,
          updatedAt: changedHere,
        },
      });
      useCampaignPersistenceStore.setState({
        saveConflict: {
          ...saveConflict!,
          conflictingFields: ['finances.transactions'],
        },
        conflictServerRecord: buildSerializedCampaign(
          { ...server, description: there, updatedAt: changedThere },
          'device',
          9,
        ),
      });
      render(<CampaignSaveStatusCard />);
      expect(screen.getByText('Notes Differ')).toBeVisible();
      fireEvent.click(screen.getByText('Compare Save Details'));

      const local = screen.getByTestId('campaign-pending-write-local');
      const remote = screen.getByTestId('campaign-pending-write-server');
      // The C-bill table is the only other place that names the copies.
      expect(
        screen
          .getAllByText(/^(This Browser|Server|Server Save)$/)
          .filter((label) => !label.closest('table, .sr-only')),
      ).toEqual([
        within(local).getByRole('heading', { name: 'This Browser' }),
        within(remote).getByRole('heading', { name: 'Server Save' }),
      ]);
      expect(local).toHaveTextContent('Based on version 7');
      expect(remote).toHaveTextContent('version 9 · newer');
      expect(factsOf(local)).toEqual([
        ['Name', 'Renamed Here'],
        ['Last Changed', new Date(changedHere).toLocaleString()],
        ['Campaign Date', dateText(localCampaign.currentDate)],
      ]);
      expect(factsOf(remote)).toEqual([
        ['Name', server.name],
        ['Last Changed', new Date(changedThere).toLocaleString()],
        ['Campaign Date', dateText(server.currentDate)],
      ]);
      expect(factsOf(notesSection())).toEqual([
        ['This Browser Notes', here ? expect.stringContaining(here) : 'None'],
        ['Server Save Notes', there || 'None'],
      ]);
    },
  );

  it('keeps the notes with their copy when only the versions differ besides', () => {
    useCampaignStore().setState({
      campaign: { ...server, description: 'Unsaved deployment notes' },
    });
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByText('Compare Save Details'));
    expect(factsOf(notesSection())).toEqual([
      ['This Browser Notes', 'Unsaved deployment notes'],
      ['Server Save Notes', server.description],
    ]);
    expect(screen.getByText('Same in Both Saves')).toBeVisible();
  });

  it('names an equal date once, however different the notes and times are', () => {
    useCampaignStore().setState({
      campaign: {
        ...server,
        description: 'Unsaved deployment notes',
        updatedAt: '2026-12-25T13:00:00.000Z',
      },
    });
    render(<CampaignSaveStatusCard />);
    const day = dateText(server.currentDate);
    const detail = screen.getByTestId('campaign-pending-write-conflict');
    expect(detail.textContent?.split(day)).toHaveLength(2);
    expect(detail).toHaveTextContent(`Same in Both SavesCampaign Date${day}`);
    expect(
      factsOf(screen.getByTestId('campaign-pending-write-local')).map(
        ([label]) => label,
      ),
    ).toEqual(['Last Changed']);
  });

  const LONG = `Rotate the lance. ${'Hold the ridge. '.repeat(20)}`.trim();
  const noteHere = (description: string, there = server.description) =>
    act(() => {
      useCampaignPersistenceStore.setState({
        conflictServerRecord: buildSerializedCampaign(
          { ...server, description: there },
          'device',
          9,
        ),
      });
      useCampaignStore().setState({ campaign: { ...server, description } });
    });
  const fullNotesButton = (source = 'This Browser') =>
    screen.getByRole('button', { name: `Show Full Notes, ${source}` });
  /** What a narrow screen shows of a text: no hidden part, but the ellipsis. */
  const shortText = (note: Element) => {
    const copy = note.cloneNode(true) as Element;
    for (const part of copy.querySelectorAll('.max-\\[1200px\\]\\:hidden'))
      part.remove();
    for (const part of copy.querySelectorAll('[class*="after:content"]'))
      part.textContent = '…';
    return copy.textContent;
  };
  const noteOf = (button: HTMLElement) => button.previousElementSibling!;
  const compareOpen = () => {
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByText('Compare Save Details'));
  };

  it('cuts only a long note, with its own button right under it', () => {
    noteHere(LONG);
    compareOpen();
    const show = fullNotesButton();
    expect(screen.getAllByRole('button', { name: /notes/i })).toEqual([show]);
    const note = noteOf(show);
    // In the browser's own column, not in the one of the short server note.
    const [here, there] = within(notesSection()).getAllByRole('definition');
    expect(here).toContainElement(show);
    expect(there).toHaveTextContent(server.description!);
    expect(show).toHaveAttribute('aria-controls', note.id);
    expect(show).toHaveAttribute('aria-expanded', 'false');
    // It ends after a whole word, never with a full stop and three more dots.
    expect(shortText(note)).toMatch(/[a-z]…$/);
    expect(LONG).toContain(shortText(note)!.slice(0, -1));
    expect(shortText(note)!.length).toBeLessThanOrEqual(91);
    // A wide screen, and a search of the page, have the whole text.
    expect(note.textContent).toBe(LONG);

    fireEvent.click(show);
    expect(show).toHaveAttribute('aria-expanded', 'true');
    expect(show).toHaveAccessibleName('Show Less, This Browser');
    expect(shortText(note)).toBe(LONG);
    fireEvent.click(show);
    expect(shortText(note)).toMatch(/…$/);

    // Notes that fit are never cut, so nothing offers to show the rest.
    noteHere('Hold the ridge.');
    expect(shortText(screen.getByText('Hold the ridge.'))).toBe(
      'Hold the ridge.',
    );
    expect(screen.queryByRole('button', { name: /notes|less/i })).toBeNull();
  });

  it('ends a cut note after a whole word, wherever the cut falls', () => {
    noteHere(LONG);
    compareOpen();
    // One sentence is 16 letters long, so the cut meets each of them once.
    for (let shift = 1; shift <= 16; shift++) {
      const text = `${'x'.repeat(shift)} ${LONG}`;
      noteHere(text);
      const short = shortText(noteOf(fullNotesButton()))!;
      expect(short).toMatch(/[a-z]…$/);
      expect(text.startsWith(short.slice(0, -1))).toBe(true);
      expect(text[short.length - 1]).toMatch(/[ .]/);
    }
  });

  it('gives two long notes one button each, and each opens its own', () => {
    noteHere(LONG, 'Pay the crew at noon. '.repeat(12).trim());
    compareOpen();
    const [here, there] = [fullNotesButton(), fullNotesButton('Server Save')];
    fireEvent.click(there);
    expect(there).toHaveAttribute('aria-expanded', 'true');
    expect(here).toHaveAttribute('aria-expanded', 'false');
    expect(shortText(noteOf(here))).toMatch(/…$/);
    fireEvent.click(here);
    fireEvent.click(there);
    expect(here).toHaveAttribute('aria-expanded', 'true');
    expect(there).toHaveAttribute('aria-expanded', 'false');
  });

  it('cuts a note of many short lines, and one that is a single long word', () => {
    noteHere('Alpha\nBravo\nCharlie\nDelta\nEcho\nFoxtrot', '');
    compareOpen();
    expect(shortText(noteOf(fullNotesButton()))).toBe(
      'Alpha\nBravo\nCharlie\nDelta…',
    );
    noteHere('W'.repeat(200), '');
    expect(shortText(noteOf(fullNotesButton()))).toBe(`${'W'.repeat(90)}…`);
  });

  it('shows what two long notes share once, and marks the words that differ', () => {
    const start = 'Rotate the lance. '.repeat(15);
    const end = ' Refit at Galatea. Pay the crew.';
    noteHere(
      `${start}Hold ridge 214 until dawn.${end}`,
      `${start}Hold ridge 241 until dawn.${end}`,
    );
    compareOpen();
    // Only the long shared part is cut; the difference is always in view.
    const show = fullNotesButton('Both Saves');
    expect(screen.getAllByRole('button', { name: /notes/i })).toEqual([show]);
    expect(noteOf(show).textContent).toBe(start.trim());
    expect(factsOf(notesSection()).slice(1)).toEqual([
      ['This Browser Notes', 'Hold ridge 214 until dawn.'],
      ['Server Save Notes', 'Hold ridge 241 until dawn.'],
      ['Notes · Same in Both', end.trim()],
    ]);
    expect(
      Array.from(notesSection().querySelectorAll('mark'), (mark) =>
        mark.textContent?.trim(),
      ),
    ).toEqual(['214', '241']);
  });

  it('starts a short view near a difference that is late in one long sentence', () => {
    const lead = 'march past the river and '.repeat(12);
    const tail = ' the ridge until the relief arrives'.repeat(6);
    noteHere(`${lead}hold${tail}`, `${lead}withdraw${tail}`);
    compareOpen();
    const show = fullNotesButton();
    const text = shortText(noteOf(show))!;
    expect(text).toMatch(/^….{1,32}hold .*[a-z]…$/);
    expect(text.length).toBeLessThanOrEqual(93);
    fireEvent.click(show);
    expect(shortText(noteOf(show))).toBe(`${lead}hold${tail}`);
  });

  it('marks all of a long change, also the part that a narrow screen cuts', () => {
    const lead = 'march past the river and '.repeat(10);
    const change = 'cross at the old bridge or '.repeat(7);
    noteHere(`${lead}${change}hold`, `${lead}hold`);
    compareOpen();
    const marks = noteOf(fullNotesButton()).querySelectorAll('mark');
    expect(marks).toHaveLength(2);
    expect(Array.from(marks, (mark) => mark.textContent).join('')).toBe(change);
  });

  it('marks nothing in notes that merely end in the same word', () => {
    noteHere('Rotate the scout lance before dawn.', 'Pay the crew at dawn.');
    compareOpen();
    expect(notesSection().querySelector('mark')).toBeNull();
  });

  it('says where an added sentence is missing', () => {
    noteHere('Hold the ridge. Then withdraw.', 'Hold the ridge.');
    compareOpen();
    expect(factsOf(notesSection())).toEqual([
      ['Notes · Same in Both', 'Hold the ridge.'],
      ['This Browser Notes', 'Then withdraw.'],
      ['Server Save Notes', 'Not in the server save'],
    ]);
  });

  it('gives the reason when notes with the same words differ', () => {
    noteHere(
      'Hold the ridge.\nThen withdraw.',
      'Hold the ridge. Then withdraw.',
    );
    compareOpen();
    expect(screen.getByText('Notes Differ')).toBeVisible();
    expect(notesSection()).toHaveTextContent(
      'Notes · Same in BothHold the ridge. Then withdraw.Only spaces or line breaks differ.',
    );
  });

  it('shortens the notes again when the comparison closes', async () => {
    noteHere(LONG);
    render(<CampaignSaveStatusCard />);
    const compare = screen.getByText('Compare Save Details');
    fireEvent.click(compare);
    const details = compare.closest('details')!;
    fireEvent.click(fullNotesButton());
    // Opening must not undo the click, only closing.
    fireEvent(details, new Event('toggle'));
    expect(screen.getByRole('button', { name: /^Show Less/ })).toBeVisible();
    fireEvent.click(compare);
    expect(details).not.toHaveAttribute('open');
    fireEvent(details, new Event('toggle'));
    fireEvent.click(compare);
    expect(fullNotesButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('never opens other notes because the ones before them were open', () => {
    noteHere(LONG);
    render(<CampaignSaveStatusCard />);
    fireEvent.click(screen.getByText('Compare Save Details'));
    fireEvent.click(fullNotesButton());
    noteHere(`${LONG} Then withdraw.`);
    expect(fullNotesButton()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(fullNotesButton());
    noteHere(`${LONG} Then withdraw.`, 'The server changed.');
    expect(fullNotesButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([true, false])(
    'puts each fact in the same row of both copies (read only: %s)',
    (readOnly) => {
      useCampaignStore().setState({
        campaign: { ...localCampaign, name: 'Renamed Here' },
      });
      render(<CampaignSaveStatusCard readOnly={readOnly} />);
      const rowsOf = (testId: string) =>
        within(screen.getByTestId(testId))
          .getAllByText(/^(Name|Campaign Date)$/)
          .map((term) => [term.textContent, term.parentElement?.style.gridRow]);
      const remote = rowsOf('campaign-pending-write-server');
      expect(remote).toEqual([
        ['Name', expect.stringMatching(/^1\b/)],
        ['Campaign Date', expect.stringMatching(/^2\b/)],
      ]);
      expect(rowsOf('campaign-pending-write-local')).toEqual(
        // The card names the local campaign itself when it is read only.
        readOnly ? remote.slice(1) : remote,
      );
    },
  );

  it('takes no room for two columns when nothing differs', () => {
    const { saveConflict } = useCampaignPersistenceStore.getState();
    useCampaignStore().setState({ campaign: server });
    useCampaignPersistenceStore.setState({
      saveConflict: { ...saveConflict!, localBaseVersion: 9 },
    });
    compareOpen();
    expect(screen.queryByRole('heading', { name: 'This Browser' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Notes' })).toBeNull();
    expect(screen.getByText('Same in Both Saves')).toBeVisible();
  });

  it('leaves the notes out of a read-only comparison', () => {
    useCampaignStore().setState({
      campaign: { ...localCampaign, description: 'Unsaved deployment notes' },
    });
    render(<CampaignSaveStatusCard readOnly />);
    expect(
      screen.getByTestId('campaign-pending-write-conflict'),
    ).not.toHaveTextContent(/notes/i);
  });

  it('reads the local date live, so it stays true if the player keeps playing', () => {
    render(<CampaignSaveStatusCard />);
    act(() => {
      useCampaignStore()
        .getState()
        .switchCampaign({
          ...localCampaign,
          currentDate: new Date('3025-12-25T00:00:00.000Z'),
        });
    });
    expect(
      screen.getByTestId('campaign-pending-write-local'),
    ).toHaveTextContent(dateText('3025-12-25T00:00:00.000Z'));
  });
});

describe('CampaignSaveStatusCard after a failed co-op save', () => {
  const hosted = {
    ...buildPopulatedCampaign(),
    coopSession: createHostCoopSession('ROOM01', 'match-1'),
  };
  const HINT = 'Changes since the last save were undone.';
  const card = () => screen.getByTestId('campaign-save-status-card');
  const saveNow = () => screen.queryByRole('button', { name: 'Save Now' });
  const name = () => useCampaignStore().getState().campaign?.name;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    localStorage.clear();
    resetCampaignStore();
    useCampaignStore().getState().switchCampaign(hosted);
    registerCampaignStoreAccessor(() => useCampaignStore());
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignPersistenceStore.getState().initializeCreatedCampaign(hosted.id);
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    resetCampaignStore();
  });

  const save = () =>
    act(async () => {
      await useCampaignPersistenceStore.getState().saveCampaign();
    });

  /** The server stores what it is sent. */
  function online(): void {
    fetchMock.mockImplementation(async (_url, init) => {
      const { envelope, baseVersion } = JSON.parse(String(init.body));
      return answer(200, { ...envelope, version: baseVersion + 1 });
    });
  }

  function edit(next: string): void {
    act(() => {
      useCampaignStore().setState({ campaign: { ...hosted, name: next } });
      useCampaignPersistenceStore.getState().markDirty();
    });
  }

  it('says that the changes were undone, and offers Save Now again once there is something to save', async () => {
    online();
    await save();
    edit('Edited');
    fetchMock.mockRejectedValue(new Error('network down'));
    render(<CampaignSaveStatusCard />);
    await save();

    expect(name()).toBe(hosted.name);
    expect(screen.getByRole('heading')).toHaveTextContent('Save Failed');
    expect(
      screen.getByText(
        `${HINT} Check the shared campaign before repeating them.`,
      ),
    ).toBeVisible();
    expect(screen.getByText('network down')).toBeVisible();
    expect(card()).not.toHaveTextContent(/offline|local to this browser/);
    expect(saveNow()).toBeNull();

    edit('Edited again');
    expect(card()).not.toHaveTextContent(HINT);
    expect(card()).toHaveTextContent('Edits are local to this browser.');
    online();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save Now' }));
    });
    expect(name()).toBe('Edited again');
    expect(screen.getByRole('heading')).toHaveTextContent('Campaign Saved');
    expect(card()).not.toHaveTextContent(HINT);
  });

  it('keeps Save Now for a campaign that was never saved, which still has its changes', async () => {
    edit('First Company');
    fetchMock.mockRejectedValue(new Error('network down'));
    render(<CampaignSaveStatusCard />);
    await save();

    expect(name()).toBe('First Company');
    expect(card()).toHaveTextContent('Edits are local to this browser.');
    expect(card()).not.toHaveTextContent(/undone|not kept/);
    online();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save Now' }));
    });
    expect(
      JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).envelope.body.name,
    ).toBe('First Company');
    expect(screen.getByRole('heading')).toHaveTextContent('Campaign Saved');
  });

  it('does not claim that anything was undone when a clean campaign could not be saved', async () => {
    online();
    await save();
    fetchMock.mockRejectedValue(new Error('network down'));
    render(<CampaignSaveStatusCard />);
    await save();
    expect(card()).toHaveTextContent('Save Failed');
    expect(card()).not.toHaveTextContent(/undone/);
    expect(saveNow()).toBeEnabled();
  });

  it('asks for the server version first when the campaign changed elsewhere', async () => {
    online();
    await save();
    edit('Edited');
    fetchMock.mockResolvedValue(
      answer(409, {
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 5,
        current: buildSerializedCampaign(hosted, 'other-device', 5),
      }),
    );
    render(<CampaignSaveStatusCard />);
    await save();

    expect(screen.getByText(HINT)).toBeVisible();
    expect(screen.getByTestId('campaign-save-conflict')).toHaveTextContent(
      /on another device\. Use Server Version, then make your changes again\.$/,
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Use Server Version' }),
      );
    });
    expect(card()).toHaveTextContent('Campaign Saved');
    expect(card()).not.toHaveTextContent(HINT);
  });

  it('gives a read-only campaign no order to change it', async () => {
    online();
    await save();
    edit('Edited');
    fetchMock.mockRejectedValue(new Error('network down'));
    render(<CampaignSaveStatusCard readOnly />);
    await save();
    expect(card()).toHaveTextContent('network down');
    expect(card()).not.toHaveTextContent(
      /undone|make them again|before repeating|reconnect and retry/i,
    );
  });
});

describe('CampaignSaveStatusCard explicit clean save', () => {
  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    resetCampaignStore();
  });

  it('Save now writes a clean campaign through the real persistence action', async () => {
    const campaign = buildPopulatedCampaign();
    resetCampaignStore();
    useCampaignStore().getState().switchCampaign(campaign);
    registerCampaignStoreAccessor(() => useCampaignStore());
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignPersistenceStore
      .getState()
      .initializeCreatedCampaign(campaign.id);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => buildSerializedCampaign(campaign, 'server-device', 1),
    } as Response);
    render(<CampaignSaveStatusCard />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('campaign-save-now-btn'));
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/campaigns/${campaign.id}`,
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      baseVersion: 0,
      envelope: { campaignId: campaign.id },
    });
    await waitFor(() => {
      expect(useCampaignPersistenceStore.getState().baseVersion).toBe(1);
      expect(screen.getByText('Saved', { exact: true })).toBeInTheDocument();
    });
  });
});
