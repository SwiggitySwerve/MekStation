import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';

import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type {
  IMatchConfig,
  IMatchCoopCampaignRegistration,
} from '@/lib/multiplayer/server/IMatchStore';

import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import {
  appendCampaignGenesis,
  authoritativeStateFromSerializedCampaign,
} from '@/lib/campaign/authority/campaignSourceGenesis';
import { sharedCampaignRules } from '@/lib/campaign/authority/sharedCampaignRules';
import { selectOpponentUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.forceUnits';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { admitCampaignParticipation } from '@/lib/multiplayer/server/authorizeCampaignParticipation';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { claimCampaignSessionForce } from '@/services/campaignPersistence/CampaignSessionForceClaimStore';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { encodeTokenForWire } from '@/types/multiplayer/Player';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import type { ICampaignHostRegistryEntry } from '../CampaignHostRegistry';

import { canonicalTokenPayload } from '../auth';

export const FIXTURE_AT = '2026-09-27T00:00:00.000Z';

export function expectedOpponents(
  campaignId: string,
  missionId: string,
  count: number,
): readonly {
  readonly unitId: string;
  readonly unitRef: string;
  readonly side: 'opponent';
}[] {
  return selectOpponentUnits({ count, seed: `${campaignId}:${missionId}` }).map(
    (unit, index) => ({
      unitId: `coop-opponent:${createHash('sha256')
        .update(JSON.stringify([campaignId, missionId, index]))
        .digest('hex')}`,
      unitRef: unit.unitRef,
      side: 'opponent' as const,
    }),
  );
}

export function archiveRouteFixture(root: string): void {
  const archive = process.env.P2B_EVIDENCE_DIR;
  if (!archive) return;
  mkdirSync(archive, { recursive: true });
  cpSync(root, path.join(archive, path.basename(root)), {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
}

export function fixtureIdentity(): {
  readonly playerId: string;
  readonly wireToken: string;
} {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const bytes = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const playerId = derivePlayerId(bytes);
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  const wireToken = encodeTokenForWire({
    playerId,
    issuedAt,
    expiresAt,
    publicKey: bytes.toString('base64'),
    signature: sign(
      null,
      Buffer.from(canonicalTokenPayload({ playerId, issuedAt, expiresAt })),
      privateKey,
    ).toString('base64'),
  });
  return { playerId, wireToken };
}

export async function seedCoopCampaign(
  campaignId: string,
  options: {
    readonly counts?: readonly [number, number];
    readonly firstUnitId?: string;
    readonly firstUnitRef?: string;
  } = {},
): Promise<ReturnType<typeof authoritativeStateFromSerializedCampaign>> {
  const base = buildPopulatedCampaign();
  const template = Array.from(base.forces.values())[0];
  assert.ok(template);
  const counts = options.counts ?? [1, 1];
  const hostIds = Array.from({ length: counts[0] }, (_, i) =>
    i === 0 ? (options.firstUnitId ?? 'unit-host') : `unit-host-${i}`,
  );
  const guestIds = Array.from({ length: counts[1] }, (_, i) =>
    i === 0 ? 'unit-guest' : `unit-guest-${i}`,
  );
  const campaign = {
    ...base,
    id: campaignId,
    rootForceId: 'force-host',
    forces: new Map([
      ['force-host', { ...template, id: 'force-host', unitIds: hostIds }],
      ['force-guest', { ...template, id: 'force-guest', unitIds: guestIds }],
    ]),
  };
  const envelope = buildSerializedCampaign(campaign, 'p1a-fixture', 0, {
    campaignId,
    units: [...hostIds, ...guestIds].map((unitId, index) => ({
      unitId,
      unitRef:
        index < hostIds.length
          ? (options.firstUnitRef ?? 'atlas-as7-d')
          : 'marauder-mad-3r',
      unitSource: 'canonical' as const,
      unitName: unitId,
      pilotId: `pilot-${unitId}`,
      chassisVariant: 'Fixture',
      readiness: 'Ready',
    })),
    pilots: [...hostIds, ...guestIds].map((unitId) => ({
      pilotId: `pilot-${unitId}`,
      pilotName: unitId,
      status: CampaignPilotStatus.Active,
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 0,
      wounds: 0,
      recoveryTime: 0,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
      hireDate: '3025-01-01T00:00:00.000Z',
    })),
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  assert.equal(saveCampaign(envelope, 0).kind, 'ok');
  const genesis = await appendCampaignGenesis(
    new SQLiteEventJournal(getSQLiteService().getDatabase(), () => FIXTURE_AT),
    writeCampaignMigrationMarker,
    { envelope, occurredAt: FIXTURE_AT },
  );
  assert.equal(genesis.kind, 'genesis-appended');
  return authoritativeStateFromSerializedCampaign(envelope);
}

export function vesselRequest(
  state: Awaited<ReturnType<typeof seedCoopCampaign>>,
): {
  readonly config: IMatchConfig;
  readonly layout: '1v1';
  readonly hostSeatKind: 'spectator';
  readonly coopCampaign: IMatchCoopCampaignRegistration;
} {
  return {
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1' as const,
    hostSeatKind: 'spectator' as const,
    coopCampaign: { campaignId: state.campaignId, state },
  };
}

export interface IFixtureContribution {
  readonly playerId: string;
  readonly forceId: string;
  readonly choice: 'deploy' | 'command-hq';
  readonly claim?: boolean;
  readonly publish?: boolean;
}

export function acceptFixtureParticipation(
  entry: ICampaignHostRegistryEntry,
  contributors: readonly IFixtureContribution[],
  missionId = 'mission-1',
): void {
  for (const contributor of contributors) {
    const bound = bindCampaignSessionParticipant({
      campaignId: entry.campaignId,
      sessionId: entry.matchId,
      participantId: contributor.playerId,
      seat: contributor.playerId === entry.hostPlayerId ? 'gm' : 'player',
      boundAt: FIXTURE_AT,
    });
    assert.ok(bound.kind === 'bound' || bound.kind === 'already-bound');
    const admitted = admitCampaignParticipation({
      matchId: entry.matchId,
      currentRevision: entry.revision,
      acknowledgedRevision: entry.revision,
      verifiedPlayerId: contributor.playerId,
      hostPlayerId: entry.hostPlayerId,
      forceUnits: entry.host.getState().forceUnits ?? {},
      records: entry.getParticipationRecords(missionId),
      payload: {
        missionId,
        forceId: contributor.forceId,
        choice: contributor.choice,
      },
    });
    assert.ok(admitted.ok);
    if (contributor.claim !== false) {
      const claimed = claimCampaignSessionForce({
        campaignId: entry.campaignId,
        sessionId: entry.matchId,
        missionId,
        forceId: contributor.forceId,
        participantId: contributor.playerId,
        claimedAt: FIXTURE_AT,
      });
      assert.ok(claimed.kind === 'claimed' || claimed.kind === 'already-held');
    }
    if (contributor.publish !== false)
      entry.publishParticipation(admitted.record);
  }
}

/** Keep launch fixtures on the same review protocol as real participants.
 * @spec openspec/specs/coop-campaign-sync/spec.md */
export async function reviewFixtureRules(
  entry: ICampaignHostRegistryEntry,
  participants: readonly string[],
) {
  const review = { kind: 'ReviewHouseRules' } as const;
  const gm = await sharedCampaignRules(entry, entry.hostPlayerId, review);
  if (gm.offerId === null) {
    assert.ok(gm.editHead);
    await sharedCampaignRules(entry, entry.hostPlayerId, {
      kind: 'SetHouseRules',
      commandId: 'fixture-defaults',
      selection: DEFAULT_HOUSE_RULES_DRAFT,
      expected: gm.editHead,
    });
  }
  for (const id of new Set([entry.hostPlayerId, ...participants])) {
    const view = await sharedCampaignRules(entry, id, review);
    assert.ok(view.offerId);
    const acknowledged = await sharedCampaignRules(entry, id, {
      kind: 'AcknowledgeHouseRules',
      offerId: view.offerId,
      digest: reviewHouseRules(view.selection).digest,
    });
    assert.ok(acknowledged.reviewed);
  }
}

export function missionRequest(
  entry: ICampaignHostRegistryEntry,
  missionId = 'mission-1',
): CreateCoopMissionMatchBody {
  const head = resolveCampaignLaunchHead(
    campaignLaunchHeadPorts(),
    entry.campaignId,
  );
  assert.ok(head.kind === 'head');
  const state = entry.host.getState();
  const hostIds = state.forceUnits?.['force-host'] ?? [];
  const guestIds = state.forceUnits?.['force-guest'] ?? [];
  return {
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1' as const,
    coopCampaign: {
      campaignId: entry.campaignId,
      sessionId: entry.matchId,
      missionId,
      expectedHead: {
        branchId: head.branchId,
        revision: head.revision,
        effectiveGeneration: head.effectiveGeneration,
      },
      contributions: [
        { forceId: 'force-host', choice: 'deploy', unitIds: [...hostIds] },
        { forceId: 'force-guest', choice: 'deploy', unitIds: [...guestIds] },
      ],
    },
    unitBootstrap: [...hostIds, ...guestIds].map((unitId) => {
      const unitRef = state.rosterUnits[unitId]?.unitRef;
      assert.ok(unitRef);
      return { unitId, unitRef, side: 'player' as const };
    }),
  };
}
