/** @spec openspec/specs/terrain-system/spec.md */
import '@/lib/p2p/localBattleHost';
import * as fs from 'fs';
import * as path from 'path';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { hydrateRecoverableSessionFromMatchLog } from '@/engine/InteractiveSession.persistence';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { deriveHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { rebuildSessionFromEvents } from '@/lib/multiplayer/server/MatchRecovery';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededD6Roller } from '@/simulation/core/SeededD6Roller';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  TerrainType,
  type IAttackDeclaredPayload,
  type IGameEvent,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import {
  createPilotHitEvent,
  createTerrainChangedEvent,
} from '@/utils/gameplay/gameEvents';
import { applyTerrainChanged } from '@/utils/gameplay/gameState/terrainReducer';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';

function makeGrid(
  radius: number,
  edits: ReadonlyArray<{
    readonly coord: IHexCoordinate;
    readonly elevation?: number;
    readonly terrain?: string;
  }> = [],
): IHexGrid {
  const base = createHexGrid({ radius });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const edit of edits) {
    const key = coordToKey(edit.coord);
    const existing = hexes.get(key)!;
    hexes.set(key, {
      ...existing,
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
    });
  }
  return { config: base.config, hexes };
}

function mockCatalogFetchFromDisk(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const raw = typeof input === 'string' ? input : input.toString();
    const pathname = raw.startsWith('http') ? new URL(raw).pathname : raw;
    const file = path.join(
      process.cwd(),
      'public',
      decodeURIComponent(pathname),
    );
    const found = fs.existsSync(file);
    const body = found ? fs.readFileSync(file, 'utf8') : '';
    return {
      ok: found,
      status: found ? 200 : 404,
      json: async () => JSON.parse(body) as unknown,
    } as Response;
  }) as typeof fetch;
}

describe('applyTerrainOverridesToGrid direct semantics', () => {
  it('preserves base elevation when an override omits elevation', () => {
    const grid = makeGrid(3, [
      { coord: { q: 1, r: 0 }, elevation: 1, terrain: TerrainType.Clear },
      { coord: { q: 0, r: 1 }, elevation: 2, terrain: TerrainType.Clear },
      { coord: { q: -1, r: 1 }, elevation: -1, terrain: TerrainType.Water },
    ]);

    applyTerrainOverridesToGrid(grid, {
      '1,0': {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rough,
        reason: 'battlefield_wreckage',
      },
      '0,1': {
        hex: { q: 0, r: 1 },
        terrain: TerrainType.Rubble,
        reason: 'damageable_cover_hit',
      },
      '-1,1': {
        hex: { q: -1, r: 1 },
        terrain: TerrainType.Rough,
        reason: 'battlefield_wreckage',
      },
    });

    expect(grid.hexes.get('1,0')).toMatchObject({
      terrain: TerrainType.Rough,
      elevation: 1,
    });
    expect(grid.hexes.get('0,1')).toMatchObject({
      terrain: TerrainType.Rubble,
      elevation: 2,
    });
    expect(grid.hexes.get('-1,1')).toMatchObject({
      terrain: TerrainType.Rough,
      elevation: -1,
    });
  });

  it('lowers base elevation to 0 when an override explicitly sets elevation 0', () => {
    const grid = makeGrid(3, [
      { coord: { q: 1, r: 0 }, elevation: 1, terrain: TerrainType.Building },
      { coord: { q: 0, r: 1 }, elevation: 3, terrain: TerrainType.Building },
    ]);

    applyTerrainOverridesToGrid(grid, {
      '1,0': {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rubble,
        elevation: 0,
        reason: 'damageable_cover_hit',
      },
      '0,1': {
        hex: { q: 0, r: 1 },
        terrain: TerrainType.Clear,
        elevation: 0,
        reason: 'damageable_cover_hit',
      },
    });

    expect(grid.hexes.get('1,0')).toMatchObject({
      terrain: TerrainType.Rubble,
      elevation: 0,
    });
    expect(grid.hexes.get('0,1')).toMatchObject({
      terrain: TerrainType.Clear,
      elevation: 0,
    });
  });

  it('preserves a previous explicit 0 override after a subsequent partial TerrainChanged', () => {
    const grid = makeGrid(3, [
      { coord: { q: 1, r: 0 }, elevation: 2, terrain: TerrainType.Building },
    ]);
    const initialState = {
      gameId: 'grid-seq',
      status: 'active',
      turn: 1,
      phase: 'weapon_attack',
      activationIndex: 0,
      units: {},
      turnEvents: [],
    } as Parameters<typeof applyTerrainChanged>[0];

    const loweredState = applyTerrainChanged(initialState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rubble,
      elevation: 0,
      reason: 'damageable_cover_hit',
    });
    const partialFollowupState = applyTerrainChanged(loweredState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rough,
      reason: 'battlefield_wreckage',
    });

    applyTerrainOverridesToGrid(grid, partialFollowupState.terrainOverrides);
    expect(grid.hexes.get('1,0')).toMatchObject({
      terrain: TerrainType.Rough,
      elevation: 0,
    });
  });
});

const COVER_BATTLE_SEED = 123;

describe('browser and server recovery terrain elevation parity', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    resetCanonicalUnitService();
    global.fetch = mockCatalogFetchFromDisk();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    resetCanonicalUnitService();
  });

  /**
   * `local`: a battle as GameEngine launches it. Its recorder stamps each
   * batch's dice, so the browser reload resumes the same stream. `hosted`:
   * the server's own session, built directly with an injected roller on the
   * same seeded dice. The host wire never admits a local stamp, so each
   * recovery reads the log its own producer writes.
   */
  function buildCoverBattleSession(options: {
    readonly producer: 'local' | 'hosted';
    readonly pilotWounds: number;
    readonly oppHullDown: boolean;
    readonly terrainEvents: ReadonlyArray<{
      readonly terrain: string;
      readonly elevation?: number;
      readonly reason: 'battlefield_wreckage' | 'damageable_cover_hit';
    }>;
  }) {
    const catalog = getNodeCanonicalUnitService();
    const atlasData = catalog.getByIdSync('atlas-as7-d')!;
    const marauderData = catalog.getByIdSync('marauder-mad-3r')!;

    const playerAdapted = {
      ...adaptUnitFromData(atlasData, {
        side: GameSide.Player,
        gunnery: 4,
        piloting: 5,
      }),
      id: 'player-1',
    };
    const oppAdapted = {
      ...adaptUnitFromData(marauderData, {
        side: GameSide.Opponent,
        gunnery: 4,
        piloting: 5,
      }),
      id: 'opp-1',
    };
    const gameUnits: IGameUnit[] = [
      {
        id: 'player-1',
        name: 'Atlas AS7-D',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-p1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opp-1',
        name: 'Marauder MAD-3R',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-o1',
        gunnery: 4,
        piloting: 5,
      },
    ];

    const grid = makeGrid(6, [
      { coord: { q: 1, r: 0 }, elevation: 1, terrain: TerrainType.Clear },
    ]);
    const session =
      options.producer === 'local'
        ? new GameEngine({
            seed: COVER_BATTLE_SEED,
            grid,
            turnLimit: 20,
            victoryConditions: ['elimination'],
          }).createInteractiveSession([playerAdapted], [oppAdapted], gameUnits)
        : new InteractiveSession(
            grid.config.radius,
            20,
            new SeededRandom(COVER_BATTLE_SEED),
            grid,
            [playerAdapted],
            [oppAdapted],
            gameUnits,
            {},
            new SeededD6Roller(COVER_BATTLE_SEED).asD6Roller(),
            [],
            ['elimination'],
            COVER_BATTLE_SEED,
          );

    const stepPath = (
      from: IHexCoordinate,
      to: IHexCoordinate,
    ): IHexCoordinate[] => {
      const out: IHexCoordinate[] = [from];
      let cur = { ...from };
      while (cur.q !== to.q || cur.r !== to.r) {
        const dq = to.q - cur.q;
        const dr = to.r - cur.r;
        if (dq > 0 && dr < 0) cur = { q: cur.q + 1, r: cur.r - 1 };
        else if (dq < 0 && dr > 0) cur = { q: cur.q - 1, r: cur.r + 1 };
        else if (dq > 0) cur = { q: cur.q + 1, r: cur.r };
        else if (dq < 0) cur = { q: cur.q - 1, r: cur.r };
        else if (dr > 0) cur = { q: cur.q, r: cur.r + 1 };
        else if (dr < 0) cur = { q: cur.q, r: cur.r - 1 };
        out.push(cur);
      }
      return out;
    };

    session.advancePhase(); // Initiative -> Movement
    for (let turnStep = 0; turnStep < 6; turnStep++) {
      const pCur = session.getState().units['player-1'].position;
      const oCur = session.getState().units['opp-1'].position;
      const pDone =
        pCur.q === 0 &&
        pCur.r === 0 &&
        session.getState().units['player-1'].facing === Facing.Northeast;
      const oDone =
        oCur.q === 2 &&
        oCur.r === 0 &&
        session.getState().units['opp-1'].facing === Facing.Southwest;
      if (pDone && oDone) break;

      const moveToward = (
        unitId: string,
        target: IHexCoordinate,
        targetFacing: Facing,
      ) => {
        const cur = session.getState().units[unitId].position;
        if (cur.q === target.q && cur.r === target.r) {
          session.applyMovement(
            unitId,
            target,
            targetFacing,
            MovementType.Walk,
            [target],
          );
          return;
        }
        const full = stepPath(cur, target);
        const seg = full.slice(0, Math.min(3, full.length));
        const dest = seg[seg.length - 1];
        session.applyMovement(
          unitId,
          dest,
          dest.q === target.q && dest.r === target.r
            ? targetFacing
            : session.getState().units[unitId].facing,
          MovementType.Run,
          seg,
        );
      };

      moveToward('player-1', { q: 0, r: 0 }, Facing.Northeast);
      moveToward('opp-1', { q: 2, r: 0 }, Facing.Southwest);
      session.advancePhase(); // WeaponAttack
      session.applyVolley('player-1', []);
      session.applyVolley('opp-1', []);
      session.advancePhase(); // PhysicalAttack
      session.advancePhase(); // Heat
      session.advancePhase(); // End
      session.advancePhase(); // Next Turn Initiative
      session.advancePhase(); // Next Turn Movement
    }

    if (options.pilotWounds > 0) {
      session.appendEvent(
        createPilotHitEvent({
          gameId: session.getSession().id,
          sequence: session.getSession().events.length,
          turn: session.getState().turn,
          phase: session.getState().phase,
          unitId: 'player-1',
          wounds: options.pilotWounds,
          totalWounds: options.pilotWounds,
          source: 'head_hit',
          consciousnessCheckRequired: false,
        }),
      );
    }

    session.applyMovement(
      'player-1',
      { q: 0, r: 0 },
      Facing.Northeast,
      MovementType.Stationary,
      [{ q: 0, r: 0 }],
    );
    if (options.oppHullDown) {
      session.applyMovement(
        'opp-1',
        { q: 2, r: 0 },
        Facing.Southwest,
        MovementType.Walk,
        [{ q: 2, r: 0 }],
        undefined,
        { hullDownEntryAttempt: true },
      );
    } else {
      session.applyMovement(
        'opp-1',
        { q: 2, r: 0 },
        Facing.Southwest,
        MovementType.Stationary,
        [{ q: 2, r: 0 }],
      );
    }

    for (const te of options.terrainEvents) {
      session.appendEvent(
        createTerrainChangedEvent(
          session.getSession().id,
          session.getSession().events.length,
          session.getState().turn,
          session.getState().phase,
          {
            hex: { q: 1, r: 0 },
            terrain: te.terrain,
            ...(te.elevation !== undefined ? { elevation: te.elevation } : {}),
            reason: te.reason,
          },
        ),
      );
    }

    session.advancePhase(); // WeaponAttack
    const mediumLaser = playerAdapted.weapons.find((w) =>
      w.name.toLowerCase().includes('medium laser'),
    )!;
    return { session, mediumLaserId: mediumLaser.id };
  }

  type CoverBattleOptions = Omit<
    Parameters<typeof buildCoverBattleSession>[0],
    'producer'
  >;

  function storedEvents(session: InteractiveSession): IGameEvent[] {
    return JSON.parse(
      JSON.stringify(session.getSession().events),
    ) as IGameEvent[];
  }

  /** The same battle from both producers, each recovered by its own reader. */
  async function recoverCoverBattle(options: CoverBattleOptions) {
    const local = buildCoverBattleSession({ ...options, producer: 'local' });
    const hosted = buildCoverBattleSession({ ...options, producer: 'hosted' });
    const localEvents = storedEvents(local.session);
    const hostedEvents = storedEvents(hosted.session);
    // Browser cold recovery path: hydrateRecoverableSessionFromMatchLog -> createRecoveredGridFromSession -> fromSessionAsync
    const browserHydrated = await hydrateRecoverableSessionFromMatchLog(
      local.session.getSession().id,
      { getEventsForMatch: async () => localEvents },
    );
    const browserGrid = createRecoveredGridFromSession(browserHydrated);
    const browserRecovered =
      await InteractiveSession.fromSessionAsync(browserHydrated);
    // Server recovery path: rebuildSessionFromEvents
    const serverRecovered = await rebuildSessionFromEvents(
      hosted.session.getSession().id,
      hostedEvents,
    );
    // Both producers played the same battle on the same dice.
    expect(hosted.session.getState().units).toEqual(
      local.session.getState().units,
    );
    expect(hosted.session.getState().terrainOverrides).toStrictEqual(
      local.session.getState().terrainOverrides,
    );
    expect(browserRecovered.getState()).toEqual(local.session.getState());
    expect(serverRecovered.getState()).toEqual(hosted.session.getState());
    return {
      live: local.session,
      hosted: hosted.session,
      mediumLaserId: local.mediumLaserId,
      localEvents,
      hostedEvents,
      browserHydrated,
      browserGrid,
      browserRecovered,
      serverRecovered,
    };
  }

  function replayHexAt10(events: readonly IGameEvent[]) {
    return deriveHexMapStateFromEvents(
      events,
      events[events.length - 1].sequence,
    ).hexTerrain.find(
      (hex) => hex.coordinate.q === 1 && hex.coordinate.r === 0,
    );
  }

  function declareMediumLaserAttack(
    session: InteractiveSession,
    weaponId: string,
  ): IAttackDeclaredPayload {
    const before = session.getSession().events.length;
    session.applyAttack('player-1', 'opp-1', [weaponId]);
    const declared = session
      .getSession()
      .events.slice(before)
      .find((event) => event.type === GameEventType.AttackDeclared);
    expect(declared).toBeDefined();
    return declared!.payload as IAttackDeclaredPayload;
  }

  it('preserves base elevation +1, partial cover (+1), and covered hull-down (+2) across live, browser cold recovery, server recovery, and replay projection after partial TerrainChanged', async () => {
    const {
      live,
      hosted,
      mediumLaserId,
      localEvents,
      hostedEvents,
      browserHydrated,
      browserGrid,
      browserRecovered,
      serverRecovered,
    } = await recoverCoverBattle({
      pilotWounds: 2,
      oppHullDown: true,
      terrainEvents: [
        { terrain: TerrainType.Rough, reason: 'battlefield_wreckage' },
      ],
    });

    // Replay map projection path
    const replayHex = replayHexAt10(localEvents);
    expect(replayHexAt10(hostedEvents)).toEqual(replayHex);

    // Exact event-boundary state parity across live, browser, and server recovery
    expect(browserHydrated.currentState.terrainOverrides).toStrictEqual(
      live.getState().terrainOverrides,
    );
    expect(serverRecovered.getState().terrainOverrides).toStrictEqual(
      hosted.getState().terrainOverrides,
    );
    expect(serverRecovered.getState().terrainOverrides).toStrictEqual(
      live.getState().terrainOverrides,
    );
    expect(browserHydrated.currentState).toEqual(live.getState());
    expect(serverRecovered.getState()).toEqual(hosted.getState());
    expect(
      JSON.parse(JSON.stringify(browserHydrated.currentState)),
    ).toStrictEqual(JSON.parse(JSON.stringify(live.getState())));
    expect(
      JSON.parse(JSON.stringify(serverRecovered.getState())),
    ).toStrictEqual(JSON.parse(JSON.stringify(hosted.getState())));
    expect(
      digestReplayCheckpointState(
        browserHydrated.currentState.terrainOverrides,
      ),
    ).toBe(digestReplayCheckpointState(live.getState().terrainOverrides));
    expect(
      digestReplayCheckpointState(serverRecovered.getState().terrainOverrides),
    ).toBe(digestReplayCheckpointState(live.getState().terrainOverrides));
    expect(
      digestReplayCheckpointState(
        JSON.parse(JSON.stringify(browserHydrated.currentState)),
      ),
    ).toBe(
      digestReplayCheckpointState(JSON.parse(JSON.stringify(live.getState()))),
    );
    expect(
      digestReplayCheckpointState(
        JSON.parse(JSON.stringify(serverRecovered.getState())),
      ),
    ).toBe(
      digestReplayCheckpointState(
        JSON.parse(JSON.stringify(hosted.getState())),
      ),
    );

    // Recovered grid elevation & terrain parity
    expect(browserGrid.hexes.get('1,0')).toMatchObject({
      elevation: 1,
      terrain: TerrainType.Rough,
    });
    expect(browserRecovered.getGrid().hexes.get('1,0')).toMatchObject({
      elevation: 1,
      terrain: TerrainType.Rough,
    });
    expect(serverRecovered.getGrid().hexes.get('1,0')).toMatchObject({
      elevation: 1,
      terrain: TerrainType.Rough,
    });
    expect(replayHex?.elevation).toBe(1);

    // Combat to-hit parity: Gunnery 4 + Hull-Down +2 + Pilot Wounds +2 = 8
    const liveDecl = declareMediumLaserAttack(live, mediumLaserId);
    const hostedDecl = declareMediumLaserAttack(hosted, mediumLaserId);
    const browserDecl = declareMediumLaserAttack(
      browserRecovered,
      mediumLaserId,
    );
    const serverDecl = declareMediumLaserAttack(serverRecovered, mediumLaserId);

    expect(liveDecl.toHitNumber).toBe(8);
    expect(hostedDecl.toHitNumber).toBe(8);
    expect(hostedDecl.modifiers).toEqual(liveDecl.modifiers);
    expect(browserDecl.toHitNumber).toBe(8);
    expect(serverDecl.toHitNumber).toBe(8);
    expect(browserDecl.modifiers).toEqual(liveDecl.modifiers);
    expect(serverDecl.modifiers).toEqual(liveDecl.modifiers);
    expect(serverDecl.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Hull-Down', value: 2 }),
        expect.objectContaining({ name: 'Pilot Wounds', value: 2 }),
      ]),
    );
  });

  it('preserves partial cover (+1 -> TN 5) without hull-down across browser and server recovery after partial TerrainChanged', async () => {
    const {
      live,
      hosted,
      mediumLaserId,
      localEvents,
      hostedEvents,
      browserRecovered,
      serverRecovered,
    } = await recoverCoverBattle({
      pilotWounds: 0,
      oppHullDown: false,
      terrainEvents: [
        { terrain: TerrainType.Rough, reason: 'battlefield_wreckage' },
      ],
    });
    expect(replayHexAt10(hostedEvents)).toEqual(replayHexAt10(localEvents));

    const liveDecl = declareMediumLaserAttack(live, mediumLaserId);
    const hostedDecl = declareMediumLaserAttack(hosted, mediumLaserId);
    const browserDecl = declareMediumLaserAttack(
      browserRecovered,
      mediumLaserId,
    );
    const serverDecl = declareMediumLaserAttack(serverRecovered, mediumLaserId);

    expect(liveDecl.toHitNumber).toBe(5);
    expect(hostedDecl.toHitNumber).toBe(5);
    expect(hostedDecl.modifiers).toEqual(liveDecl.modifiers);
    expect(browserDecl.toHitNumber).toBe(5);
    expect(serverDecl.toHitNumber).toBe(5);
    expect(browserDecl.modifiers).toEqual(liveDecl.modifiers);
    expect(serverDecl.modifiers).toEqual(liveDecl.modifiers);
    expect(serverDecl.modifiers).toContainEqual(
      expect.objectContaining({ name: 'Partial Cover', value: 1 }),
    );
  });

  it('lowers base elevation to 0 on explicit elevation 0 and keeps 0 across a later partial TerrainChanged in browser and server recovery', async () => {
    const {
      live,
      hosted,
      mediumLaserId,
      localEvents,
      hostedEvents,
      browserRecovered,
      serverRecovered,
    } = await recoverCoverBattle({
      pilotWounds: 2,
      oppHullDown: true,
      terrainEvents: [
        {
          terrain: TerrainType.Rubble,
          elevation: 0,
          reason: 'damageable_cover_hit',
        },
        { terrain: TerrainType.Rough, reason: 'battlefield_wreckage' },
      ],
    });
    const replayHex = replayHexAt10(localEvents);
    expect(replayHexAt10(hostedEvents)).toEqual(replayHex);

    expect(browserRecovered.getGrid().hexes.get('1,0')).toMatchObject({
      elevation: 0,
      terrain: TerrainType.Rough,
    });
    expect(serverRecovered.getGrid().hexes.get('1,0')).toMatchObject({
      elevation: 0,
      terrain: TerrainType.Rough,
    });
    expect(replayHex?.elevation).toBe(0);

    // With cover elevation lowered to 0, hull-down and partial cover no longer apply -> Gunnery 4 + Wounds 2 = 6
    const liveDecl = declareMediumLaserAttack(live, mediumLaserId);
    const hostedDecl = declareMediumLaserAttack(hosted, mediumLaserId);
    const browserDecl = declareMediumLaserAttack(
      browserRecovered,
      mediumLaserId,
    );
    const serverDecl = declareMediumLaserAttack(serverRecovered, mediumLaserId);
    expect(browserDecl.toHitNumber).toBe(6);
    expect(serverDecl.toHitNumber).toBe(6);
    for (const current of [liveDecl, hostedDecl]) {
      expect(current.toHitNumber).toBe(browserDecl.toHitNumber);
      expect(current.modifiers).toEqual(browserDecl.modifiers);
    }
    expect(serverDecl.modifiers).toEqual(browserDecl.modifiers);
    expect(hosted.getState().terrainOverrides).toStrictEqual(
      live.getState().terrainOverrides,
    );
    expect(
      serverDecl.modifiers.some(
        (m) => m.name === 'Hull-Down' || m.name === 'Partial Cover',
      ),
    ).toBe(false);
  });

  it('preserves a previous explicit elevation 2 override across a later partial TerrainChanged in browser and server recovery', async () => {
    const {
      live,
      hosted,
      mediumLaserId,
      localEvents,
      hostedEvents,
      browserRecovered,
      serverRecovered,
    } = await recoverCoverBattle({
      pilotWounds: 0,
      oppHullDown: false,
      terrainEvents: [
        {
          terrain: TerrainType.Rubble,
          elevation: 2,
          reason: 'damageable_cover_hit',
        },
        { terrain: TerrainType.Rough, reason: 'battlefield_wreckage' },
      ],
    });
    const replayHex = replayHexAt10(localEvents);
    expect(replayHexAt10(hostedEvents)).toEqual(replayHex);

    expect(browserRecovered.getGrid().hexes.get('1,0')).toMatchObject({
      elevation: 2,
      terrain: TerrainType.Rough,
    });
    expect(hosted.getState().terrainOverrides).toStrictEqual(
      live.getState().terrainOverrides,
    );
    expect(serverRecovered.getGrid().hexes.get('1,0')).toMatchObject({
      elevation: 2,
      terrain: TerrainType.Rough,
    });
    expect(replayHex?.elevation).toBe(2);
    for (const current of [live, hosted]) {
      expect(current.getGrid().hexes.get('1,0')).toMatchObject({
        elevation: 2,
        terrain: TerrainType.Rough,
      });
    }
  });
});
