/** A campaign's game master stays host when they drop. */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import {
  migrateHostIfNeeded,
  type IHostMigrationContext,
} from '@/lib/multiplayer/server/reconnection/HostMigration';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import {
  WARM_RECONNECT_GM,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
  warmReconnectMeta,
} from '../../__tests__/warmReconnectMatch.test-helpers';

const CAMPAIGN_ID = 'camp-gm-host';
const MATCH_ID = WARM_RECONNECT_MATCH_ID;
const HOST_ID = WARM_RECONNECT_GM;
const OPP_ID = WARM_RECONNECT_GUEST;

/** Active 1v1 meta. WHY: D4 only migrates in-flight matches. */
function baseMeta(coop: boolean): IMatchMeta {
  return {
    ...warmReconnectMeta,
    ...(coop
      ? {
          coopCampaign: {
            campaignId: CAMPAIGN_ID,
            state: createEmptyCampaignState(CAMPAIGN_ID),
          },
        }
      : {}),
  };
}

async function makeCtx(options: {
  readonly coop: boolean;
  readonly bindGm: boolean;
}): Promise<{
  store: InMemoryMatchStore;
  ctx: IHostMigrationContext;
  broadcasts: IServerMessage[];
}> {
  const store = new InMemoryMatchStore({ quiet: true });
  await store.createMatch(baseMeta(options.coop));
  if (options.bindGm) {
    store.bindCampaignSessionParticipant({
      campaignId: CAMPAIGN_ID,
      sessionId: MATCH_ID,
      participantId: HOST_ID,
      seat: 'gm',
      boundAt: '2026-09-03T00:00:00.000Z',
    });
  }
  const broadcasts: IServerMessage[] = [];
  const ctx: IHostMigrationContext = {
    matchId: MATCH_ID,
    store,
    connectedSince: () => new Map([[OPP_ID, 1_000]]),
    broadcast: (message) => {
      broadcasts.push(message);
    },
  };
  return { store, ctx, broadcasts };
}

describe('HostMigration campaign GM refusal', () => {
  it('leaves hostPlayerId unchanged and broadcasts no HostMigrated when the dropped host is the campaign GM', async () => {
    const { store, ctx, broadcasts } = await makeCtx({
      coop: true,
      bindGm: true,
    });

    const result = await migrateHostIfNeeded(ctx, HOST_ID);
    const meta = await store.getMatchMeta(MATCH_ID);

    expect(result).toEqual({ migrated: false, reason: 'campaign-gm' });
    expect(meta.hostPlayerId).toBe(HOST_ID);
    expect(broadcasts.some((message) => message.kind === 'HostMigrated')).toBe(
      false,
    );
  });

  it('still migrates a dropped host who is not a GM', async () => {
    const { store, ctx, broadcasts } = await makeCtx({
      coop: false,
      bindGm: false,
    });

    const result = await migrateHostIfNeeded(ctx, HOST_ID);
    const meta = await store.getMatchMeta(MATCH_ID);

    expect(result).toEqual({
      migrated: true,
      newHostPlayerId: OPP_ID,
      previousHostPlayerId: HOST_ID,
    });
    expect(meta.hostPlayerId).toBe(OPP_ID);
    expect(broadcasts.some((message) => message.kind === 'HostMigrated')).toBe(
      true,
    );
  });

  it('still migrates a co-op match with no GM row recorded', async () => {
    const { store, ctx, broadcasts } = await makeCtx({
      coop: true,
      bindGm: false,
    });

    const result = await migrateHostIfNeeded(ctx, HOST_ID);
    const meta = await store.getMatchMeta(MATCH_ID);

    expect(result.migrated).toBe(true);
    expect(meta.hostPlayerId).toBe(OPP_ID);
    expect(broadcasts.some((message) => message.kind === 'HostMigrated')).toBe(
      true,
    );
  });
});
