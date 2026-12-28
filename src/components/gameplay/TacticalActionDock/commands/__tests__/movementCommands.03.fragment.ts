import * as H from './movementCommands.test-helpers';

const { buildMovementCommands, makeCtx } = H;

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
          // With 1 MP used, the run has too little left.
          activeUnitMpSpentBeforeFall: 1,
          movementCapability: {
            walkMP: 1,
            runMP: 2,
            jumpMP: 0,
            evadeBarred: 'A unit with a hip critical cannot evade',
          },
        }),
      ),
    ).toEqual({
      available: false,
      reason: 'Needs 2 MP to enter hull-down.',
    });
  });

  // The MP already used counts, and past the walk MP hull down is a run
  // (MoveStep.java:2460-2540).
  it.each([
    [0, true],
    [3, true],
    [4, false],
  ])(
    'offers hull down to a unit that used %i of 5 MP: %s',
    (used, available) => {
      const hullDown = commands.find((c) => c.id === 'movement.hullDown')!;

      expect(
        hullDown.availability(
          makeCtx({
            activeUnitProne: false,
            activeUnitMpSpentBeforeFall: used,
            movementCapability: { walkMP: 3, runMP: 5, jumpMP: 0 },
          }),
        ).available,
      ).toBe(available);
    },
  );

  // An evading 'Mech is running (MoveStep.java:2256), so hull down may take its
  // running MP.
  it('offers hull down on 1 Walk MP to a unit that can evade', () => {
    const hullDown = commands.find((c) => c.id === 'movement.hullDown')!;

    expect(
      hullDown.availability(
        makeCtx({
          activeUnitProne: false,
          movementCapability: { walkMP: 1, runMP: 2, jumpMP: 0 },
        }),
      ),
    ).toEqual({ available: true });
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

  it('offers go prone to a standing Mek and explains the blockers', () => {
    const goProne = commands.find((c) => c.id === 'movement.goProne')!;

    // MoveStep.java:2865-2874: a standing 'Mech drops prone for 1 MP.
    expect(
      goProne.availability(
        makeCtx({
          activeUnitProne: false,
          activeUnitHullDown: false,
        }),
      ),
    ).toEqual({ available: true });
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
      reason: 'Go Prone is only available for Mek-style movement.',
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
