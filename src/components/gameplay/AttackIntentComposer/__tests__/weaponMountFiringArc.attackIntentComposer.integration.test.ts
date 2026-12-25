import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IGameSession } from '@/types/gameplay';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import {
  focusTargetReducer,
  INITIAL_ATTACK_INTENT_STATE,
  setComposedTwistReducer,
  toggleWeaponAssignmentReducer,
} from '@/lib/battle-session/planning/attackIntent';
import {
  deriveSecondaryTargetContext,
  deriveWeaponLegalityForTarget,
} from '@/lib/battle-session/planning/attackIntent.derive';
import { Facing, GameSide } from '@/types/gameplay';
import {
  leftArm,
  leftLeg,
  makeGrid,
  makeUnitState,
  rightArm,
  torsoFront,
  torsoRear,
} from '@/utils/gameplay/__tests__/weaponMountFiringArc.integration.test-helpers';

describe('A3 mount-aware torso twist projection & composer integration', () => {
  it('composer legality and forecast keep leg weapons untwisted while unlocking torso/arm weapons and respecting prone', () => {
    const grid = makeGrid();
    const attacker = makeUnitState('p1', {
      facing: Facing.North,
      secondaryFacing: Facing.North,
    });
    const enemyRightOfLegs = makeUnitState('e1', {
      side: GameSide.Opponent,
      position: { q: 2, r: -1 },
      facing: Facing.South,
    });
    const enemySecondary = makeUnitState('e2', {
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      facing: Facing.South,
    });

    // Under composedTwist = Northeast, torso & left arm unlock at (2,-1), but left leg stays blocked!
    const legality = deriveWeaponLegalityForTarget({
      weapons: [torsoFront, leftArm, leftLeg],
      attacker: {
        position: attacker.position,
        facing: attacker.facing,
      },
      composedTwist: Facing.Northeast,
      targetPosition: enemyRightOfLegs.position,
      grid,
      minimumRangeApplies: true,
    });
    expect(
      legality.map((o) => ({ id: o.weaponId, avail: o.available })),
    ).toEqual([
      { id: 'ct-ml', avail: true },
      { id: 'la-ml', avail: true },
      { id: 'll-ml', avail: false },
    ]);
    expect(legality[2].blockedReason).toBe('out of right-side arc');

    // Prone attacker cannot unlock torso weapon via composedTwist.
    const proneLegality = deriveWeaponLegalityForTarget({
      weapons: [torsoFront],
      attacker: {
        position: attacker.position,
        facing: attacker.facing,
        prone: true,
      },
      composedTwist: Facing.Northeast,
      targetPosition: enemyRightOfLegs.position,
      grid,
      minimumRangeApplies: true,
    });
    expect(proneLegality[0].available).toBe(false);

    // Forecast for primary target at (2,-1) under composedTwist forecasts torso weapon only, not leg weapon!
    let intent = focusTargetReducer(INITIAL_ATTACK_INTENT_STATE, 'e1');
    intent = setComposedTwistReducer(intent, Facing.Northeast);
    intent = toggleWeaponAssignmentReducer(intent, 'ct-ml');
    intent = toggleWeaponAssignmentReducer(intent, 'll-ml');

    const session = {
      units: [
        { id: 'p1', name: 'Attacker', side: GameSide.Player },
        { id: 'e1', name: 'Enemy 1', side: GameSide.Opponent },
        { id: 'e2', name: 'Enemy 2', side: GameSide.Opponent },
      ],
      currentState: {
        units: {
          p1: attacker,
          e1: enemyRightOfLegs,
          e2: enemySecondary,
        },
      },
      config: {},
      events: [],
    } as unknown as IGameSession;

    const composerContext: IAttackComposerContext = {
      active: true,
      attackerId: 'p1',
      unit: attacker,
      weapons: [torsoFront, leftLeg],
      session,
      grid,
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    };

    const forecasts = projectComposerAssignments(
      intent,
      composerContext,
    ).forecasts;
    expect(forecasts.has('ct-ml')).toBe(true);
    expect(forecasts.has('ll-ml')).toBe(false);

    // Secondary target context respects committed secondaryFacing when composedTwist is null.
    const committedTwistedIntent = toggleWeaponAssignmentReducer(
      focusTargetReducer(INITIAL_ATTACK_INTENT_STATE, 'e1'),
      'ct-ml',
    );
    const secondary = deriveSecondaryTargetContext(
      committedTwistedIntent,
      'e2',
      {
        position: attacker.position,
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
      },
      enemySecondary.position,
    );
    expect(secondary).toEqual({ isSecondary: true, inFrontArc: true });

    // Rear-mounted torso weapon shifts with composedTwist (unlocks SW (-2,2), blocks S (0,2)).
    const rearAtSw = deriveWeaponLegalityForTarget({
      weapons: [torsoRear],
      attacker: { position: attacker.position, facing: Facing.North },
      composedTwist: Facing.Northeast,
      targetPosition: { q: -2, r: 2 },
      grid,
      minimumRangeApplies: true,
    })[0];
    expect(rearAtSw.available).toBe(true);
    const rearAtSouth = deriveWeaponLegalityForTarget({
      weapons: [torsoRear],
      attacker: { position: attacker.position, facing: Facing.North },
      composedTwist: Facing.Northeast,
      targetPosition: { q: 0, r: 2 },
      grid,
      minimumRangeApplies: true,
    })[0];
    expect(rearAtSouth.available).toBe(false);

    // Secondary-target forecast path (forecastWithSecondaryOrNoGrid) filters out untwisted leg weapon
    // while forecasting twisted torso weapon with +1 secondary front-arc penalty.
    let splitIntent = focusTargetReducer(INITIAL_ATTACK_INTENT_STATE, 'e2');
    splitIntent = setComposedTwistReducer(splitIntent, Facing.Northeast);
    splitIntent = toggleWeaponAssignmentReducer(splitIntent, 'ra-ml');
    splitIntent = focusTargetReducer(splitIntent, 'e1');
    splitIntent = toggleWeaponAssignmentReducer(splitIntent, 'ct-ml');
    splitIntent = toggleWeaponAssignmentReducer(splitIntent, 'll-ml');
    const splitForecasts = projectComposerAssignments(splitIntent, {
      ...composerContext,
      weapons: [torsoFront, rightArm, leftLeg],
    }).forecasts;
    expect(splitForecasts.has('ra-ml')).toBe(true);
    expect(splitForecasts.get('ct-ml')?.finalToHit).toBe(5); // Gunnery 4 + Secondary front-arc +1
    expect(splitForecasts.has('ll-ml')).toBe(false);
  });
});
