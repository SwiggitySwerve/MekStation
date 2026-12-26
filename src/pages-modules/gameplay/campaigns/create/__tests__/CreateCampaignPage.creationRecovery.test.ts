import type { NextRouter } from 'next/router';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { ensureCampaignUnitMaxStates } from '@/stores/campaign/campaignUnitMaxStates';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

import {
  forgetFailedCreation,
  resetCampaignCreationSubmitState,
  submitCampaignCreation,
} from '../CreateCampaignPage.submit';

jest.mock('@/stores/campaign/campaignUnitMaxStates', () => ({
  ensureCampaignUnitMaxStates: jest.fn(async () => undefined),
}));

describe('campaign wizard creation recovery', () => {
  let puts: {
    url: string;
    envelope: SerializedCampaign;
    baseVersion: number;
  }[];
  let failSave: boolean;

  beforeEach(() => {
    localStorage.clear();
    resetCampaignCreationSubmitState();
    useCampaignPersistenceStore.getState().reset();
    useCampaignRosterStore.getState().reset();
    resetCampaignStore();
    puts = [];
    failSave = false;
    jest
      .mocked(ensureCampaignUnitMaxStates)
      .mockReset()
      .mockResolvedValue(undefined);
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body)) as {
        envelope: SerializedCampaign;
        baseVersion: number;
      };
      puts.push({ url, ...body });
      return {
        ok: !failSave,
        status: failSave ? 500 : 200,
        json: async () => ({ ...body.envelope, version: body.baseVersion + 1 }),
      } as Response;
    });
  });

  afterEach(() => {
    useCampaignPersistenceStore.getState().reset();
    resetCampaignCreationSubmitState();
    resetCampaignStore();
    jest.restoreAllMocks();
  });

  function input() {
    const push = jest.fn().mockResolvedValue(true);
    return {
      campaignType: CampaignType.MERCENARY,
      description: '',
      startDate: '3025-01-01',
      name: 'Recovery Co.',
      pilotAssignments: { 'unit-a': 'pilot-a', 'unit-b': 'pilot-b' },
      router: { push } as unknown as NextRouter,
      selectedPilots: [
        { id: 'pilot-a', name: 'One' },
        { id: 'pilot-b', name: 'Two' },
      ],
      selectedPreset: CampaignPreset.STANDARD,
      selectedUnits: [
        { id: 'unit-a', name: 'Locust', tonnage: 20, unitRef: 'locust-lct-1v' },
        { id: 'unit-b', name: 'Locust', tonnage: 20, unitRef: 'locust-lct-1v' },
      ],
      setIsSubmitting: jest.fn(),
      setLocalError: jest.fn(),
      showToast: jest.fn(),
      store: useCampaignStore(),
    };
  }

  it('repopulates after entering the pilots fails instead of saving an empty roster', async () => {
    const createPilots = jest
      .spyOn(usePilotStore.getState(), 'createPilots')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(['vault-a', 'vault-b']);
    const submission = input();

    await submitCampaignCreation(submission);
    expect(puts).toHaveLength(0);
    expect(submission.router.push).not.toHaveBeenCalled();
    expect(submission.showToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'success' }),
    );

    await submitCampaignCreation(submission);

    expect(createPilots).toHaveBeenCalledTimes(2);
    expect(puts).toHaveLength(1);
    expect(
      puts[0].envelope.body.rosterProjection?.units.map((unit) => unit.pilotId),
    ).toEqual(['vault-a', 'vault-b']);
    expect(
      puts[0].envelope.body.rosterProjection?.pilots.map(
        (pilot) => pilot.pilotId,
      ),
    ).toEqual(['vault-a', 'vault-b']);
    expect(submission.router.push).toHaveBeenCalledTimes(1);
  });

  it('hires the first pilots on the campaign start date', async () => {
    jest
      .spyOn(usePilotStore.getState(), 'createPilots')
      .mockResolvedValueOnce(['vault-a', 'vault-b']);

    await submitCampaignCreation(input());

    const start = useCampaignStore().getState().campaign?.campaignStartDate;
    expect(start).toBeDefined();
    expect(
      useCampaignRosterStore.getState().pilots.map((pilot) => pilot.hireDate),
    ).toEqual([start, start]);
  });

  it('reuses the complete campaign after a save failure without registering pilots again', async () => {
    const createPilots = jest
      .spyOn(usePilotStore.getState(), 'createPilots')
      .mockResolvedValueOnce(['vault-a', 'vault-b']);
    const submission = input();
    failSave = true;
    await submitCampaignCreation(submission);
    const first = puts[0].envelope;
    expect(submission.router.push).not.toHaveBeenCalled();

    failSave = false;
    await submitCampaignCreation(submission);

    expect(createPilots).toHaveBeenCalledTimes(1);
    expect(puts[1].envelope.campaignId).toBe(first.campaignId);
    expect(puts[1].envelope.body.rosterProjection).toEqual(
      first.body.rosterProjection,
    );
    expect(puts[1].envelope.body.rootForceId).toBe(first.body.rootForceId);
    expect(submission.router.push).toHaveBeenCalledTimes(1);
  });

  it('saves the current choices after a save failure, as the same campaign', async () => {
    const createPilots = jest
      .spyOn(usePilotStore.getState(), 'createPilots')
      .mockResolvedValueOnce(['vault-a', 'vault-b'])
      .mockResolvedValueOnce(['vault-c']);
    const deletePilot = jest
      .spyOn(usePilotStore.getState(), 'deletePilot')
      .mockResolvedValue(true);
    const updatePilot = jest
      .spyOn(usePilotStore.getState(), 'updatePilot')
      .mockResolvedValue(true);
    const submission = input();
    failSave = true;
    await submitCampaignCreation(submission);
    const first = puts[0].envelope;

    failSave = false;
    await submitCampaignCreation({
      ...submission,
      name: 'Renamed Co.',
      campaignType: CampaignType.CLAN,
      description: 'Now a Clan',
      startDate: '3050-01-01',
      pilotAssignments: { 'unit-b': 'pilot-c' },
      selectedPilots: [
        submission.selectedPilots[1],
        { id: 'pilot-c', name: 'Three' },
      ],
      selectedUnits: [submission.selectedUnits[1]],
    });

    // Nobody is entered in the vault twice, and the one left out is gone.
    expect(deletePilot.mock.calls).toEqual([['vault-a']]);
    expect(updatePilot.mock.calls).toEqual([
      ['vault-b', { name: 'MechWarrior 1' }],
    ]);
    expect(
      createPilots.mock.calls.map(([options]) =>
        options.map(({ identity }) => identity.name),
      ),
    ).toEqual([['MechWarrior 1', 'MechWarrior 2'], ['MechWarrior 2']]);
    const { envelope, baseVersion } = puts[puts.length - 1];
    expect(envelope.campaignId).toBe(first.campaignId);
    expect(baseVersion).toBe(puts[0].baseVersion);
    const { body } = envelope;
    expect(body).toMatchObject({
      name: 'Renamed Co.',
      campaignType: CampaignType.CLAN,
      description: 'Now a Clan',
    });
    expect(JSON.stringify(body.currentDate)).toContain('3050-01-01');
    expect(body.rosterProjection?.pilots.map((one) => one.pilotId)).toEqual([
      'vault-b',
      'vault-c',
    ]);
    expect(
      body.rosterProjection?.units.map((one) => [one.unitId, one.pilotId]),
    ).toEqual([['unit-b', 'vault-c']]);
    const forces = useCampaignStore()
      .getState()
      .getForcesStore()!
      .getState()
      .getAllForces();
    expect(forces.map((force) => force.unitIds)).toEqual([['unit-b']]);
    expect(submission.router.push).toHaveBeenCalledTimes(1);
  });

  it('leaves the campaign alone once the player has left the page', async () => {
    jest
      .spyOn(usePilotStore.getState(), 'createPilots')
      .mockResolvedValueOnce(['vault-a', 'vault-b'])
      .mockResolvedValueOnce(['vault-c', 'vault-d']);
    failSave = true;
    await submitCampaignCreation(input());
    const first = puts[0].envelope.campaignId;

    // It is saved later and played; then the player makes another.
    failSave = false;
    await useCampaignPersistenceStore.getState().saveCampaign();
    forgetFailedCreation();
    await submitCampaignCreation({ ...input(), name: 'Second Co.' });

    const last = puts[puts.length - 1].envelope;
    expect(last.body.name).toBe('Second Co.');
    expect(last.campaignId).not.toBe(first);
  });

  it('repopulates after maxima preparation fails partway through assembly', async () => {
    const createPilots = jest
      .spyOn(usePilotStore.getState(), 'createPilots')
      .mockResolvedValueOnce(['vault-a'])
      .mockResolvedValue([]);
    jest
      .mocked(ensureCampaignUnitMaxStates)
      .mockRejectedValueOnce(new Error('Preparation failed'))
      .mockResolvedValueOnce(undefined);
    const submission = {
      ...input(),
      selectedPilots: [{ id: 'pilot-a', name: 'One' }],
    };

    await submitCampaignCreation(submission);
    expect(puts).toHaveLength(0);
    expect(submission.router.push).not.toHaveBeenCalled();

    await submitCampaignCreation(submission);

    expect(createPilots.mock.calls.map(([{ length }]) => length)).toEqual([
      1, 0,
    ]);
    expect(puts[0].envelope.body.rosterProjection?.pilots).toHaveLength(1);
    expect(puts[0].envelope.body.rosterProjection?.units).toHaveLength(2);
  });

  it('creates after viewing clean A using B in both the request URL and body', async () => {
    const store = useCampaignStore();
    const alphaId = store.getState().createCampaign('Alpha', 'mercenary');
    useCampaignPersistenceStore.setState({
      campaignId: alphaId,
      baseVersion: 8,
      saveState: 'saved',
    });
    const submission = { ...input(), selectedPilots: [] };

    await submitCampaignCreation(submission);

    expect(puts).toHaveLength(1);
    const put = puts[0];
    expect(put.envelope.campaignId).not.toBe(alphaId);
    expect(put.url).toBe(`/api/campaigns/${put.envelope.campaignId}`);
    expect(put.baseVersion).toBe(0);
  });

  it('surfaces dirty-A refusal through the wizard error channel without replacing A', async () => {
    const store = useCampaignStore();
    store.getState().createCampaign('Alpha', 'mercenary');
    useCampaignPersistenceStore.getState().markDirty();
    const alpha = store.getState();
    const submission = { ...input(), selectedPilots: [] };

    await submitCampaignCreation(submission);

    expect(store.getState()).toBe(alpha);
    expect(submission.setLocalError).toHaveBeenCalledWith(
      'Your current campaign is still saving. Try again in a moment.',
    );
    expect(submission.router.push).not.toHaveBeenCalled();
    expect(puts).toHaveLength(0);
  });
});
