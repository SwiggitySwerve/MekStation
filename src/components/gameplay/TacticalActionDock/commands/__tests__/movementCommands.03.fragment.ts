import * as H from './movementCommands.test-helpers';

const {
  ActuatorType,
  GamePhase,
  GroundMotionType,
  LockState,
  MovementType,
  TerrainType,
  buildMovementCommands,
  makeComponentDamage,
  makeCtx,
  makeMovementProjection,
  terrainStringFromFeatures,
} = H;

type IComponentDamageState = H.IComponentDamageState;
type IMovementRangeHex = H.IMovementRangeHex;
type ITacticalCommandContext = H.ITacticalCommandContext;
describe('movementCommands', () => {
  const commands = buildMovementCommands();

  it('hull down explains existing hull-down, non-Mek, and MP blockers', () => {
    const hullDown = commands.find((c) => c.id === 'movement.hullDown')!;

    expect(
      hullDown.availability(
        makeCtx({
          activeUnitProne: false,
          activeUnitHullDown: true,
        }),
      ),
    ).toEqual({
      available: false,
      reason: 'Unit is already hull-down.',
    });
    expect(
      hullDown.availability(
        makeCtx({
          activeUnitProne: false,
          movementCapability: {
            walkMP: 4,
            runMP: 6,
            jumpMP: 0,
            movementMode: 'tracked',
            movementHeatProfile: 'none',
          },
        }),
      ),
    ).toEqual({
      available: false,
      reason: 'Hull-down entry is only available for Mek-style movement.',
    });
    expect(
      hullDown.availability(
        makeCtx({
          activeUnitProne: false,
          movementCapability: { walkMP: 1, runMP: 2, jumpMP: 0 },
        }),
      ),
    ).toEqual({
      available: false,
      reason: 'Needs 2 MP to enter hull-down.',
    });
  });

  it('go prone commits a 0 MP hull-down posture action for Mek-style units', () => {
    const goProne = commands.find((c) => c.id === 'movement.goProne')!;
    const ctx = makeCtx({
      activeUnitProne: false,
      activeUnitHullDown: true,
      movementCapability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });

    expect(goProne.availability(ctx)).toEqual({ available: true });
    expect(goProne.commit(ctx)).toEqual({
      actionId: 'go-prone',
      payload: {},
    });
  });

  it('go prone explains non-hull-down and non-Mek-style blockers', () => {
    const goProne = commands.find((c) => c.id === 'movement.goProne')!;

    expect(
      goProne.availability(
        makeCtx({
          activeUnitProne: false,
          activeUnitHullDown: false,
        }),
      ),
    ).toEqual({
      available: false,
      reason: 'Unit must be hull-down.',
    });
    expect(
      goProne.availability(
        makeCtx({
          activeUnitProne: false,
          activeUnitHullDown: true,
          movementCapability: {
            walkMP: 4,
            runMP: 6,
            jumpMP: 0,
            movementMode: 'tracked',
            movementHeatProfile: 'none',
          },
        }),
      ),
    ).toEqual({
      available: false,
      reason:
        'Hull-down go-prone action is only available for Mek-style movement.',
    });
  });

  it('gives beast-mounted infantry the orders of any infantry, none to mount or dismount', () => {
    const riders = (unitHeightProfile?: {
      readonly kind: 'infantry_mount';
      readonly mountedHeight: number;
    }) =>
      buildMovementCommands(
        makeCtx({
          activeUnitProne: false,
          movementCapability: {
            walkMP: 3,
            runMP: 5,
            jumpMP: 0,
            unitHeight: 1,
            unitHeightProfile,
          },
        }),
      ).map((command) => command.id);

    expect(riders({ kind: 'infantry_mount', mountedHeight: 1 })).toEqual(
      riders(),
    );
  });
});
