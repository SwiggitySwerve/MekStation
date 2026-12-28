/**
 * Phase 2 shared-rules parity tests for live AI (`InteractiveSession.ai.ts`)
 * and complete-game AI movement (`GameEngine.phases.ts`).
 *
 * Verifies:
 * 1. Live AI weapon attacks reuse the authoritative player declaration/context
 *    builder (`declareInteractiveSessionAttackGroup`) for positions, range,
 *    terrain/LOS, family cover rules, MekStation v1 defaults (pilot wounds +1,
 *    hull-down+cover replace +2 / no-cover 0), C3 networks, equipment (AMS
 *    mount resolution, weapon quirks, indirect-fire spotter), and legality.
 * 2. Both `InteractiveSession.ai.ts` and `GameEngine.phases.ts` pass
 *    `groundTurnRulesForUnit` and actual current-phase standing state
 *    (`UnitStood`) into `planMovement`.
 *
 * Pinned reference: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - Turning & standing: `TurnStep.java:76-96`, `GetUpStep.java:62-63`,
 *   `CarefulStandStep.java:67`, `MoveStep.java:575`, `Mek.java:1397-1404`.
 * - Ranged cover / wounds (local MekStation v1 defaults diverge intentionally):
 *   `ComputeAttackerToHitMods.java:423-451`, `LosEffects.java:1142-1157`,
 *   `ComputeTerrainMods.java:155,284-308`; local decisions documented in
 *   `docs/CAMPAIGN-HOUSE-RULES.md:15-26`.
 */

import { describe, expect, it } from '@jest/globals';

import type {
  IAttackEvent,
  IMovementEvent,
  IRetreatEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { appendEvent } from '@/utils/gameplay/gameSession';

import { runMovementPhase } from '../GameEngine.phases';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions';
import {
  runInteractiveSessionAITurn,
  type IInteractiveSessionAIContext,
} from '../InteractiveSession.ai';
import { makeGrid } from './attackSessionFixtures';
import {
  buildPositionedSession,
  makeAmsWeapon,
  makeLrm15,
  makeMediumLaser,
} from './combatParityFixtures.test-helpers';

class ScriptedAttackBot extends BotPlayer {
  constructor(
    private readonly attack: Omit<IAttackEvent['payload'], 'attackerId'>,
  ) {
    super(new SeededRandom(17));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playAttackPhase(attacker: IAIUnitState): IAttackEvent | null {
    return {
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId: attacker.unitId,
        ...this.attack,
      },
    };
  }
}

class ScriptedMoveBot extends BotPlayer {
  constructor(
    private readonly unitId: string,
    private readonly to: IHexCoordinate,
    private readonly facing: Facing,
    private readonly movementType: MovementType = MovementType.Walk,
  ) {
    super(new SeededRandom(23));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playMovementPhase(unit: IAIUnitState): IMovementEvent | null {
    if (unit.unitId !== this.unitId) return null;
    return {
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: unit.unitId,
        from: unit.position,
        to: this.to,
        facing: this.facing,
        movementType: this.movementType,
        mpUsed: 1,
        heatGenerated: 1,
      },
    };
  }
}

function runAI(
  initialSession: IGameSession,
  options: {
    readonly side: GameSide;
    readonly unitId?: string;
    readonly grid: IHexGrid;
    readonly botPlayer: BotPlayer;
    readonly weaponsByUnit?: Map<string, readonly IWeapon[]>;
    readonly movementByUnit?: Map<string, IMovementCapability>;
    readonly gunneryByUnit?: Map<string, number>;
  },
): IGameSession {
  let session = initialSession;
  const context: IInteractiveSessionAIContext = {
    side: options.side,
    getSession: () => session,
    setSession: (next) => {
      session = next;
    },
    appendAndPersistEvent: (event) => {
      session = appendEvent(session, event);
    },
    weaponsByUnit: options.weaponsByUnit ?? new Map(),
    movementByUnit: options.movementByUnit ?? new Map(),
    gunneryByUnit: options.gunneryByUnit ?? new Map(),
    pilotingByUnit: new Map(),
    tonnageByUnit: new Map(),
    grid: options.grid,
    botPlayer: options.botPlayer,
  };
  runInteractiveSessionAITurn(context, options.unitId);
  return session;
}

function attackDeclaredPayloads(
  session: IGameSession,
  fromIndex = 0,
): readonly IAttackDeclaredPayload[] {
  return session.events
    .slice(fromIndex)
    .filter((e) => e.type === GameEventType.AttackDeclared)
    .map((e) => e.payload as IAttackDeclaredPayload);
}

function movementDeclaredPayloads(
  session: IGameSession,
  fromIndex = 0,
): readonly IMovementDeclaredPayload[] {
  return session.events
    .slice(fromIndex)
    .filter((e) => e.type === GameEventType.MovementDeclared)
    .map((e) => e.payload as IMovementDeclaredPayload);
}

describe('Interactive AI weapon attack parity with authoritative player builder (R1)', () => {
  const baseUnits: readonly IGameUnit[] = [
    {
      id: 'opponent-1',
      name: 'Wolverine',
      side: GameSide.Opponent,
      unitRef: 'wolverine',
      pilotRef: 'pilot-a',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
    },
    {
      id: 'player-1',
      name: 'Shadow Hawk',
      side: GameSide.Player,
      unitRef: 'shadow-hawk',
      pilotRef: 'pilot-t',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
    },
  ];

  it('keeps hull-down without partial cover at +0 (TN 6 with 2 wounds) and cover without hull-down at +1 (TN 7)', () => {
    const clearGrid = makeGrid(6);
    const coverGrid = makeGrid(6, [{ coord: { q: 1, r: 0 }, elevation: 1 }]);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);

    const hdNoCoverSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: baseUnits,
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
          pilotWounds: 2,
        },
        {
          id: 'player-1',
          position: { q: 2, r: 0 },
          facing: Facing.Southwest,
          hullDown: true,
        },
      ],
    });
    const hdNoCoverAI = attackDeclaredPayloads(
      runAI(hdNoCoverSession, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid: clearGrid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      hdNoCoverSession.events.length,
    )[0];
    expect(hdNoCoverAI.toHitNumber).toBe(6);
    expect(
      hdNoCoverAI.modifiers.find((m) => m.name === 'Hull-Down'),
    ).toBeUndefined();

    const coverNoHdSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: baseUnits,
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
          pilotWounds: 2,
        },
        {
          id: 'player-1',
          position: { q: 2, r: 0 },
          facing: Facing.Southwest,
          hullDown: false,
        },
      ],
    });
    const coverNoHdAI = attackDeclaredPayloads(
      runAI(coverNoHdSession, {
        side: GameSide.Opponent,
        unitId: 'opponent-1',
        grid: coverGrid,
        weaponsByUnit,
        botPlayer: new ScriptedAttackBot({
          targetId: 'player-1',
          weapons: ['ml-1'],
        }),
      }),
      coverNoHdSession.events.length,
    )[0];
    expect(coverNoHdAI.toHitNumber).toBe(7);
    expect(
      coverNoHdAI.modifiers.find((m) => m.name === 'Partial Cover')?.value,
    ).toBe(1);
  });

  it('resolves indirect fire spotters and equipment (selected AMS mounts) identically to player declarations', () => {
    const grid = makeGrid(10, [
      { coord: { q: 2, r: 0 }, terrain: TerrainType.LightWoods },
      { coord: { q: 3, r: 0 }, terrain: TerrainType.HeavyWoods },
    ]);
    const indirectUnits: readonly IGameUnit[] = [
      baseUnits[0],
      {
        id: 'opponent-spotter',
        name: 'Spotter',
        side: GameSide.Opponent,
        unitRef: 'spotter',
        pilotRef: 'pilot-s',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
      },
      {
        ...baseUnits[1],
        ammoConstruction: [
          {
            binId: 'ams-bin-1',
            weaponType: 'ams',
            location: 'center_torso',
            maxRounds: 12,
            damagePerRound: 0,
            isExplosive: true,
          },
        ],
      },
    ];
    const session = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: indirectUnits,
      mapRadius: 10,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        {
          id: 'opponent-spotter',
          position: { q: 5, r: 1 },
          facing: Facing.North,
        },
        { id: 'player-1', position: { q: 5, r: 0 }, facing: Facing.Southwest },
      ],
    });

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeLrm15('lrm-15-1')]],
      ['player-1', [makeAmsWeapon('ams-1')]],
    ]);
    const playerIndirect = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponIds: ['lrm-15-1'],
      selectedAMSWeaponIds: { 'lrm-15-1': 'ams-1' },
      grid,
      targetHex: { q: 5, r: 0 },
    });
    const aiIndirect = runAI(session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid,
      weaponsByUnit,
      botPlayer: new ScriptedAttackBot({
        targetId: 'player-1',
        weapons: ['lrm-15-1'],
        selectedAMSWeaponIds: { 'lrm-15-1': 'ams-1' },
      }),
    });

    const playerPayload = attackDeclaredPayloads(
      playerIndirect,
      session.events.length,
    )[0];
    const aiPayload = attackDeclaredPayloads(
      aiIndirect,
      session.events.length,
    )[0];
    expect(aiPayload).toBeDefined();
    expect(aiPayload.toHitNumber).toBe(playerPayload.toHitNumber);
    expect(aiPayload.modifiers).toEqual(playerPayload.modifiers);
    expect(aiPayload.selectedAMSWeaponMounts).toEqual(
      playerPayload.selectedAMSWeaponMounts,
    );
    expect(aiPayload.selectedAMSWeaponMounts?.['lrm-15-1']).toBeDefined();

    // The same defender cannot promise a single-use mount to another volley
    // while the first declaration is still pending.
    const second = applyInteractiveSessionAttack({
      session: playerIndirect,
      weaponsByUnit: new Map([
        ...weaponsByUnit,
        ['opponent-spotter', [makeLrm15('second-lrm')]],
      ]),
      attackerId: 'opponent-spotter',
      targetId: 'player-1',
      weaponIds: ['second-lrm'],
      selectedAMSWeaponIds: { 'second-lrm': 'ams-1' },
      grid,
      targetHex: { q: 5, r: 0 },
    });
    expect(second.events.slice(playerIndirect.events.length)).toContainEqual(
      expect.objectContaining({
        type: GameEventType.AttackInvalid,
        payload: expect.objectContaining({
          reason: 'InvalidTarget',
          weaponId: 'second-lrm',
          details: expect.stringMatching(/AMS/i),
        }),
      }),
    );
    expect(
      aiIndirect.events
        .slice(session.events.length)
        .some((e) => e.type === GameEventType.IndirectFireSpotterSelected),
    ).toBe(true);
  });

  it('rejects illegal AI shots (blocked LOS without spotter, hull-down leg weapons) cleanly and still locks activation', () => {
    const blockedGrid = makeGrid(8, [
      { coord: { q: 2, r: 0 }, terrain: TerrainType.LightWoods },
      { coord: { q: 3, r: 0 }, terrain: TerrainType.HeavyWoods },
    ]);
    const losSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: baseUnits,
      mapRadius: 8,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
        },
        { id: 'player-1', position: { q: 5, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const mlMap = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('ml-1')]],
    ]);
    const losResult = runAI(losSession, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: blockedGrid,
      weaponsByUnit: mlMap,
      botPlayer: new ScriptedAttackBot({
        targetId: 'player-1',
        weapons: ['ml-1'],
      }),
    });
    expect(
      losResult.events.slice(losSession.events.length).map((e) => e.type),
    ).toEqual([GameEventType.AttackLocked]);

    // Hull-down BattleMech firing a leg-mounted weapon
    const clearGrid = makeGrid(6);
    const legSession = buildPositionedSession({
      targetPhase: GamePhase.WeaponAttack,
      units: baseUnits,
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.Northeast,
          hullDown: true,
        },
        { id: 'player-1', position: { q: 2, r: 0 }, facing: Facing.Southwest },
      ],
    });
    const legMap = new Map<string, readonly IWeapon[]>([
      ['opponent-1', [makeMediumLaser('leg-ml', { location: 'left_leg' })]],
    ]);
    const legResult = runAI(legSession, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: clearGrid,
      weaponsByUnit: legMap,
      botPlayer: new ScriptedAttackBot({
        targetId: 'player-1',
        weapons: ['leg-ml'],
      }),
    });
    expect(
      legResult.events.slice(legSession.events.length).map((e) => e.type),
    ).toEqual([GameEventType.AttackLocked]);
  });
});

describe('AI movement groundTurnRulesForUnit & standing condition parity', () => {
  function makeMovementUnits(isTripod = false): readonly IGameUnit[] {
    return [
      {
        id: 'opponent-1',
        name: 'Ares',
        side: GameSide.Opponent,
        unitRef: 'ares',
        pilotRef: 'pilot-m',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
        ...(isTripod ? { isTripod: true } : {}),
      },
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas',
        pilotRef: 'pilot-o',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
      },
    ];
  }

  function setupMovementScenario(options: {
    readonly isTripod?: boolean;
    readonly destroyedLocations?: readonly string[];
    readonly emitUnitStoodThisTurn?: boolean;
    readonly prone?: boolean;
  }): {
    readonly session: IGameSession;
    readonly grid: IHexGrid;
    readonly targetHex: IHexCoordinate;
  } {
    const grid = makeGrid(6);
    const session = buildPositionedSession({
      targetPhase: GamePhase.Movement,
      units: makeMovementUnits(options.isTripod),
      mapRadius: 6,
      placements: [
        {
          id: 'opponent-1',
          position: { q: 0, r: 0 },
          facing: Facing.North,
          prone: options.prone,
          destroyedLocations: options.destroyedLocations,
        },
        {
          id: 'player-1',
          position: { q: 4, r: 0 },
          facing: Facing.South,
        },
      ],
      ...(options.emitUnitStoodThisTurn
        ? { emitUnitStoodInTargetMovement: 'opponent-1' }
        : {}),
    });
    // Facing North (0), moving South to (0, 1) requires 3 consecutive turns before entering (0, 1).
    return { session, grid, targetHex: { q: 0, r: 1 } };
  }

  it('charges intact tripod only 1 MP for consecutive turns (2 MP total) and rejects a damaged-leg tripod in both AI movement runners', () => {
    const cap: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const movementByUnit = new Map([['opponent-1', cap]]);

    const intact = setupMovementScenario({
      isTripod: true,
      destroyedLocations: [],
    });
    const intactInteractive = runAI(intact.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: intact.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        intact.targetHex,
        Facing.South,
      ),
    });
    const intactComplete = runMovementPhase(
      intact.session,
      intact.grid,
      new ScriptedMoveBot('opponent-1', intact.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    expect(
      movementDeclaredPayloads(
        intactInteractive,
        intact.session.events.length,
      )[0],
    ).toMatchObject({ unitId: 'opponent-1', to: intact.targetHex, mpUsed: 2 });
    expect(
      movementDeclaredPayloads(intactComplete, intact.session.events.length)[0],
    ).toMatchObject({ unitId: 'opponent-1', to: intact.targetHex, mpUsed: 2 });

    // Damaged leg loses the tripod consecutive-turn benefit (Mek.java:1397-1403):
    // 3 turns + 1 step = 4 MP > walkMP 2 -> rejected in both runners.
    const badLeg = setupMovementScenario({
      isTripod: true,
      destroyedLocations: ['center_leg'],
    });
    const badLegInteractive = runAI(badLeg.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: badLeg.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        badLeg.targetHex,
        Facing.South,
      ),
    });
    const badLegComplete = runMovementPhase(
      badLeg.session,
      badLeg.grid,
      new ScriptedMoveBot('opponent-1', badLeg.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    expect(
      movementDeclaredPayloads(badLegInteractive, badLeg.session.events.length),
    ).toHaveLength(0);
    expect(
      movementDeclaredPayloads(badLegComplete, badLeg.session.events.length),
    ).toHaveLength(0);
  });

  it('retains the stand cost with free pre-step turns and otherwise charges normal turns', () => {
    const cap: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const movementByUnit = new Map([['opponent-1', cap]]);

    const stood = setupMovementScenario({
      prone: true,
      emitUnitStoodThisTurn: true,
    });
    const stoodInteractive = runAI(stood.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: stood.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        stood.targetHex,
        Facing.South,
      ),
    });
    const stoodComplete = runMovementPhase(
      stood.session,
      stood.grid,
      new ScriptedMoveBot('opponent-1', stood.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    // GetUpStep.java:62-63 charges 2 MP once. The initial turn is free
    // (TurnStep.java:78), leaving one of three MP for entry.
    expect(
      movementDeclaredPayloads(
        stoodInteractive,
        stood.session.events.length,
      )[0],
    ).toMatchObject({ unitId: 'opponent-1', to: stood.targetHex, mpUsed: 3 });
    expect(
      movementDeclaredPayloads(stoodComplete, stood.session.events.length)[0],
    ).toMatchObject({ unitId: 'opponent-1', to: stood.targetHex, mpUsed: 3 });

    // An upright unit that did not stand needs 3 turns + 1 entry, over its 3 MP.
    const notStood = setupMovementScenario({
      prone: false,
      emitUnitStoodThisTurn: false,
    });
    const notStoodInteractive = runAI(notStood.session, {
      side: GameSide.Opponent,
      unitId: 'opponent-1',
      grid: notStood.grid,
      movementByUnit,
      botPlayer: new ScriptedMoveBot(
        'opponent-1',
        notStood.targetHex,
        Facing.South,
      ),
    });
    const notStoodComplete = runMovementPhase(
      notStood.session,
      notStood.grid,
      new ScriptedMoveBot('opponent-1', notStood.targetHex, Facing.South),
      new Map(),
      movementByUnit,
      new Map(),
    );

    expect(
      movementDeclaredPayloads(
        notStoodInteractive,
        notStood.session.events.length,
      ),
    ).toHaveLength(0);
    expect(
      movementDeclaredPayloads(
        notStoodComplete,
        notStood.session.events.length,
      ),
    ).toHaveLength(0);
  });
});
