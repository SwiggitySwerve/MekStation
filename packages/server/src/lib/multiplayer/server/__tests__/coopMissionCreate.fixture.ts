import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type {
  IMatchConfig,
  IMatchCoopCampaignRegistration,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';

import {
  loadAircraftForces,
  loadRatedForces,
  loadVehicleForces,
} from '@/constants/scenario/rats/factionForces';
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import {
  appendCampaignGenesis,
  authoritativeStateFromSerializedCampaign,
} from '@/lib/campaign/authority/campaignSourceGenesis';
import { sharedCampaignRules } from '@/lib/campaign/authority/sharedCampaignRules';
import {
  missionBattleTerms,
  selectBattleOpponents,
} from '@/lib/campaign/encounter/battleOpponents';
import { enemyLancesOf } from '@/lib/campaign/encounter/enemyLances';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { loadStarMap } from '@/lib/starmap/starMap';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { encodeTokenForWire } from '@/types/multiplayer/Player';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import type { ICampaignHostRegistryEntry } from '../CampaignHostRegistry';

import { canonicalTokenPayload } from '../auth';

export const FIXTURE_AT = '2026-09-27T00:00:00.000Z';

/** A unit's combat state with its cockpit destroyed. */
export function brokenCockpit(unitId: string) {
  return {
    ...createInitialCombatState({
      unitId,
      armorPerLocation: { center_torso: 30 },
      structurePerLocation: { center_torso: 20, head: 3 },
    }),
    destroyedComponents: [
      {
        location: 'head',
        slot: 2,
        componentType: 'cockpit',
        name: 'Cockpit',
        destroyedAt: 'match-1',
      },
    ],
  };
}

export async function loadOpponentTables(): Promise<void> {
  await Promise.all([
    loadStarMap(),
    loadRatedForces(),
    loadVehicleForces(),
    loadAircraftForces(),
  ]);
}

/**
 * The enemy of the default fixture's mission against the units that deploy.
 * Needs `loadOpponentTables`.
 */
export function expectedOpponents(
  campaignId: string,
  missionId: string,
  playerRefs: readonly string[] = ['atlas-as7-d', 'marauder-mad-3r'],
): readonly {
  readonly unitId: string;
  readonly unitRef: string;
  readonly side: 'opponent';
  readonly startAboard?: string;
}[] {
  const { missions, currentDate, options } = buildPopulatedCampaign();
  const opponentId = (index: number) =>
    `coop-opponent:${createHash('sha256')
      .update(JSON.stringify([campaignId, missionId, index]))
      .digest('hex')}`;
  return selectBattleOpponents({
    battle: missionBattleTerms(missionId, missions.get(missionId), currentDate),
    equipment: undefined,
    lances: enemyLancesOf(options, undefined),
    playerBV: fieldedBattleValue(
      campaignId,
      playerRefs.map((unitRef) => ({ unitRef })),
    ),
    playerUnits: playerRefs.length,
    seed: `${campaignId}:${missionId}`,
  }).map((unit, index) => ({
    unitId: opponentId(index),
    unitRef: unit.unitRef,
    side: 'opponent' as const,
    ...(unit.ridesIn !== undefined && {
      startAboard: opponentId(unit.ridesIn),
    }),
  }));
}

// The server assigns passengers. An opponent assertion in a request
// contains only the unit identity, even when the stored unit rides aboard.
export function opponentAssertion({
  unitId,
  unitRef,
}: Pick<IMatchUnitBootstrapEntry, 'unitId' | 'unitRef'>) {
  return { unitId, unitRef, side: 'opponent' as const };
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
    /** A third force of one unit, for a third player. */
    readonly ally?: boolean;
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
  const allyIds = options.ally ? ['unit-ally'] : [];
  const unitIds = [...hostIds, ...guestIds, ...allyIds];
  const campaign = {
    ...base,
    id: campaignId,
    rootForceId: 'force-host',
    forces: new Map([
      ['force-host', { ...template, id: 'force-host', unitIds: hostIds }],
      ['force-guest', { ...template, id: 'force-guest', unitIds: guestIds }],
      ...(options.ally
        ? [
            [
              'force-ally',
              { ...template, id: 'force-ally', unitIds: allyIds },
            ] as const,
          ]
        : []),
    ]),
  };
  const envelope = buildSerializedCampaign(campaign, 'p1a-fixture', 0, {
    campaignId,
    units: unitIds.map((unitId, index) => ({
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
    pilots: unitIds.map((unitId) => ({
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
}

export async function acceptFixtureParticipation(
  entry: ICampaignHostRegistryEntry,
  contributors: readonly IFixtureContribution[],
  missionId = 'mission-1',
): Promise<void> {
  for (const { playerId, forceId, choice } of contributors) {
    const bound = bindCampaignSessionParticipant({
      campaignId: entry.campaignId,
      sessionId: entry.matchId,
      participantId: playerId,
      seat: playerId === entry.hostPlayerId ? 'gm' : 'player',
      boundAt: FIXTURE_AT,
    });
    assert.ok(bound.kind === 'bound' || bound.kind === 'already-bound');
    const chosen = await entry.host.chooseMissionForce({
      actorId: playerId,
      pick: { missionId, playerId, forceId, choice },
      isParticipant: () => true,
    });
    assert.ok(chosen.ok);
  }
}

/** Keep launch fixtures on the same review protocol as real participants. */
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
  const allyIds = state.forceUnits?.['force-ally'] ?? [];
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
        ...(allyIds.length > 0
          ? [
              {
                forceId: 'force-ally',
                choice: 'deploy' as const,
                unitIds: [...allyIds],
              },
            ]
          : []),
      ],
    },
    unitBootstrap: [...hostIds, ...guestIds, ...allyIds].map((unitId) => {
      const unitRef = state.rosterUnits[unitId]?.unitRef;
      assert.ok(unitRef);
      return { unitId, unitRef, side: 'player' as const };
    }),
  };
}
