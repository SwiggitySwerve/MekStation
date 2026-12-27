import {
  GameEventType,
  UnitType,
  physicalPhaseSession,
  physicalContext,
  withUnitState,
  withPhysicalPositions,
  declarePhysicalAttack,
  type IUnitGameState,
  expectDeclarationRefused,
} from './battlemechPhysicalCombat.behavior.test-helpers';

/** A push with a valid destination, refused before anything is scheduled. */
function expectPushRefused(
  attacker: Partial<IUnitGameState>,
  target: Partial<IUnitGameState>,
  location: string,
): void {
  const session = declarePhysicalAttack(
    withPhysicalPositions(physicalPhaseSession(), attacker, target),
    'attacker',
    'target',
    'push',
    physicalContext({ pushDestinationValid: true }),
  );

  expect(
    session.events.filter(
      (event) => event.type === GameEventType.PhysicalAttackDeclared,
    ),
  ).toHaveLength(0);
  expect(
    session.events.find(
      (event) => event.type === GameEventType.PhysicalAttackResolved,
    )?.payload,
  ).toMatchObject({
    attackType: 'push',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    location,
  });
}

describe('BattleMech physical combat behavior validation lane', () => {
  it('rejects jump jet attacks after hydrated selected-leg weapon fire', () => {
    const session = declarePhysicalAttack(
      withPhysicalPositions(physicalPhaseSession(), {
        weaponsFiredThisTurn: ['medium-laser-0'],
        weaponLocationById: { 'medium-laser-0': 'RIGHT_LEG' },
      }),
      'attacker',
      'target',
      'jump-jet-attack',
      physicalContext({
        optionalRules: ['tacops_jump_jet_attack'],
        limb: 'rightLeg',
        rightReadyJumpJetCount: 2,
        standingAttackerHeightAboveTargetHeight: 1,
      }),
    );

    expectDeclarationRefused(
      session,
      'jump-jet-attack',
      'LegWeaponFiredThisTurn',
    );
  });

  it('rejects push declarations when either attacker arm is missing', () => {
    const session = declarePhysicalAttack(
      withPhysicalPositions(
        physicalPhaseSession(),
        { destroyedLocations: ['right_arm'] },
        {},
      ),
      'attacker',
      'target',
      'push',
      physicalContext({ pushDestinationValid: true }),
    );

    expectDeclarationRefused(session, 'push', 'LimbMissing');
  });

  it('rejects punch and kick declarations when source-required limbs are missing', () => {
    const missingArm = declarePhysicalAttack(
      withPhysicalPositions(
        physicalPhaseSession(),
        { destroyedLocations: ['right_arm'] },
        {},
      ),
      'attacker',
      'target',
      'punch',
      physicalContext({ limb: 'rightArm' }),
    );
    expectDeclarationRefused(missingArm, 'punch', 'LimbMissing');

    const missingLeg = declarePhysicalAttack(
      withPhysicalPositions(
        physicalPhaseSession(),
        { destroyedLocations: ['left_leg'] },
        {},
      ),
      'attacker',
      'target',
      'kick',
      physicalContext({ limb: 'rightLeg' }),
    );
    expectDeclarationRefused(missingLeg, 'kick', 'LimbMissing');
  });

  it('rejects push declarations when attacker or target is explicitly non-Mek', () => {
    expectPushRefused({ unitType: UnitType.VEHICLE }, {}, 'AttackerNotMek');
    expectPushRefused({}, { unitType: UnitType.PROTOMECH }, 'TargetNotMek');
  });

  it('rejects quad BattleMech push declarations before scheduling resolution', () => {
    expectPushRefused({ isQuad: true }, {}, 'AttackerQuad');
  });

  it('rejects airborne push attackers before scheduling resolution', () => {
    expectPushRefused({ isAirborne: true }, {}, 'AttackerAirborne');
  });

  it('rejects rear-flipped-arm push declarations before scheduling resolution', () => {
    expectPushRefused({ armsFlipped: true }, {}, 'ArmsFlipped');
  });

  it('rejects non-adjacent physical declarations before scheduling resolution', () => {
    let session = withUnitState(physicalPhaseSession(), 'attacker', {
      position: { q: 0, r: 0 },
    });
    session = withUnitState(session, 'target', {
      position: { q: 2, r: 0 },
    });
    const rejected = declarePhysicalAttack(
      session,
      'attacker',
      'target',
      'kick',
      physicalContext(),
    );

    expectDeclarationRefused(rejected, 'kick', 'TargetNotAdjacent');
  });
});
