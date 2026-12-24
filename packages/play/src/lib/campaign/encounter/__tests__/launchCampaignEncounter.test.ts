/**
 * Tests for the campaign-linked encounter launch path.
 *
 * Per `add-campaign-combat-loop` task 3.3: launching a generated
 * encounter produces a campaign-linked session; the linkage fields
 * round-trip to the session.
 */

import { describe, expect, it } from '@jest/globals';

import type { ICampaignEncounterLauncherService } from '@/lib/campaign/encounter/launchCampaignEncounter';
import type { IEncounter } from '@/types/encounter';

import { launchCampaignEncounter } from '@/lib/campaign/encounter/launchCampaignEncounter';
import {
  EncounterStatus,
  PilotSkillTemplate,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeCampaignEncounter(overrides?: Partial<IEncounter>): IEncounter {
  return {
    id: 'enc-scn-1',
    name: 'Garrison: Hesperus II: Standup',
    description: 'Campaign scenario.',
    status: EncounterStatus.Ready,
    playerForce: {
      forceId: 'force-alpha',
      forceName: 'Alpha Lance',
      totalBV: 0,
      unitCount: 4,
    },
    opForConfig: {
      targetBV: 4500,
      pilotSkillTemplate: PilotSkillTemplate.Regular,
    },
    mapConfig: {
      radius: 8,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '3025-06-15T00:00:00.000Z',
    updatedAt: '3025-06-15T00:00:00.000Z',
    campaignMeta: {
      campaignId: 'campaign-1',
      contractId: 'contract-1',
      scenarioId: 'scn-1',
    },
    ...overrides,
  };
}

/**
 * A fake encounter service that records every call so the test can
 * assert linkage threading without standing up the SQLite repository.
 */
function makeFakeService(): {
  service: ICampaignEncounterLauncherService;
  calls: {
    created: { name: string }[];
    launched: {
      id: string;
      options?: {
        campaignId?: string | null;
        contractId?: string | null;
        scenarioId?: string | null;
      };
    }[];
    playerForceSet: { id: string; forceId: string }[];
  };
} {
  const calls = {
    created: [] as { name: string }[],
    launched: [] as {
      id: string;
      options?: {
        campaignId?: string | null;
        contractId?: string | null;
        scenarioId?: string | null;
      };
    }[],
    playerForceSet: [] as { id: string; forceId: string }[],
  };
  const repoId = 'encounter-repo-1';
  let gameSessionId: string | undefined;

  const service: ICampaignEncounterLauncherService = {
    createEncounter(input) {
      calls.created.push({ name: input.name });
      return { success: true, id: repoId };
    },
    updateEncounter() {
      return { success: true, id: repoId };
    },
    setPlayerForce(id, forceId) {
      calls.playerForceSet.push({ id, forceId });
      return { success: true, id };
    },
    async launchEncounter(id, options) {
      calls.launched.push({ id, options });
      gameSessionId = 'game-session-xyz';
      return { success: true, id };
    },
    getEncounter(id) {
      return {
        ...makeCampaignEncounter(),
        id,
        status: EncounterStatus.Launched,
        gameSessionId,
      };
    },
  };
  return { service, calls };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('launchCampaignEncounter', () => {
  it('retains and reuses the configured encounter after a failed launch', async () => {
    const { service, calls } = makeFakeService();
    const progress: { encounterId?: string } = {};
    const launch = jest
      .fn(service.launchEncounter)
      .mockResolvedValueOnce({ success: false, error: 'launch failed' });
    const retryService = { ...service, launchEncounter: launch };
    await launchCampaignEncounter(
      makeCampaignEncounter(),
      retryService,
      progress,
    );
    expect(progress.encounterId).toBe('encounter-repo-1');
    expect(
      (
        await launchCampaignEncounter(
          makeCampaignEncounter(),
          retryService,
          progress,
        )
      ).success,
    ).toBe(true);
    expect(calls.created).toHaveLength(1);
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it.each([
    'createEncounter',
    'updateEncounter',
    'setPlayerForce',
    'launchEncounter',
  ] as const)('preserves the id and error when %s fails', async (operation) => {
    const { service, calls } = makeFakeService();
    const failure = { success: false, error: `${operation} failed` };
    const failing = { ...service, [operation]: () => failure };
    const result = await launchCampaignEncounter(
      makeCampaignEncounter(),
      failing,
    );
    expect(result).toEqual({
      ...failure,
      ...(operation === 'createEncounter'
        ? {}
        : { encounterId: 'encounter-repo-1' }),
    });
    expect(calls.launched).toHaveLength(0);
  });

  it.each([EncounterStatus.Launched, EncounterStatus.Completed])(
    'leaves a %s encounter that a hosted create returned as it is',
    async (status) => {
      const { service, calls } = makeFakeService();
      const update = jest.fn(service.updateEncounter);
      const result = await launchCampaignEncounter(makeCampaignEncounter(), {
        ...service,
        createMayReturnLaunched: true,
        updateEncounter: update,
        getEncounter: (id) => ({
          ...makeCampaignEncounter(),
          id,
          status,
          gameSessionId: 'shared-match',
        }),
      });

      expect(result).toEqual({
        success: true,
        encounterId: 'encounter-repo-1',
        gameSessionId: 'shared-match',
      });
      expect(calls.created).toHaveLength(1);
      expect(update).not.toHaveBeenCalled();
      expect(calls.launched).toEqual([]);
    },
  );

  it('launching a generated encounter produces a campaign-linked session', async () => {
    const { service, calls } = makeFakeService();
    const result = await launchCampaignEncounter(
      makeCampaignEncounter(),
      service,
    );

    expect(result.success).toBe(true);
    expect(result.gameSessionId).toBe('game-session-xyz');
    expect(result.encounterId).toBe('encounter-repo-1');
    expect(calls.created).toHaveLength(1);
    expect(calls.launched).toHaveLength(1);
  });

  it('the campaign linkage fields round-trip to the launch call', async () => {
    const { service, calls } = makeFakeService();
    await launchCampaignEncounter(makeCampaignEncounter(), service);

    expect(calls.launched[0].options).toEqual({
      campaignId: 'campaign-1',
      contractId: 'contract-1',
      scenarioId: 'scn-1',
    });
  });

  it('attaches the player force when the bridge resolved one', async () => {
    const { service, calls } = makeFakeService();
    await launchCampaignEncounter(makeCampaignEncounter(), service);
    expect(calls.playerForceSet).toEqual([
      { id: 'encounter-repo-1', forceId: 'force-alpha' },
    ]);
  });

  it('skips force assignment when the encounter has no player force', async () => {
    const { service, calls } = makeFakeService();
    await launchCampaignEncounter(
      makeCampaignEncounter({ playerForce: undefined }),
      service,
    );
    expect(calls.playerForceSet).toHaveLength(0);
    expect(calls.launched).toHaveLength(1);
  });

  it('fails when the encounter has no campaign linkage', async () => {
    const { service } = makeFakeService();
    const result = await launchCampaignEncounter(
      makeCampaignEncounter({ campaignMeta: undefined }),
      service,
    );
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/campaignMeta/);
  });

  it('surfaces a launch failure from the service', async () => {
    const { service } = makeFakeService();
    const failing: ICampaignEncounterLauncherService = {
      ...service,
      async launchEncounter() {
        return { success: false, error: 'force not found' };
      },
    };
    const result = await launchCampaignEncounter(
      makeCampaignEncounter(),
      failing,
    );
    expect(result.success).toBe(false);
    expect(result.error).toBe('force not found');
  });
});
