import { hexagonOf } from '@/utils/gameplay/boardShape';

import * as H from './GameplayLayout.commandPreview.test-helpers';

const {
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
  UnitType,
  buildAdjacentAttackPreview,
  buildLayoutPreviewInputs,
  createMinimalGrid,
  gridWithTerrain,
  makeState,
  makeUnitBinding,
  makeWeapon,
  terrainStringFromFeatures,
} = H;

type IMovementRangeHex = H.IMovementRangeHex;
describe('buildCommandPreviewInputs', () => {
  it('preserves represented push arm-missing restrictions before commit', () => {
    const inputs = buildAdjacentAttackPreview({
      attacker: { destroyedLocations: ['left_arm'] },
      unitBindings: [
        makeUnitBinding({ id: 'a1', unitType: UnitType.BATTLEMECH }),
        makeUnitBinding({
          id: 't1',
          name: 'Target Mek',
          side: GameSide.Opponent,
          unitType: UnitType.BATTLEMECH,
        }),
      ],
      physicalAttackType: 'push',
    });

    expect(inputs.physicalAttackOption).toMatchObject({
      attackType: 'push',
      restrictionsFailed: ['LimbMissing'],
      toHit: {
        allowed: false,
        restrictionReason: 'Both arms must be present to push',
        restrictionReasonCode: 'LimbMissing',
      },
    });
  });

  it('preserves represented push building-target restrictions before commit', () => {
    const inputs = buildAdjacentAttackPreview({
      unitBindings: [
        makeUnitBinding({ id: 'a1', unitType: UnitType.BATTLEMECH }),
        makeUnitBinding({
          id: 't1',
          name: 'Target Mek',
          side: GameSide.Opponent,
          unitType: UnitType.BATTLEMECH,
        }),
      ],
      grid: gridWithTerrain(
        { q: 1, r: 0 },
        terrainStringFromFeatures([{ type: TerrainType.Building, level: 1 }]),
      ),
      physicalAttackType: 'push',
    });

    expect(inputs.physicalAttackOption).toMatchObject({
      attackType: 'push',
      restrictionsFailed: ['TargetInsideBuilding'],
      toHit: {
        allowed: false,
        restrictionReason: 'Target is inside building',
        restrictionReasonCode: 'TargetInsideBuilding',
      },
    });
  });

  it('carries hovered movement projection inputs for the command preview', () => {
    const weapon = makeWeapon();
    const movementInfo: IMovementRangeHex = {
      hex: { q: 2, r: 0 },
      mpCost: 4,
      terrainCost: 1,
      elevationDelta: 1,
      elevationCost: 1,
      heatGenerated: 2,
      movementMode: 'tracked',
      reachable: false,
      movementType: MovementType.Run,
      blockedReason: 'Destination hex is occupied',
      movementInvalidReason: 'DestinationOccupied',
      movementInvalidDetails: 'Destination hex is occupied',
    };

    const inputs = buildLayoutPreviewInputs({
      currentState: makeState({ phase: GamePhase.Movement }),
      selectedUnitId: 'a1',
      activeTargetId: null,
      tokens: [],
      unitBindings: [],
      boardSize: hexagonOf(3),
      grid: createMinimalGrid(3),
      unitWeapons: { a1: [weapon] },
      hitChance: null,
      movementInfo,
      highlightPath: [],
      hoverUnreachable: true,
    });

    expect(inputs).toMatchObject({
      hitChance: null,
      movementInfo,
      highlightPath: [],
      hoverUnreachable: true,
    });
    expect(inputs.combatInfo).toBeUndefined();
  });
});
