/**
 * GameEngine.helpers — toAIUnitState producer contract.
 *
 * Audit 2026-06-09 finding A-9: the reconciliation merge `7f22e4f22`
 * dropped `prone`, `unitType`, and `abilities` from `toAIUnitState`
 * while `BotPlayer` kept consuming them — `BotPlayer.takeTurn` passes
 * `{ pilotAbilities: unit.abilities }` into movement option generation
 * and reads `unit.prone` for the voluntary go-prone gate. These tests
 * lock the producer side of that contract so the AI never silently
 * loses posture/type/SPA visibility again.
 */

import { toAIUnitState } from '@/engine/GameEngine.helpers';
import {
  createMinimalUnitState,
  createMinimalWeapon,
  toAIUnitState as runnerView,
} from '@/simulation/runner/SimulationRunnerSupport';
import { Facing, GameSide, type IUnitGameState } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  createGridFromHexTerrain,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

describe('toAIUnitState', () => {
  const position = { q: 0, r: 0 };

  it('keeps absolute torso facing and per-install locations while applying live damage exactly once', () => {
    const unit: IUnitGameState = {
      ...createMinimalUnitState('unit-4', GameSide.Player, position),
      facing: Facing.North,
      secondaryFacing: Facing.Southeast,
      weaponLocationById: { a: 'LL', b: 'CT', c: 'RA' },
      jammedWeapons: ['a'],
      destroyedArtemisFcs: [
        { kind: 'artemis_iv', componentName: 'Artemis IV', location: 'RA' },
      ],
      ammo: { legacy: 7 },
    };
    const weapons = [
      createMinimalWeapon('a'),
      { ...createMinimalWeapon('b'), location: 'RT' },
      { ...createMinimalWeapon('c'), hasArtemisIV: true },
    ];
    const ai = toAIUnitState(unit, weapons, 3);
    expect(ai.secondaryFacing).toBe(Facing.Southeast);
    expect(ai.weapons.map((w) => w.location)).toEqual(['LL', 'RT', 'RA']);
    expect(ai.weapons.map((w) => w.destroyed)).toEqual([true, false, false]);
    expect(ai.weapons[2].hasArtemisIV).toBeUndefined();
    expect(ai.weapons).toEqual(runnerView(unit, weapons).weapons);
    expect(weapons[0]).toEqual(createMinimalWeapon('a'));
    expect(weapons[2].hasArtemisIV).toBe(true);
    expect(ai.ammo).toEqual({ legacy: 7 });
    expect(toAIUnitState(unit, [], 4).weapons).toEqual([]);
    expect(
      toAIUnitState({ ...unit, prone: true }, weapons, 4).secondaryFacing,
    ).toBeUndefined();
  });

  it("projects represented family even when the legacy type is absent and reads a vehicle's secondary facing as its turret's", () => {
    const unit: IUnitGameState = {
      ...createMinimalUnitState('unit-5', GameSide.Player, position),
      unitType: undefined,
      torsoTwist: 'left',
      secondaryFacing: Facing.Southeast,
      combatState: {
        kind: 'vehicle',
        state: createVehicleCombatState({
          unitId: 'unit-5',
          motionType: GroundMotionType.TRACKED,
          originalCruiseMP: 4,
          armor: {},
          structure: {},
        }),
      },
    };
    const ai = toAIUnitState(unit, [], 4);
    expect(ai.combatStateKind).toBe('vehicle');
    expect(ai.torsoTwist).toBeUndefined();
    expect(ai.secondaryFacing).toBe(Facing.Southeast);
  });

  it('propagates prone, unitType, and abilities that BotPlayer consumes', () => {
    // Producer fixture mirrors a hydrated session unit: prone BattleMech
    // with pilot SPAs, exactly the state BotPlayer branches on.
    const unit = {
      ...createMinimalUnitState('unit-1', GameSide.Player, position),
      prone: true,
      unitType: 'BattleMech',
      abilities: ['hot_dog', 'dodge'] as const,
    };

    const aiState = toAIUnitState(unit, [], 4);

    expect(aiState.prone).toBe(true);
    expect(aiState.unitType).toBe('BattleMech');
    expect(aiState.abilities).toEqual(['hot_dog', 'dodge']);
  });

  it('defaults prone to false when the session unit omits posture state', () => {
    // Legacy synthetic fixtures never set `prone`; the AI contract is an
    // explicit boolean so downstream checks never see undefined.
    const unit = {
      ...createMinimalUnitState('unit-2', GameSide.Opponent, position),
      prone: undefined,
    };

    const aiState = toAIUnitState(unit, [], 4);

    expect(aiState.prone).toBe(false);
  });

  it('keeps the retreat latch and identity fields intact alongside the restored fields', () => {
    // Guard the surrounding contract: restoring A-9 fields must not
    // disturb the existing retreat/identity propagation.
    const unit = {
      ...createMinimalUnitState('unit-3', GameSide.Player, position),
      isRetreating: true,
      retreatTargetEdge: 'north' as const,
    };

    const aiState = toAIUnitState(unit, [], 3);

    expect(aiState.unitId).toBe('unit-3');
    expect(aiState.gunnery).toBe(3);
    expect(aiState.isRetreating).toBe(true);
    expect(aiState.retreatTargetEdge).toBe('north');
  });
});

describe('seedHexTerrainFromGrid', () => {
  it.each([
    { fuelTankId: 'tank-3' },
    { fuelTankElevation: 0 },
    { cliffTopExits: [1, 3] },
    { isOnFire: false },
  ])('keeps metadata on a level-zero clear hex %j', (metadata) => {
    const tile = {
      coordinate: { q: 0, r: 1 },
      elevation: 0,
      features: [{ type: TerrainType.Clear, level: 0, ...metadata }],
    };
    const grid = createGridFromHexTerrain(2, [tile]);
    const seed = seedHexTerrainFromGrid(grid);
    expect(seed).toEqual([tile]);
    expect(createGridFromHexTerrain(2, seed)).toEqual(grid);
  });

  it('omits plain clear hexes from the recording', () => {
    expect(seedHexTerrainFromGrid(createGridFromHexTerrain(2, []))).toEqual([]);
  });
});
