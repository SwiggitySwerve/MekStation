import * as H from './GameplayLayout.commandPreview.test-helpers';

const {
  GameSide,
  MovementType,
  UnitType,
  buildAdjacentAttackPreview,
  createMinimalGrid,
  makeUnitBinding,
} = H;

describe('buildCommandPreviewInputs', () => {
  it('bridges the selected physical target and attack type into the shared physical projection', () => {
    const inputs = buildAdjacentAttackPreview({
      unitBindings: [makeUnitBinding({ id: 'a1', piloting: 4 })],
      physicalAttackType: 'punch',
      physicalAttackLimb: 'rightArm',
    });

    expect(inputs.combatInfo).toBeUndefined();
    expect(inputs.physicalTargetUnitId).toBe('t1');
    expect(inputs.physicalAttackType).toBe('punch');
    expect(inputs.physicalAttackLimb).toBe('rightArm');
    expect(inputs.physicalAttackOption).toMatchObject({
      attackType: 'punch',
      limb: 'rightArm',
      toHit: { allowed: true },
      restrictionsFailed: [],
    });
    expect(inputs.physicalAttackOption?.damage.targetDamage).toBeGreaterThan(0);
  });

  it('preserves restricted physical projection rows before commit', () => {
    const inputs = buildAdjacentAttackPreview({
      attacker: { movementThisTurn: MovementType.Stationary },
      physicalAttackType: 'charge',
    });

    expect(inputs.physicalAttackOption).toMatchObject({
      attackType: 'charge',
      restrictionsFailed: ['NoRunThisTurn'],
    });
    expect(inputs.physicalAttackOption?.toHit.allowed).toBe(false);
  });

  it('threads attacker movement mode into charge command previews', () => {
    const inputs = buildAdjacentAttackPreview({
      attacker: { movementThisTurn: MovementType.Run },
      unitBindings: [
        makeUnitBinding({
          unitType: UnitType.VEHICLE,
          movementMode: 'wige',
        }),
      ],
      physicalAttackType: 'charge',
    });

    expect(inputs.physicalAttackOption).toMatchObject({
      attackType: 'charge',
      restrictionsFailed: ['AttackerCannotCharge'],
    });
    expect(inputs.physicalAttackOption?.toHit.allowed).toBe(false);
  });

  it('preserves physical elevation restrictions from the shared map grid', () => {
    const baseGrid = createMinimalGrid(3);
    const hexes = new Map(baseGrid.hexes);
    const targetHex = hexes.get('1,0');
    expect(targetHex).toBeDefined();
    hexes.set('1,0', { ...targetHex!, elevation: 2 });

    const inputs = buildAdjacentAttackPreview({
      grid: { ...baseGrid, hexes },
      physicalAttackType: 'kick',
      physicalAttackLimb: 'rightLeg',
    });

    expect(inputs.physicalAttackOption).toMatchObject({
      attackType: 'kick',
      limb: 'rightLeg',
      restrictionsFailed: ['TargetElevationNotInRange'],
      toHit: {
        allowed: false,
        restrictionReason: 'Target elevation not in range',
        restrictionReasonCode: 'TargetElevationNotInRange',
      },
    });
  });

  it('preserves represented push target restrictions before commit', () => {
    const inputs = buildAdjacentAttackPreview({
      unitBindings: [
        makeUnitBinding({ id: 'a1', unitType: UnitType.BATTLEMECH }),
        makeUnitBinding({
          id: 't1',
          name: 'Target Vehicle',
          side: GameSide.Opponent,
          unitType: UnitType.VEHICLE,
        }),
      ],
      physicalAttackType: 'push',
    });

    expect(inputs.physicalAttackOption).toMatchObject({
      attackType: 'push',
      restrictionsFailed: ['TargetNotMek'],
      toHit: {
        allowed: false,
        restrictionReason: 'Push target must be a Mek',
        restrictionReasonCode: 'TargetNotMek',
      },
    });
  });
});
