/**
 * A force holding a unit the saved campaign keeps at home is no pick: a
 * standing one stops counting and a new one is refused, until the repair.
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { nowIso } from '@/types/multiplayer/Protocol';

import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { openRouteFixture } from './coopMissionCreate.harness';

class WireSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
}

/** Save the campaign with the host's cockpit broken, or repaired. */
function saveCockpit(campaignId: string, broken: boolean): void {
  const read = readCampaign(campaignId);
  assert.equal(read.kind, 'ok');
  if (read.kind !== 'ok') return;
  const state = {
    ...createInitialCombatState({
      unitId: 'unit-host',
      armorPerLocation: { center_torso: 30 },
      structurePerLocation: { center_torso: 20, head: 3 },
    }),
    destroyedComponents: broken
      ? [
          {
            location: 'head',
            slot: 2,
            componentType: 'cockpit',
            name: 'Cockpit',
            destroyedAt: 'match-1',
          },
        ]
      : [],
  };
  const { record } = read;
  const unitCombatStates = {
    ...record.body.unitCombatStates,
    'unit-host': state,
  };
  assert.equal(
    saveCampaign(
      { ...record, body: { ...record.body, unitCombatStates } },
      record.version,
    ).kind,
    'ok',
  );
}

describe('co-op pick of a force holding a unit that stays home', () => {
  let fixture: Awaited<ReturnType<typeof openRouteFixture>>;

  beforeEach(async () => {
    fixture = await openRouteFixture();
  });
  afterEach(async () => {
    await fixture.close();
    jest.restoreAllMocks();
  });

  const deploying = () =>
    fixture.entry
      .getParticipationRecords('mission-1')
      .map((record) => record.force?.id)
      .sort();

  it('stops counting after the damage and counts again after the repair', () => {
    expect(deploying()).toEqual(['force-guest', 'force-host']);
    saveCockpit(fixture.entry.campaignId, true);
    expect(deploying()).toEqual(['force-guest']);
    saveCockpit(fixture.entry.campaignId, false);
    expect(deploying()).toEqual(['force-guest', 'force-host']);
  });

  it('is refused on the connection, then taken after the repair', async () => {
    saveCockpit(fixture.entry.campaignId, true);
    const socket = new WireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry: getCampaignHostRegistry(),
      matchId: fixture.entry.matchId,
      verifiedPlayerId: fixture.host.playerId,
      logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
      replicaStore: null,
    });
    socket.emit(
      'message',
      JSON.stringify({
        kind: 'CampaignJoin',
        matchId: fixture.entry.matchId,
        ts: nowIso(),
        playerId: fixture.host.playerId,
        role: 'host',
        roomCode: fixture.entry.roomCode ?? undefined,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    const pickHostForce = async (): Promise<readonly string[]> => {
      socket.sent.length = 0;
      socket.emit(
        'message',
        JSON.stringify({
          kind: 'CampaignParticipation',
          matchId: fixture.entry.matchId,
          ts: nowIso(),
          playerId: fixture.host.playerId,
          participation: {
            missionId: 'mission-2',
            forceId: 'force-host',
            choice: 'deploy',
          },
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      return socket.sent.flatMap((message) =>
        message.kind === 'Error'
          ? [`${message.code} ${message.reason}`]
          : message.kind === 'CampaignParticipation'
            ? [message.participation.choice]
            : [],
      );
    };

    expect(await pickHostForce()).toEqual(['INVALID_INTENT unit-stays-home']);
    saveCockpit(fixture.entry.campaignId, false);
    expect(await pickHostForce()).toEqual(['deploy']);
  });
});
