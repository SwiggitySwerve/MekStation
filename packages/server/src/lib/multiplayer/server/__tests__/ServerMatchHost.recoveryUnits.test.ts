/**
 * MP-RECOVERY-UNITS-2: the recovered host uses disk units and captures fresh dice.
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import {
  deriveAdaptedUnitsFromSession,
  InteractiveSession,
} from '@/engine/InteractiveSession';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededD6Roller } from '@/simulation/core/SeededD6Roller';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing } from '@/types/gameplay/HexGridInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { _resetCampaignHostRegistry } from '../CampaignHostRegistry';
import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
  DEFAULT_SERVER_RANDOM_SEED,
  recoverServerInteractiveSession,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { buildHostSession } from '../ServerMatchHostBootstrap';

const ID = 'recovery2-host';
const AT = '2026-10-18T00:00:00.000Z';
let dir: string;
let store: DurableMatchStore;
const realFetch = global.fetch;

/**
 * `current`: launched as the host does (match ID, recorded seed and rules,
 * hosted dice). `legacy`: the original bare construction kept as a retained
 * recording; a `seed` there is a seeded producer 2 opening.
 */
type Producer = 'current' | 'legacy';

/** A co-op battle opens only with the campaign's authorized rules. */
const BOUND_RULES: RecordedHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 2,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};

function listeningFetch(): typeof fetch {
  return (async (input: string | URL | Request) => {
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
}

function meta(coop: boolean, producer: Producer = 'legacy'): IMatchMeta {
  return {
    matchId: ID,
    hostPlayerId: 'host',
    playerIds: ['host', 'guest'],
    sideAssignments: [
      { playerId: 'host', side: 'player' },
      { playerId: 'guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: {
      mapRadius: 4,
      turnLimit: 8,
      ...(coop && producer === 'current' ? { houseRules: BOUND_RULES } : {}),
    },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat, i) => ({
      ...seat,
      occupant: { playerId: i === 0 ? 'host' : 'guest', displayName: 'Seat' },
      ready: true,
    })),
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4).map((unit) => ({
      ...unit,
      ownerPlayerId: unit.side === 'player' ? 'host' : 'guest',
    })),
    ...(coop
      ? {
          coopMission: {
            campaignId: 'campaign',
            sessionId: 'absent-campaign-session',
            missionId: 'mission',
            acceptedHead: {
              branchId: 'main',
              revision: 1,
              effectiveGeneration: 1,
            },
            requestFingerprint: 'recovery2-fixture',
            deployingPlayerIds: ['host', 'guest'],
          },
        }
      : {}),
  };
}

/** A seeded producer 2 opening: the seed is on its recorded GameCreated. */
function withRecordedSeed(
  events: readonly IGameEvent[],
  seed: number | undefined,
): readonly IGameEvent[] {
  if (seed === undefined) return events;
  return events.map((event) => {
    if (event.type !== GameEventType.GameCreated) return event;
    const payload = event.payload as IGameCreatedPayload;
    return {
      ...event,
      payload: { ...payload, config: { ...payload.config, seed } },
    };
  });
}

async function persistAndReopen(
  coop: boolean,
  movement: boolean,
  producer: Producer,
  seed?: number,
): Promise<IGameSession> {
  global.fetch = listeningFetch();
  const m = meta(coop, producer);
  const boot = await buildMatchHostBootstrapFromMeta(m);
  let roll = 0;
  const engine =
    producer === 'current'
      ? buildHostSession({
          ...boot,
          diceSeed: 6611,
          ...(seed === undefined
            ? {}
            : { random: new SeededRandom(seed), randomSeed: seed }),
        }).session
      : new InteractiveSession(
          boot.mapRadius,
          boot.turnLimit,
          boot.random,
          boot.grid,
          boot.playerUnits,
          boot.opponentUnits,
          boot.gameUnits,
          {},
          () => [6, 6, 1, 1][roll++ % 4],
        );
  if (movement) {
    for (
      let i = 0;
      i < 6 && engine.getState().phase !== GamePhase.Movement;
      i++
    )
      engine.advancePhase(
        pendingInitiativeWinner(engine.getSession())
          ? GameSide.Player
          : undefined,
      );
    expect(engine.getState().phase).toBe(GamePhase.Movement);
    if (producer === 'current') {
      expect(engine.getState().firstMover).toBe(GameSide.Player);
      expect(getActivePhaseUnitId(engine.getSession())).toBe(
        'player-1-atlas-as7-d',
      );
    }
  }
  await store.createMatch(m);
  const log =
    producer === 'current'
      ? engine.getSession().events
      : withRecordedSeed(
          historicalBattleEvents(engine.getSession().events),
          seed,
        );
  for (const event of log) await store.appendEvent(ID, event);
  store.close();
  store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
  resetCanonicalUnitService();
  resetNodeCanonicalUnitService();
  const saved = hydrateGameSessionFromEvents(ID, await store.getEvents(ID));
  if (producer === 'current') {
    expect(saved.config.seed).toBe(seed ?? DEFAULT_SERVER_RANDOM_SEED);
    expect(Object.hasOwn(saved.config, 'houseRules')).toBe(true);
  } else if (seed === undefined) {
    expect(Object.hasOwn(saved.config, 'seed')).toBe(false);
  } else {
    expect(saved.config.seed).toBe(seed);
  }
  return saved;
}

/** The saved session on the listening HTTP catalog's units, reseeded. */
async function reseededOnHttpUnits(
  saved: IGameSession,
  seed: number,
): Promise<InteractiveSession> {
  const units = await deriveAdaptedUnitsFromSession(saved);
  return InteractiveSession.fromHydratedSession(saved, {
    random: new SeededRandom(seed),
    d6Roller: new SeededD6Roller(seed).asD6Roller(),
    playerUnits: units.filter((unit) => unit.side === GameSide.Player),
    opponentUnits: units.filter((unit) => unit.side === GameSide.Opponent),
  });
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'mp-recovery2-host-'));
  store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
  _setCombatJournalAuthorityModeForTests('off');
});
afterEach(async () => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
  resetCanonicalUnitService();
  resetNodeCanonicalUnitService();
  _resetCampaignHostRegistry();
  _setCombatJournalAuthorityModeForTests(null);
  store.close();
  if (!dir.startsWith(path.join(tmpdir(), 'mp-recovery2-host-')))
    throw new Error('Unexpected cleanup path');
  await rm(dir, { recursive: true, force: true });
});

it.each<[boolean, Producer]>([
  [false, 'current'],
  [true, 'current'],
  [false, 'legacy'],
  [true, 'legacy'],
])(
  'hydrates recovered journal units from disk and accepts Move (co-op=%s, %s opening)',
  async (coop, producer) => {
    const saved = await persistAndReopen(coop, true, producer);
    const fetch = jest.fn(async () => {
      throw new Error('listener not running');
    });
    global.fetch = fetch as unknown as typeof global.fetch;
    const host = await ServerMatchHost.recover(
      ID,
      store,
      await recoverServerInteractiveSession(saved),
    );
    expect(fetch).not.toHaveBeenCalled();
    // Journal decision seeds are a separate consumer from the legacy engine maps.
    const seeds = host as unknown as {
      journalPlayerUnits: readonly IAdaptedUnit[];
      journalOpponentUnits: readonly IAdaptedUnit[];
    };
    expect(seeds.journalPlayerUnits.map((u) => u.id)).toEqual([
      'player-1-atlas-as7-d',
    ]);
    expect(seeds.journalOpponentUnits.map((u) => u.id)).toEqual([
      'opponent-1-marauder-mad-3r',
    ]);
    const id = 'player-1-atlas-as7-d',
      from = host.getSessionForTests().currentState.units[id].position;
    const directions = [
      [0, -1, Facing.North],
      [1, -1, Facing.Northeast],
      [1, 0, Facing.Southeast],
      [0, 1, Facing.South],
      [-1, 1, Facing.Southwest],
      [-1, 0, Facing.Northwest],
    ] as const;
    for (const [dq, dr, facing] of directions) {
      await host.handleIntent({
        kind: 'Intent',
        matchId: ID,
        playerId: 'host',
        ts: AT,
        intent: {
          kind: 'Move',
          unitId: id,
          to: { q: from.q + dq, r: from.r + dr },
          facing,
          movementType: 'walk',
        },
      });
      if (
        host
          .getSessionForTests()
          .events.some((e) => e.type === GameEventType.MovementDeclared)
      )
        break;
    }
    expect(
      host
        .getSessionForTests()
        .events.some((e) => e.type === GameEventType.MovementDeclared),
    ).toBe(true);
    expect(
      (await store.getEvents(ID)).some(
        (e) => e.type === GameEventType.MovementDeclared,
      ),
    ).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each<[number | undefined, Producer]>([
  [undefined, 'legacy'],
  [4242, 'legacy'],
  [undefined, 'current'],
  [4242, 'current'],
])(
  'records crypto-backed dice after restart across fresh capture buffers (seed=%s, %s opening)',
  async (seed, producer) => {
    const saved = await persistAndReopen(false, false, producer, seed);
    global.fetch = (async () => {
      throw new Error('listener not running');
    }) as typeof fetch;
    const host = await ServerMatchHost.recover(
      ID,
      store,
      await recoverServerInteractiveSession(saved),
    );
    // Call through to the real crypto source; assertions compare consumed values, not chance.
    const crypto = jest.spyOn(CryptoDiceRoller.prototype, 'd6');
    let rolledIntents = 0;
    for (let step = 0; step < 24 && rolledIntents < 2; step++) {
      const before = (await store.getEvents(ID)).length,
        calls = crypto.mock.results.length;
      // A current match needs the winner's choice and each seat's pass to
      // reach the next roll. Legacy recordings advance without those intents.
      const live = host.getSessionForTests();
      const winner = pendingInitiativeWinner(live);
      const unitId = live.currentState.sequencedTurns
        ? getActivePhaseUnitId(live)
        : null;
      const side = unitId ? live.currentState.units[unitId].side : winner;
      const messages = await host.handleIntent({
        kind: 'Intent',
        matchId: ID,
        playerId: side === GameSide.Opponent ? 'guest' : 'host',
        ts: AT,
        intent: winner
          ? { kind: 'AdvancePhase', firstMover: GameSide.Player }
          : unitId
            ? { kind: 'Pass', unitId }
            : { kind: 'AdvancePhase' },
      });
      expect(messages.filter((message) => message.kind === 'Error')).toEqual(
        [],
      );
      const fresh = (await store.getEvents(ID)).slice(before);
      if (!fresh.some((e) => e.type === GameEventType.InitiativeRolled))
        continue;
      const consumed = crypto.mock.results
        .slice(calls)
        .map((r) => r.value as number);
      expect(consumed.length).toBeGreaterThan(0);
      expect(
        consumed.every((n) => Number.isInteger(n) && n >= 1 && n <= 6),
      ).toBe(true);
      const recorded = fresh.flatMap(
        (e) => (e.payload as { rolls?: readonly number[] }).rolls ?? [],
      );
      expect(recorded).toEqual(consumed);
      rolledIntents++;
    }
    expect(rolledIntents).toBe(2);
  },
);

it.each<Producer>(['current', 'legacy'])(
  'lets an explicit recovery roller override a persisted seed; an omitted roller refuses a current opening and keeps parity for a legacy one (%s opening)',
  async (producer) => {
    const saved = await persistAndReopen(false, false, producer, 4242);
    let roll = 0;
    const roller = jest.fn(() => [6, 6, 1, 1][roll++ % 4]);
    // The cast lets this behavioral RED compile before the optional argument exists.
    const recover = recoverServerInteractiveSession as (
      s: IGameSession,
      custom?: undefined,
      dice?: D6Roller,
    ) => Promise<InteractiveSession>;
    const overridden = await recover(saved, undefined, roller);
    overridden.advancePhase();
    expect(roller).toHaveBeenCalled();
    // A current opening's seed is public: without a roller it never rolls,
    // so the client's recorded-seed dice are an explicit local choice.
    const seed = saved.config.seed;
    if (producer === 'current') {
      const omitted = await recover(saved);
      expect(() => omitted.advancePhase()).toThrow(
        'A recovered match rolls only on its trusted host dice',
      );
    }
    const defaulted =
        producer === 'current' && typeof seed === 'number'
          ? await recover(
              saved,
              undefined,
              new SeededD6Roller(seed).asD6Roller(),
            )
          : await recover(saved),
      // A legacy opening keeps the browser's reseed rule. A current opening
      // is hosted, and the browser's local recorder is not its dice owner:
      // its control adopts the HTTP-resolved units on the recorded seed's
      // streams, which is what that reseed rule does.
      control =
        producer === 'current' && typeof seed === 'number'
          ? await reseededOnHttpUnits(saved, seed)
          : await InteractiveSession.fromSessionAsync(saved);
    defaulted.advancePhase();
    control.advancePhase();
    const shape = (s: InteractiveSession) =>
      s
        .getSession()
        .events.slice(saved.events.length)
        .map(({ type, payload }) => ({ type, payload }));
    expect(shape(defaulted)).toEqual(shape(control));
  },
);
