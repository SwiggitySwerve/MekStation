/**
 * Pilots in a hosted match keep their abilities: from the create body,
 * through the durable store and the host's own bootstrap, into the to-hit
 * number, and across a server restart from the recorded events.
 */

import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IAttackDeclaredPayload,
  IGameCreatedPayload,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  CreateCoopMissionMatchBodySchema,
  CreateMultiplayerMatchBodySchema,
} from '@/lib/api/securitySchemas';
import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { DurableMatchStore } from '../DurableMatchStore';
import { MatchHostRegistry } from '../MatchHostRegistry';
import { recoverStoredMatchSession } from '../matchUnitBootstrap';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';

const ATTACKER = 'player-atlas';
const TARGET = 'opponent-atlas';
const LRM = 'atlas-as7-d-lrm-20-1';

const UNITS = [
  { unitId: ATTACKER, unitRef: 'atlas-as7-d', side: 'player' },
  { unitId: TARGET, unitRef: 'atlas-as7-d', side: 'opponent' },
] as const;

const PICKS = {
  abilities: ['sniper', 'weapon_specialist', 'edge_when_tac', 'not-an-ability'],
  designatedWeaponType: 'AC/20',
};

function createBody(attacker: Record<string, unknown>): unknown {
  return {
    layout: '1v1',
    config: { mapRadius: 8, turnLimit: 8 },
    unitBootstrap: [{ ...UNITS[0], ...attacker }, UNITS[1]],
  };
}

describe('hosted match pilot abilities', () => {
  const realFetch = global.fetch;
  let dir: string;
  let store: DurableMatchStore;
  let registry: MatchHostRegistry;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'hosted-abilities-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'journal.db') }).initialize();
    store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
    registry = new MatchHostRegistry({ store });
    global.fetch = (async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const body = readFileSync(
        path.join(process.cwd(), 'public', decodeURIComponent(url.pathname)),
        'utf8',
      );
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(body) as unknown,
      } as Response;
    }) as typeof fetch;
  });

  afterEach(async () => {
    registry._reset();
    global.fetch = realFetch;
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  /**
   * Stores a validated create body as a launched 1v1 match, plays it to the
   * weapon-attack phase, restarts the server if asked, and fires one LRM-20.
   */
  async function fire(
    matchId: string,
    attacker: Record<string, unknown>,
    restart = false,
  ) {
    const body = CreateMultiplayerMatchBodySchema.parse(createBody(attacker));
    const at = '2026-12-23T00:00:00.000Z';
    const meta: IMatchMeta = {
      matchId,
      hostPlayerId: 'host',
      playerIds: ['host', 'guest'],
      sideAssignments: [
        { playerId: 'host', side: 'player' },
        { playerId: 'guest', side: 'opponent' },
      ],
      status: 'active',
      createdAt: at,
      updatedAt: at,
      config: { ...body.config, fogOfWar: false },
      seats: defaultSeats('1v1').map((seat, index) => ({
        ...seat,
        occupant:
          index === 0
            ? { playerId: 'host', displayName: 'Host' }
            : { playerId: 'guest', displayName: 'Guest' },
      })),
      unitBootstrap: body.unitBootstrap,
    };
    await store.createMatch(meta);
    const turns = createHostedTurnDriver(matchId);
    let host = await registry.getOrCreate(matchId);
    if (!host) throw new Error('no host');
    // The journal holds each command id once across matches, as a client's ids are.
    await turns.playToWeaponAttack(host, matchId);
    if (restart) {
      // Process death: nothing is closed or completed, only dropped.
      store.close();
      store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
      registry = new MatchHostRegistry({ store });
      host = await registry.getOrCreate(matchId);
      if (!host) throw new Error('match was not recovered');
    }
    await turns.submit(host, {
      intentId: `${matchId}-attack`,
      playerId: 'host',
      intent: {
        kind: 'Attack',
        attackerId: ATTACKER,
        targetId: TARGET,
        weaponIds: [LRM],
      },
    });
    const events = await store.getEvents(matchId, 0);
    const payload = <T>(type: GameEventType): T =>
      events.find((event) => event.type === type)?.payload as T;
    const created = payload<IGameCreatedPayload>(GameEventType.GameCreated);
    const declared = payload<IAttackDeclaredPayload>(
      GameEventType.AttackDeclared,
    );
    const unit = created.units.find((entry) => entry.id === ATTACKER);
    if (!unit) throw new Error('attacker missing');
    return {
      unit,
      live: host.getSessionForTests().currentState.units[ATTACKER],
      toHit: declared.weaponAttacks?.[0]?.toHitNumber ?? Number.NaN,
      events,
    };
  }

  const picked: Partial<IGameUnit> = {
    abilities: ['sniper', 'weapon_specialist', 'edge_when_tac'],
    designatedWeaponType: 'AC/20',
    edgePointsRemaining: 1,
  };

  it('puts the chosen abilities on the unit and in its to-hit number', async () => {
    const plain = await fire('plain', {});
    const sniper = await fire('sniper', PICKS);

    expect(plain.unit).not.toHaveProperty('abilities');
    expect(plain.unit).not.toHaveProperty('edgePointsRemaining');
    expect(sniper.unit).toMatchObject(picked);
    // Sniper halves the medium-range penalty of +2.
    expect(sniper.toHit).toBe(plain.toHit - 1);
  });

  it('keeps the abilities after a server restart, from the recorded events', async () => {
    const plain = await fire('plain-restart', {}, true);
    const sniper = await fire('sniper-restart', PICKS, true);

    expect(sniper.live).toMatchObject(picked);
    expect(sniper.toHit).toBe(plain.toHit - 1);
    // Folded from the events alone, with no stored match metadata.
    const recovered = await recoverStoredMatchSession(
      hydrateGameSessionFromEvents('sniper-restart', [...sniper.events]),
    );
    expect(recovered.getSession().currentState.units[ATTACKER]).toMatchObject(
      picked,
    );
  });

  it('hides the abilities of an enemy unit under fog of war', async () => {
    const { events } = await fire('fog', PICKS);
    const created = events.find(
      (event) => event.type === GameEventType.GameCreated,
    );
    const host = await registry.getOrCreate('fog');
    if (!created || !host) throw new Error('match missing');
    const state = {
      ...host.getSessionForTests().currentState,
      sideOwners: { player: 'host', opponent: 'guest' },
    };
    const seenBy = (playerId: string) => {
      const seen = filterEventForPlayer(created, playerId, state, {
        fogOfWar: true,
      });
      return (seen?.payload as IGameCreatedPayload).units.find(
        (unit) => unit.id === ATTACKER,
      );
    };

    expect(seenBy('host')).toMatchObject(picked);
    expect(seenBy('guest')).not.toHaveProperty('abilities');
    expect(seenBy('guest')).not.toHaveProperty('designatedWeaponType');
    expect(seenBy('guest')).not.toHaveProperty('edgePointsRemaining');
  });

  it('bounds the list, and takes none from a co-op client', () => {
    const accepts = (abilities: unknown) =>
      CreateMultiplayerMatchBodySchema.safeParse(createBody({ abilities }))
        .success;
    expect(accepts(['sniper'])).toBe(true);
    expect(accepts([''])).toBe(false);
    expect(accepts(['x'.repeat(65)])).toBe(false);
    expect(accepts(Array.from({ length: 33 }, () => 'sniper'))).toBe(false);

    const coop = CreateCoopMissionMatchBodySchema.safeParse({
      ...(createBody({ abilities: ['sniper'] }) as object),
      coopCampaign: {
        campaignId: 'campaign',
        sessionId: 'session',
        missionId: 'mission',
        expectedHead: {
          branchId: 'main',
          revision: 0,
          effectiveGeneration: 1,
        },
        contributions: [],
      },
    });
    expect(coop.success).toBe(false);
    expect(coop.error?.issues.map((issue) => issue.path.join('.'))).toContain(
      'unitBootstrap.0',
    );
  });
});
