/**
 * A three-player co-op mission on a real durable store. `guest` deploys two
 * units, `host` and `ally` one each, and the server plays `opponent`. With
 * `teams` it is a hosted match of `host` and `ally` against `guest` and
 * `rival`, whose units belong to their seats.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IHexGrid } from '@/types/gameplay';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { revisionForMatchSequence } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { fieldCommands, matchUnitOwners } from '@/lib/multiplayer/unitCommand';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { makeTempFolder } from '@/test-utils/tempFolders';
import {
  COMPUTER_CONTROLLER,
  GameEventType,
  type GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionCore';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { _resetCampaignHostRegistry } from '../CampaignHostRegistry';
import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { recoverActiveMatches } from '../MatchRecovery';
import {
  buildMatchHostBootstrapFromMeta,
  recoverStoredMatchSession,
} from '../matchUnitBootstrap';
import { SeededDiceRoller } from '../RollCapture';
import { ServerMatchHost } from '../ServerMatchHost';
import { digestCommandPostState } from '../ServerMatchHostDecision';

export const CREW_MATCH = 'coop-unit-control';
export const CAMPAIGN_SESSION = 'campaign-crew';
const AT = '2026-12-22T00:00:00.000Z';

/** Player units in deployment order, with the player who deployed each. */
export const OWNERS: Readonly<Record<string, string>> = {
  'unit-host': 'host',
  'unit-guest': 'guest',
  'unit-guest-2': 'guest',
  'unit-ally': 'ally',
};

/** The hosted two-against-two match: one unit for each seat, in seat order. */
export const TEAM_OWNERS: Readonly<Record<string, string>> = {
  'unit-host': 'host',
  'unit-ally': 'ally',
  'unit-guest': 'guest',
  'unit-rival': 'rival',
};

const TEAM_SEATS = [
  ['alpha-1', 'Alpha', 'host'],
  ['alpha-2', 'Alpha', 'ally'],
  ['bravo-1', 'Bravo', 'guest'],
  ['bravo-2', 'Bravo', 'rival'],
] as const;

/** What sets the hosted match apart from the mission: seats and no owners. */
function teamMeta(
  unitRef: string,
): Pick<
  IMatchMeta,
  'playerIds' | 'sideAssignments' | 'unitBootstrap' | 'layout' | 'seats'
> {
  const side = (name: string) => (name === 'Alpha' ? 'player' : 'opponent');
  return {
    layout: '2v2',
    playerIds: TEAM_SEATS.map(([, , playerId]) => playerId),
    sideAssignments: TEAM_SEATS.map(([, name, playerId]) => ({
      playerId,
      side: side(name),
    })),
    unitBootstrap: TEAM_SEATS.map(([, name, playerId], index) => ({
      unitId: `unit-${playerId}`,
      unitRef,
      side: side(name),
      startHex: { q: name === 'Alpha' ? -4 : 4, r: index % 2 },
    })),
    seats: TEAM_SEATS.map(([slotId, name, playerId], index) => ({
      slotId,
      side: name,
      seatNumber: (index % 2) + 1,
      kind: 'human',
      occupant: { playerId, displayName: playerId },
      ready: true,
    })),
  };
}

/** Only `setTimeout` is simulated; the store and the queue are real. */
export const fakeTimeouts = (): void =>
  void jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });

export function crewSocket() {
  const frames: IServerMessage[] = [];
  return {
    readyState: 1,
    send: (data: string) =>
      void frames.push(JSON.parse(data) as IServerMessage),
    close: () => undefined,
    frames,
    kinds: (from = 0) => frames.slice(from).map((frame) => frame.kind),
  };
}

export type CrewSocket = ReturnType<typeof crewSocket>;

export interface ICrewOptions {
  readonly authority?: boolean;
  /** A GM who runs the campaign but deployed nothing. */
  readonly separateGm?: boolean;
  /** Two humans against each other instead of a co-op mission. */
  readonly versus?: boolean;
  /** Two players on each side of a hosted match instead of a co-op mission. */
  readonly teams?: boolean;
  /** Changes to the stored match before the battle opens. */
  readonly meta?: (meta: IMatchMeta) => IMatchMeta;
  /** Catalog designs for some units; the rest are the fixture Atlas. */
  readonly unitRefs?: Readonly<Record<string, string>>;
  /** Deployers who never open the battle. */
  readonly neverJoined?: readonly string[];
  readonly mapRadius?: number;
  readonly turnLimit?: number;
  /** In a versus battle, the computer plays the guest's seat. */
  readonly aiGuest?: boolean;
  /** The whole deployment, in place of the fixture units. */
  readonly units?: IMatchMeta['unitBootstrap'];
  /** Older turn order: a declaration stays sealed until its phase closes. */
  readonly sealedUntilPhaseClose?: boolean;
  /**
   * Changes to the board before the battle opens, so that the opening event
   * records them and every host and rebuild reads the same terrain.
   */
  readonly terrain?: (grid: IHexGrid) => void;
  /** The turn on which some units arrive; the rest start on the board. */
  readonly arrivals?: Readonly<Record<string, number>>;
}

export class CrewBattle {
  host!: ServerMatchHost;
  store!: DurableMatchStore;
  readonly sockets = new Map<string, CrewSocket>();
  private dir = '';
  private orders = 0;
  private owners = OWNERS;
  /** Players on both sides: the side that won the initiative chooses. */
  private rivals = false;
  /**
   * A recovered host rolls the server's private dice. They are seeded here like
   * those of the first host, or chance could end a battle after a restart.
   */
  private readonly recoveredDice = jest
    .spyOn(CryptoDiceRoller.prototype, 'd6')
    .mockImplementation(new SeededDiceRoller(new SeededRandom(1)).asD6Roller());

  static async open(options: ICrewOptions = {}): Promise<CrewBattle> {
    const battle = new CrewBattle();
    battle.dir = makeTempFolder('coop-control-');
    battle.openStores();
    await battle.launch(options);
    return battle;
  }

  private openStores(): void {
    resetSQLiteService();
    resetUnitRepository();
    getSQLiteService({
      path: path.join(this.dir, 'campaign.db'),
    }).initialize();
    this.store = new DurableMatchStore({
      path: path.join(this.dir, 'matches.db'),
      capabilityDb: () => getSQLiteService().getDatabase(),
    });
    _setDefaultMatchStoreForTests(this.store);
  }

  private async launch(options: ICrewOptions): Promise<void> {
    _setCombatJournalAuthorityModeForTests(
      options.authority === false ? 'off' : 'enabled',
    );
    const created = getUnitRepository().create({
      chassis: 'Atlas',
      variant: 'Crew',
      data: { ...atlas, id: 'ignored', variant: 'Crew' },
    });
    if (!created.success || !created.data)
      throw new Error('fixture unit creation failed');
    const unitRef = created.data.id;
    if (options.teams) this.owners = TEAM_OWNERS;
    this.rivals = Boolean(options.teams || options.versus);
    const deploying = options.teams
      ? Object.values(TEAM_OWNERS)
      : options.versus
        ? ['host', 'guest']
        : ['host', 'guest', 'ally'];
    const players = options.separateGm ? ['gm', ...deploying] : deploying;
    const crewMeta: IMatchMeta = {
      matchId: CREW_MATCH,
      hostPlayerId: players[0],
      playerIds: players,
      sideAssignments: deploying.map((playerId) => ({
        playerId,
        side: options.versus && playerId === 'guest' ? 'opponent' : 'player',
      })),
      status: 'active',
      createdAt: AT,
      updatedAt: AT,
      config: {
        mapRadius: options.mapRadius ?? 8,
        turnLimit: options.turnLimit ?? 8,
        houseRules: reviewHouseRules({
          ...DEFAULT_HOUSE_RULES_DRAFT,
          revision: 1,
        }).recorded,
      },
      unitBootstrap:
        options.units ??
        (options.versus
          ? [
              {
                unitId: 'unit-host',
                unitRef,
                side: 'player',
                ownerPlayerId: 'host',
                startHex: { q: -4, r: 0 },
              },
              {
                unitId: 'unit-guest',
                unitRef,
                side: 'opponent',
                ownerPlayerId: 'guest',
                startHex: { q: 4, r: 0 },
              },
            ]
          : [
              ...Object.entries(OWNERS).map(([unitId, ownerPlayerId], r) => ({
                unitId,
                unitRef: options.unitRefs?.[unitId] ?? unitRef,
                side: 'player' as const,
                ownerPlayerId,
                startHex: { q: -4, r },
              })),
              {
                unitId: 'opponent',
                unitRef,
                side: 'opponent' as const,
                startHex: { q: 4, r: 0 },
              },
            ]),
      ...(options.versus
        ? {
            seats: deploying.map((playerId, index) => ({
              slotId: index === 0 ? 'alpha-1' : 'bravo-1',
              side: index === 0 ? ('Alpha' as const) : ('Bravo' as const),
              seatNumber: 1,
              ...(options.aiGuest && playerId === 'guest'
                ? { kind: 'ai' as const, occupant: null }
                : {
                    kind: 'human' as const,
                    occupant: { playerId, displayName: playerId },
                  }),
              ready: true,
            })),
          }
        : {
            coopMission: {
              campaignId: 'campaign',
              sessionId: CAMPAIGN_SESSION,
              missionId: 'mission',
              acceptedHead: {
                branchId: 'main',
                revision: 1,
                effectiveGeneration: 1,
              },
              requestFingerprint: 'fixture',
              deployingPlayerIds: deploying,
            },
          }),
    };
    const base = options.teams
      ? { ...crewMeta, coopMission: undefined, ...teamMeta(unitRef) }
      : crewMeta;
    const meta = options.meta?.(base) ?? base;
    await this.store.createMatch(meta);
    const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 1,
    });
    options.terrain?.(bootstrap.grid);
    this.host = ServerMatchHost.create(CREW_MATCH, this.store, {
      ...bootstrap,
      gameUnits: bootstrap.gameUnits.map((unit) => {
        const arrivesOnTurn = options.arrivals?.[unit.id];
        return arrivesOnTurn ? { ...unit, arrivesOnTurn } : unit;
      }),
      ...(options.sealedUntilPhaseClose ? { sequencedTurns: false } : {}),
      random: new SeededRandom(9),
      randomSeed: 9,
    });
    await this.host.whenOpeningSaved();
    for (const playerId of players)
      if (!options.neverJoined?.includes(playerId)) await this.join(playerId);
  }

  async join(playerId: string): Promise<CrewSocket> {
    const socket = crewSocket();
    this.sockets.set(playerId, socket);
    if ((await this.host.admitSocket(socket, playerId)) === null)
      throw new Error(`${playerId} was not admitted`);
    await this.host.handleSessionJoin(
      socket,
      playerId,
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    return socket;
  }

  /** Everything already queued on the host has finished. */
  async idle(): Promise<void> {
    await this.host.sendReplay(crewSocket(), Number.MAX_SAFE_INTEGER);
  }

  async drop(playerId: string): Promise<void> {
    this.host.detachSocket(this.sockets.get(playerId)!);
    await this.idle();
  }

  /** A lost connection has twenty seconds before it counts as away. */
  async awayTimeCounts(): Promise<void> {
    jest.advanceTimersByTime(20_000);
    await this.idle();
  }

  /** The connection is lost for longer than that. */
  async away(playerId: string): Promise<void> {
    await this.drop(playerId);
    await this.awayTimeCounts();
  }

  /** The full reconnect time passes for every player who is away. */
  async graceExpires(): Promise<void> {
    jest.advanceTimersByTime(60_000);
    await this.idle();
  }

  async lose(playerId: string): Promise<void> {
    await this.drop(playerId);
    await this.graceExpires();
  }

  order(
    playerId: string,
    intent: IIntent['intent'],
    overrides: { claimedPlayerId?: string; intentId?: string } = {},
  ): Promise<readonly IServerMessage[]> {
    return this.host.handleIntent(
      {
        kind: 'Intent',
        matchId: CREW_MATCH,
        ts: AT,
        playerId: overrides.claimedPlayerId ?? playerId,
        intentId: overrides.intentId ?? `order-${(this.orders += 1)}`,
        intent,
      },
      `${playerId}-connection`,
      playerId,
    );
  }

  /**
   * Add one event a rule would have written, to the live battle and, on a
   * journaled host, to the stored battle the next order is decided from.
   */
  async record(
    write: (game: IGameSession, sequence: number) => IGameEvent,
  ): Promise<void> {
    const session = Reflect.get(this.host, 'session') as InteractiveSession;
    recordEvent(session, write);
    if (!this.host.isJournalAuthorityEnabled()) return;
    const game = session.getSession();
    const event = game.events[game.events.length - 1];
    const result = await this.store.appendCommandBatch(CREW_MATCH, {
      commandId: `recorded-${event.sequence}`,
      actorId: 'server:test',
      expectedRevision: event.sequence,
      events: [event],
      expectedPostStateDigest: digestCommandPostState(game),
      journalAuthorityCommand: true,
    });
    expect(result.kind).toBe('committed');
  }

  pass = (playerId: string, unitId: string) =>
    this.order(playerId, { kind: 'Pass', unitId });

  get state() {
    return this.host.getSessionForTests().currentState;
  }

  get activeUnitId(): string | null {
    return getActivePhaseUnitId(this.host.getSessionForTests());
  }

  commander = (unitId: string): string =>
    this.state.units[unitId].controllerPlayerId ?? this.owners[unitId];

  /** The players who command a unit of the side on the field. */
  private async commandersOf(side: string): Promise<readonly string[]> {
    const meta = await this.store.getMatchMeta(CREW_MATCH);
    const { units } = this.host.getSessionForTests();
    return fieldCommands(matchUnitOwners(meta, units), this.state.units)
      .filter((unit) => unit.side === side)
      .map(({ commander }) => commander)
      .filter((commander) => commander !== COMPUTER_CONTROLLER);
  }

  /** Pass through the current phase and enter the next one. */
  async nextPhase(by: string): Promise<void> {
    await this.passUntil(() => this.activeUnitId === null);
    const winner = pendingInitiativeWinner(this.host.getSessionForTests());
    const chooser =
      winner === null || !this.rivals
        ? by
        : ((await this.commandersOf(winner))[0] ??
          // A match without seats names no owner.
          this.commander(winner === 'player' ? 'unit-host' : 'unit-guest'));
    const errors = refusals(
      await this.order(chooser, {
        kind: 'AdvancePhase',
        ...(winner !== null ? { firstMover: winner } : {}),
      }),
    );
    if (errors.length > 0) throw new Error(errors.join());
  }

  /** Pass active units through whoever commands them until the test holds. */
  async passUntil(done: () => boolean): Promise<void> {
    for (let step = 0; step < 12 && !done(); step += 1) {
      const unitId = this.activeUnitId;
      if (unitId === null || !(unitId in this.owners)) break;
      const errors = refusals(await this.pass(this.commander(unitId), unitId));
      if (errors.length > 0) throw new Error(errors.join());
    }
    if (!done()) throw new Error('the battle never got there');
  }

  async untilPhase(phase: GamePhase, by = 'host'): Promise<void> {
    for (let step = 0; step < 12 && this.state.phase !== phase; step += 1)
      await this.nextPhase(by);
    if (this.state.phase !== phase) throw new Error(`${phase} never came`);
  }

  /** Reach a phase in which the unit is the active one. */
  async untilActive(unitId: string, by = 'host'): Promise<void> {
    for (let phases = 0; phases < 12; phases += 1) {
      const waiting = () => this.activeUnitId === unitId;
      try {
        await this.passUntil(waiting);
        return;
      } catch (error) {
        if (this.activeUnitId !== null) throw error;
      }
      await this.nextPhase(by);
    }
    throw new Error(`${unitId} never became active`);
  }

  async controlEvents(): Promise<readonly IGameEvent[]> {
    return (await this.store.getEvents(CREW_MATCH)).filter(
      (event) => event.type === GameEventType.UnitControlChanged,
    );
  }

  async controlChanges() {
    return (await this.controlEvents()).map((event) => event.payload);
  }

  async ended(): Promise<boolean> {
    return (await this.store.getEvents(CREW_MATCH)).some(
      (event) => event.type === GameEventType.GameEnded,
    );
  }

  /** The server process dies; the new one has recovered nothing yet. */
  private async die(): Promise<void> {
    const close = jest
      .spyOn(this.store, 'closeMatch')
      .mockResolvedValue(undefined);
    await this.host.closeMatch();
    close.mockRestore();
    this.store.close();
    this.openStores();
    this.sockets.clear();
  }

  /** The server process dies and a new one recovers the battle. */
  async restart(): Promise<void> {
    await this.die();
    const rebuilt = await recoverStoredMatchSession(
      foldMatchSession(CREW_MATCH, await this.store.getEvents(CREW_MATCH)),
      await this.store.getMatchMeta(CREW_MATCH),
    );
    this.host = await ServerMatchHost.recover(CREW_MATCH, this.store, rebuilt);
    await this.host.restorePersistedViewerDeliveries();
  }

  /** The same, recovered by the sweep the server runs when it starts. */
  async restartByBootSweep(): Promise<void> {
    await this.die();
    const { hosts } = await recoverActiveMatches(this.store);
    this.host = hosts.get(CREW_MATCH)!;
  }

  /** The GM rewinds the battle so that `sequence` is its last event. */
  async rewindTo(sequence: number): Promise<void> {
    const db = getSQLiteService().getDatabase();
    const branches = new SQLiteEventHistoryBranchStore(db);
    const stream = matchStreamRef(CREW_MATCH);
    const head = readEffectiveStreamHead(db, branches, stream);
    const meta = await this.store.getMatchMeta(CREW_MATCH);
    const targetRevision = revisionForMatchSequence(sequence);
    const result = await commitGmCombatRewind(
      buildGmCombatRewindCommitDeps({
        store: this.store,
        meta,
        priorHeadRevision: head.revision,
        nowIso: () => AT,
      }),
      {
        actorId: meta.hostPlayerId,
        role: 'gm',
        gameId: CREW_MATCH,
        ownedStateRefs: [`game:${CREW_MATCH}`],
      },
      {
        matchId: CREW_MATCH,
        targetRevision,
        expectedBranchId: head.branchId,
        expectedRevision: head.revision,
        expectedDigest: head.digest,
        expectedGeneration:
          branches.readEffectiveHead(stream)?.effectiveGeneration ?? 0,
        actor: meta.hostPlayerId,
        reason: 'authorized combat rewind',
      },
    );
    if (result.kind !== 'committed')
      throw new Error(`rewind refused: ${JSON.stringify(result)}`);
    await this.host.rebuildFromActivatedBranch({
      branchId: result.activatedBranchId,
      effectiveRevision: targetRevision,
      effectiveGeneration: result.effectiveGeneration,
    });
  }

  async dispose(): Promise<void> {
    this.recoveredDice.mockRestore();
    await this.host.closeMatch();
    this.store.close();
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    resetUnitRepository();
    resetSQLiteService();
    _setCombatJournalAuthorityModeForTests(null);
    await rm(this.dir, { recursive: true, force: true });
  }
}

export function refusals(messages: readonly IServerMessage[]): string[] {
  return messages.flatMap((message) =>
    message.kind === 'Error' ? [`${message.code}: ${message.reason}`] : [],
  );
}
