/**
 * `forecastAcceptedMove` previews what an accepted move will roll at commit.
 * When a prone Mek leaves its hex, the commit path
 * (`commitInteractiveSessionMovement` in
 * `packages/engine/src/engine/InteractiveSession.actions.movement.ts`) first calls
 * `attemptStandUp` (`packages/engine/src/utils/gameplay/gameSessionPSR.ts`), which rolls the
 * stand-up PSR against `projectStandUpPsr` (`packages/engine/src/utils/gameplay/standUpRules.ts`)
 * before `declareMovement` and the terrain/running checks. The preview must
 * therefore announce that stand-up roll first, exactly once, at the target
 * number `projectStandUpPsr` reports, keep the later checks after it, and
 * announce no stand-up roll when the unit is already standing or the rule
 * owner says no roll is needed (all-legs quad).
 */

import { describe, expect, it } from '@jest/globals';

import {
  type Facing,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
  type StandUpMode,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { forecastAcceptedMove } from '@/utils/gameplay/movement/acceptedMoveForecast';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

const PILOTING = 5;
const CAPABILITY: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 4 };
const QUAD_CAPABILITY: IMovementCapability = {
  ...CAPABILITY,
  standUpCapability: { standUpLegProfile: 'quad' },
} as IMovementCapability;
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);

function makeGrid(terrain: Readonly<Record<string, string>> = {}): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -8; q <= 8; q++) {
    for (let r = -8; r <= 8; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[key] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 8 }, hexes };
}

function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: PILOTING,
  };
}

function sessionAtMovement(patch: Partial<IUnitGameState>): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [makeUnit('m1', GameSide.Player), makeUnit('opp', GameSide.Opponent)],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  const m1 = session.currentState.units.m1;
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: { ...session.currentState.units, m1: { ...m1, ...patch } },
    },
  };
}

function preview(
  session: IGameSession,
  options: {
    readonly grid?: IHexGrid;
    readonly capability?: IMovementCapability;
    readonly standUpMode?: StandUpMode;
    readonly movementType?: MovementType;
  } = {},
) {
  const unit = session.currentState.units.m1;
  const grid = options.grid ?? makeGrid();
  const capability = options.capability ?? CAPABILITY;
  const movementType = options.movementType ?? MovementType.Walk;
  // Careful standing is a whole-turn, zero-hex Walk.
  const to =
    options.standUpMode === 'careful'
      ? unit.position
      : hexNeighbor(unit.position, unit.facing);
  const validated = validateCommittedMovement({
    grid,
    unit,
    to,
    facing: unit.facing,
    movementType,
    capability,
    ...(options.standUpMode ? { standUpMode: options.standUpMode } : {}),
    optionalRules: session.config.optionalRules,
  });
  if (!validated.valid) {
    throw new Error(`fixture move refused: ${validated.reason}`);
  }
  return {
    unit,
    to,
    forecast: forecastAcceptedMove({
      session,
      unit,
      grid,
      capability,
      movementType,
      facing: unit.facing,
      to,
      validated,
      ...(options.standUpMode ? { standUpMode: options.standUpMode } : {}),
    }),
  };
}

function standUpRows(
  checks: readonly { readonly reasonCode?: string }[],
): number {
  return checks.filter((check) => check.reasonCode === PSRTrigger.StandingUp)
    .length;
}

describe('forecastAcceptedMove: voluntary stand-up from prone', () => {
  it('announces the stand-up roll first, once, in the starting hex at the rule-owner target number', () => {
    const session = sessionAtMovement({ prone: true });
    const { unit, forecast } = preview(session);
    const owner = projectStandUpPsr({
      grid: undefined,
      unitState: unit,
      unitPiloting: PILOTING,
      movementCapability: CAPABILITY,
    });

    expect(owner.required).toBe(true);
    expect(owner.targetNumber).toBe(PILOTING);
    expect(standUpRows(forecast.checks)).toBe(1);
    expect(forecast.checks[0]).toEqual(
      expect.objectContaining({
        reason: 'Standing up',
        reasonCode: PSRTrigger.StandingUp,
        hex: unit.position,
        step: 0,
        targetNumber: owner.targetNumber,
        additionalModifier: 0,
      }),
    );
  });

  it('applies the careful-stand -2 from the rule owner to the announced target', () => {
    const session = sessionAtMovement({ prone: true });
    const { unit, forecast } = preview(session, { standUpMode: 'careful' });
    const owner = projectStandUpPsr({
      grid: undefined,
      unitState: unit,
      unitPiloting: PILOTING,
      movementCapability: CAPABILITY,
      standUpMode: 'careful',
    });

    expect(owner.targetNumber).toBe(PILOTING - 2);
    expect(forecast.checks[0]).toEqual(
      expect.objectContaining({
        reasonCode: PSRTrigger.StandingUp,
        targetNumber: owner.targetNumber,
      }),
    );
    expect(standUpRows(forecast.checks)).toBe(1);
  });

  it('counts neither a roll nor the heat of standing for a turn while prone', () => {
    const session = sessionAtMovement({ prone: true });
    const unit = session.currentState.units.m1;
    const order = {
      unit,
      grid: makeGrid(),
      capability: CAPABILITY,
      movementType: MovementType.Walk,
      facing: ((unit.facing + 1) % 6) as Facing,
      to: unit.position,
      stayProne: true,
    };
    const validated = validateCommittedMovement(order);
    if (!validated.valid) throw new Error(validated.reason);

    const forecast = forecastAcceptedMove({ ...order, session, validated });

    expect(standUpRows(forecast.checks)).toBe(0);
    expect(forecast).toMatchObject({ heatGenerated: 1 });
  });

  it('keeps the later terrain check after the stand-up roll', () => {
    const base = sessionAtMovement({ prone: true });
    const unit = base.currentState.units.m1;
    const water = hexNeighbor(unit.position, unit.facing);
    const grid = makeGrid({ [coordToKey(water)]: WATER_1 });

    const { forecast } = preview(base, { grid });

    expect(forecast.checks.map((check) => check.reasonCode)).toEqual([
      PSRTrigger.StandingUp,
      PSRTrigger.EnteringWater,
    ]);
    expect(forecast.checks[1]).toEqual(
      expect.objectContaining({ hex: water, additionalModifier: -1 }),
    );
  });

  it('does not promise terrain checks or a numeric roll when standing is impossible', () => {
    const base = sessionAtMovement({
      prone: true,
      componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, gyroHits: 2 },
    });
    const { position, facing } = base.currentState.units.m1;
    const grid = makeGrid({
      [coordToKey(hexNeighbor(position, facing))]: WATER_1,
    });
    const { forecast } = preview(base, { grid });
    expect(forecast).toMatchObject({
      blockedReason: expect.stringMatching(/cannot stand/i),
    });
    expect(forecast.checks).toEqual([]);
  });

  it('announces no stand-up roll for a unit that is already standing', () => {
    const session = sessionAtMovement({ prone: false });
    const { forecast } = preview(session);

    expect(standUpRows(forecast.checks)).toBe(0);
  });

  it('announces no stand-up roll when the rule owner grants an all-legs quad an automatic stand', () => {
    const session = sessionAtMovement({ prone: true, isQuad: true });
    const { unit, forecast } = preview(session, {
      capability: QUAD_CAPABILITY,
    });
    const owner = projectStandUpPsr({
      grid: undefined,
      unitState: unit,
      unitPiloting: PILOTING,
      movementCapability: QUAD_CAPABILITY,
    });

    expect(owner.required).toBe(false);
    expect(standUpRows(forecast.checks)).toBe(0);
  });
});
