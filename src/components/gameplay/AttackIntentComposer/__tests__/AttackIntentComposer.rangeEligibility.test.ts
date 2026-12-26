/**
 * Composer palette range and zero-range eligibility from the real units.
 * MegaMek 48fcb2f64a1b, Compute.java:1538-1548 (only infantry weapons and
 * battle armor fire at zero range) and Compute.java:2003-2017,2114-2124
 * (grounded DropShips measure from their closest occupied hex).
 */

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type {
  IAttackIntentState,
  IGameSession,
  IHexCoordinate,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { makeGrid } from '@/engine/__tests__/attackSessionFixtures';
import { battle } from '@/engine/__tests__/rangedProtoMechFixtures';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { Facing, FiringArc, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import {
  baseGameUnit,
  makeInfantryUnit,
  SAMPLE_GROUNDED_DROPSHIP,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import {
  anyLegalAssignment,
  buildWeaponPaletteRows,
} from '../AttackIntentComposer.model';

function status(
  id: string,
  overrides: Partial<IWeaponStatus> = {},
): IWeaponStatus {
  return {
    id,
    name: id,
    location: 'RA',
    mountingArc: FiringArc.Front,
    destroyed: false,
    firedThisTurn: false,
    heat: 0,
    damage: 2,
    ranges: { short: 1, medium: 2, long: 3 },
    ...overrides,
  } as IWeaponStatus;
}

const rifle = status('inf-laser-rifle', {
  name: 'Laser Rifle',
  location: 'TROOPERS',
});
const fieldGun = status('field', {
  name: 'Laser Rifle',
  location: 'FIELD_GUNS',
});

function session(
  attackerType: UnitType,
  targetType: UnitType,
  attackerAt: IHexCoordinate,
  targetAt: IHexCoordinate,
): IGameSession {
  const started = startGame(
    createGameSession(
      { mapRadius: 8, turnLimit: 0, optionalRules: [], victoryConditions: [] },
      [
        baseGameUnit({
          id: 'attacker',
          unitType: attackerType,
          ...(attackerType === UnitType.INFANTRY
            ? { infantryInit: makeInfantryUnit() }
            : {}),
        }),
        baseGameUnit({
          id: 'target',
          side: GameSide.Opponent,
          unitType: targetType,
          ...(targetType === UnitType.DROPSHIP ? SAMPLE_GROUNDED_DROPSHIP : {}),
        }),
      ],
    ),
    GameSide.Player,
  );
  const units = started.currentState.units;
  // The roster carries the unit type; live state may not.
  return {
    ...started,
    currentState: {
      ...started.currentState,
      units: {
        attacker: {
          ...units.attacker,
          unitType: undefined,
          position: attackerAt,
          facing: Facing.North,
        },
        target: {
          ...units.target,
          unitType: undefined,
          position: targetAt,
          facing: Facing.South,
        },
      },
    },
  };
}

function context(
  game: IGameSession,
  weapons: readonly IWeaponStatus[],
  viewerTokens?: readonly IUnitToken[],
): IAttackComposerContext {
  return {
    active: true,
    unit: game.currentState.units.attacker,
    attackerId: 'attacker',
    weapons,
    session: game,
    grid: createRecoveredGridFromSession(game),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
    ...(viewerTokens ? { viewerTokens } : {}),
  } as IAttackComposerContext;
}

const focused: IAttackIntentState = {
  focusedTargetId: 'target',
  composedTwist: null,
  assignments: [],
};

const origin = { q: 0, r: 0 };

describe('composer trajectory selection', () => {
  it.each(['laser', 'lrm-10-2'])(
    'never prices a blocked %s through a sibling launcher',
    (id) => {
      const grid = makeGrid(8, [{ coord: { q: 0, r: -2 }, elevation: 8 }]);
      const mixed = battle(5, { hits: 0, spotter: 1, grid });
      const launcher = 'lrm-10-1';
      const weapons = [id, launcher].map((key) =>
        status(key, {
          location: 'Torso',
          ranges: { short: 2, medium: 4, long: 6 },
        }),
      );
      const ctx = {
        ...context(mixed, weapons),
        unit: mixed.currentState.units.p1,
        attackerId: 'p1',
        grid,
      };
      const intent: IAttackIntentState = {
        ...focused,
        focusedTargetId: 'e1',
        assignments: [
          { weaponId: id, targetId: 'e1', mode: 'Direct' },
          { weaponId: launcher, targetId: 'e1' },
        ],
      };
      const rows = buildWeaponPaletteRows(intent, ctx);
      expect(rows.find((row) => row.weaponId === id)).toMatchObject({
        mode: 'Direct',
        finalToHit: null,
        assignmentBlockedReason: expect.any(String),
      });
      expect(rows.find((row) => row.weaponId === launcher)).toMatchObject({
        mode: 'Indirect',
        finalToHit: 9,
      });
      expect([
        ...projectComposerAssignments(intent, ctx).forecasts.keys(),
      ]).toEqual([launcher]);
      expect(anyLegalAssignment(intent, ctx)).toBe(true);
      expect(
        anyLegalAssignment(
          { ...intent, assignments: intent.assignments.slice(0, 1) },
          ctx,
        ),
      ).toBe(false);
    },
  );

  const game = session(UnitType.BATTLEMECH, UnitType.BATTLEMECH, origin, {
    q: 0,
    r: -2,
  });
  const launcher = status('lrm-5');
  const ctx = context(game, [launcher]);
  it('offers no indirect mode on a cannon, which shoots at hexes only', () => {
    const cannon = status('gun', { name: 'Sniper Cannon' });
    expect(
      buildWeaponPaletteRows(focused, context(game, [cannon]))[0]?.fireModes,
    ).toEqual([]);
  });

  it('keeps an illegal assignment editable while withholding Fire and its forecast', () => {
    const intent: IAttackIntentState = {
      ...focused,
      assignments: [
        { weaponId: launcher.id, targetId: 'target', mode: 'Indirect' },
      ],
    };
    expect(anyLegalAssignment(intent, ctx)).toBe(false);
    expect(buildWeaponPaletteRows(intent, ctx)[0]).toMatchObject({
      fireModes: ['Direct', 'Indirect'],
      mode: 'Indirect',
      toggleDisabled: false,
      finalToHit: null,
      assignmentBlockedReason: 'Indirect fire impossible with direct LOS.',
    });
    const direct: IAttackIntentState = {
      ...focused,
      assignments: [
        { weaponId: launcher.id, targetId: 'target', mode: 'Direct' },
      ],
    };
    expect(anyLegalAssignment(direct, ctx)).toBe(true);
    expect(
      projectComposerAssignments(direct, ctx).forecasts.get(launcher.id)
        ?.finalToHit,
    ).toBe(6);
  });
});

describe('composer palette zero-range eligibility', () => {
  it('lets a platoon assign personal weapons into its own hex, not field guns', () => {
    const game = session(
      UnitType.INFANTRY,
      UnitType.BATTLEMECH,
      origin,
      origin,
    );
    const rows = buildWeaponPaletteRows(
      focused,
      context(game, [rifle, fieldGun]),
    );
    expect(
      rows.map((row) => [row.toggleDisabled, row.toggleDisabledReason]),
    ).toEqual([
      [false, undefined],
      [true, 'Attacker and target occupy the same hex'],
    ]);
    expect(
      anyLegalAssignment(
        {
          ...focused,
          assignments: [{ weaponId: rifle.id, targetId: 'target' }],
        },
        context(game, [rifle, fieldGun]),
      ),
    ).toBe(true);
  });

  it('identifies the platoon from the roster when live state lacks a type', () => {
    const game = session(
      UnitType.INFANTRY,
      UnitType.BATTLEMECH,
      origin,
      origin,
    );
    const units = game.currentState.units;
    const untyped = {
      ...game,
      currentState: {
        ...game.currentState,
        units: {
          ...units,
          attacker: { ...units.attacker, combatState: undefined },
        },
      },
    };
    const rows = buildWeaponPaletteRows(focused, context(untyped, [rifle]));
    expect(rows[0].toggleDisabled).toBe(false);
  });

  it('keeps a Mek blocked in the same hex', () => {
    const game = session(
      UnitType.BATTLEMECH,
      UnitType.BATTLEMECH,
      origin,
      origin,
    );
    const rows = buildWeaponPaletteRows(focused, context(game, [status('w1')]));
    expect(rows[0].toggleDisabledReason).toBe(
      'Attacker and target occupy the same hex',
    );
  });
});

describe('composer palette range to real units', () => {
  it('accepts a grounded ship whose edge alone reaches the front arc', () => {
    const game = session(UnitType.BATTLEMECH, UnitType.DROPSHIP, origin, {
      q: 3,
      r: -2,
    });
    const intent = {
      ...focused,
      assignments: [{ weaponId: 'w1', targetId: 'target' }],
    };
    const ctx = context(game, [status('w1')]);
    for (const grid of [ctx.grid, null]) {
      const input = { ...ctx, grid };
      expect(buildWeaponPaletteRows(intent, input)[0]).toMatchObject({
        toggleDisabled: false,
        finalToHit: 6,
      });
      // The boardless forecast is advisory. Fire requires an attached map.
      expect(anyLegalAssignment(intent, input)).toBe(grid !== null);
    }
  });

  it('measures a grounded DropShip target from its nearest footprint hex', () => {
    const game = session(UnitType.BATTLEMECH, UnitType.DROPSHIP, origin, {
      q: 0,
      r: -4,
    });
    const weapons = [status('w1')];
    expect(
      buildWeaponPaletteRows(focused, context(game, weapons))[0],
    ).toMatchObject({ toggleDisabled: false });
    expect(
      anyLegalAssignment(
        { ...focused, assignments: [{ weaponId: 'w1', targetId: 'target' }] },
        context(game, weapons),
      ),
    ).toBe(true);
  });

  it('never gates on a target the viewer cannot see', () => {
    const game = session(UnitType.BATTLEMECH, UnitType.BATTLEMECH, origin, {
      q: 0,
      r: -2,
    });
    const tokens = [
      { unitId: 'attacker', fogStatus: 'visible' },
      { unitId: 'target', fogStatus: 'hidden' },
    ] as unknown as IUnitToken[];
    const weapons = [status('w1')];
    // Visible: in range and arc. Hidden: no live position is read.
    expect(
      buildWeaponPaletteRows(focused, context(game, weapons))[0].toggleDisabled,
    ).toBe(false);
    expect(
      buildWeaponPaletteRows(focused, context(game, weapons, tokens))[0]
        .toggleDisabled,
    ).toBe(true);
    expect(
      anyLegalAssignment(
        { ...focused, assignments: [{ weaponId: 'w1', targetId: 'target' }] },
        context(game, weapons, tokens),
      ),
    ).toBe(false);
  });
});

describe('composer forecast without a board', () => {
  function boardless(centerDistance: number) {
    const game = session(UnitType.BATTLEMECH, UnitType.DROPSHIP, origin, {
      q: 0,
      r: -centerDistance,
    });
    return projectComposerAssignments(
      { ...focused, assignments: [{ weaponId: 'w1', targetId: 'target' }] },
      { ...context(game, [status('w1')]), grid: null },
    ).forecasts.get('w1')?.finalToHit;
  }

  it('prices a grounded DropShip by its nearest footprint hex', () => {
    // Footprint distance 3 (long) at centre 4; 2 (medium) at centre 3.
    const long = boardless(4);
    expect(long).toBeDefined();
    expect(boardless(3)).toBe(long! - 2);
  });
});
