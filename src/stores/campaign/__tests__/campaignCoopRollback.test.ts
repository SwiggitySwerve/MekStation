/**
 * What the store knows after a co-op save failed: whether unsaved changes were
 * taken back, and that a campaign with no saved copy still has them. The
 * message to the player says the same.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { toast } from '@/components/shared/Toast';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { areChangesUndone } from '../campaignSaveState';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  jsonResponse,
  registerStubCampaignStore,
} from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const hosted: ICampaign = {
  ...buildPopulatedCampaign(),
  coopSession: createHostCoopSession('ROOM12', 'match-1'),
};
const persistence = () => useCampaignPersistenceStore.getState();
const undone = () => areChangesUndone(persistence());

describe('a co-op save that fails', () => {
  let live: ReturnType<typeof registerStubCampaignStore>;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(toast).mockClear();
    live = registerStubCampaignStore(hosted);
    persistence().reset();
    useCampaignRosterStore.getState().reset();
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    persistence().reset();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const row = (campaign: ICampaign, version: number) =>
    buildSerializedCampaign(campaign, 'device', version);
  const answer = (campaign: ICampaign, version: number) =>
    fetchMock.mockResolvedValue(jsonResponse(200, row(campaign, version)));
  const offline = () => fetchMock.mockRejectedValue(new Error('network down'));

  function edit(name: string): void {
    live.getState().updateCampaign({ name });
    persistence().markDirty();
  }

  async function saveFirst(): Promise<void> {
    answer(hosted, 1);
    await persistence().saveCampaign();
  }

  async function undoAnEdit(): Promise<void> {
    await saveFirst();
    edit('Edited');
    offline();
    await persistence().saveCampaign();
    expect(live.getState().campaign?.name).toBe(hosted.name);
    expect(persistence()).toMatchObject({ saveState: 'error', dirty: false });
    expect(undone()).toBe(true);
  }

  it('says that unsaved changes were undone only when some were', async () => {
    await undoAnEdit();

    await saveFirst();
    offline();
    await persistence().saveCampaign();
    expect(persistence()).toMatchObject({ saveState: 'error', dirty: false });
    expect(undone()).toBe(false);

    await persistence().loadCampaign(hosted.id);
    expect(persistence()).toMatchObject({ saveState: 'error', dirty: false });
    expect(undone()).toBe(false);
  });

  it('keeps the changes of a campaign never saved before as unsaved', async () => {
    edit('First Company');
    offline();
    await persistence().saveCampaign();
    expect(live.getState().campaign?.name).toBe('First Company');
    expect(persistence()).toMatchObject({ saveState: 'error', dirty: true });
    expect(undone()).toBe(false);

    answer({ ...hosted, name: 'First Company' }, 1);
    await persistence().saveCampaign();
    expect(
      JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).envelope.body.name,
    ).toBe('First Company');
    expect(persistence()).toMatchObject({ saveState: 'saved', dirty: false });
  });

  it('tells the player that a change was rolled back only when one was', async () => {
    const told = () =>
      jest.mocked(toast).mock.calls.map(([shown]) => shown.message);
    edit('First Company');
    offline();
    await persistence().saveCampaign({ quiet: true });
    expect(told()).toEqual([]);
    await persistence().saveCampaign();
    expect(told()).toEqual([
      'Co-op campaign save failed: network down. Your changes are not saved.',
    ]);

    jest.mocked(toast).mockClear();
    await undoAnEdit();
    expect(told()).toEqual([
      'Co-op campaign save failed: network down. Your local change was rolled back.',
    ]);
  });

  it('does not report lost edits when saving an unchanged campaign fails', async () => {
    await saveFirst();
    offline();
    await persistence().saveCampaign();
    expect(undone()).toBe(false);
    expect(
      jest.mocked(toast).mock.calls.map(([shown]) => shown.message),
    ).toEqual(['Co-op campaign save failed: network down.']);
  });

  it('says so for a save refused because the campaign changed elsewhere', async () => {
    await saveFirst();
    edit('Edited');
    const current = row({ ...hosted, description: 'Saved elsewhere' }, 2);
    fetchMock.mockResolvedValue(
      jsonResponse(409, {
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 2,
        current,
      }),
    );
    await persistence().saveCampaign();
    expect(persistence()).toMatchObject({
      saveState: 'conflict',
      dirty: false,
    });
    expect(undone()).toBe(true);

    await persistence().resolveConflictTakeServer();
    expect(undone()).toBe(false);
  });

  const other = { ...hosted, id: 'another-campaign' };
  it.each<[string, () => unknown]>([
    ['a later edit', () => edit('Edited again')],
    ['a successful save', saveFirst],
    [
      'a newer server copy',
      () => {
        answer(hosted, 2);
        return persistence().loadCampaign(hosted.id);
      },
    ],
    [
      'another campaign',
      () => {
        answer(other, 1);
        return persistence().loadCampaign(other.id);
      },
    ],
    [
      'another campaign that does not open',
      () => persistence().loadCampaign(other.id),
    ],
    [
      'a cancelled creation',
      () => persistence().restoreAfterFailedCreation(persistence()),
    ],
    ['a reset', () => persistence().reset()],
  ])('stops saying so after %s', async (_name, next) => {
    await undoAnEdit();
    await next();
    expect(undone()).toBe(false);
  });

  it('holds an edit made after the rollback, and says so again if that one is undone', async () => {
    await undoAnEdit();
    edit('Edited again');
    expect(persistence()).toMatchObject({ saveState: 'error', dirty: true });
    await persistence().saveCampaign();
    expect(live.getState().campaign?.name).toBe(hosted.name);
    expect(undone()).toBe(true);
  });

  it('still says so when a failed day puts its own copies back afterwards', async () => {
    await undoAnEdit();
    // Restoring writes the campaign, which the wiring marks as an edit.
    persistence().markDirty();
    persistence().restoreDirtyAfterRollback(false);
    expect(persistence().dirty).toBe(false);
    expect(undone()).toBe(true);
  });
});
