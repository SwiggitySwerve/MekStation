/** The number shown for a melee attack counts the target's hex and what both
 * units did this turn, as the declared one does (PhysicalAttackAction.java:
 * 206-272, Compute.java:3184-3337, MegaMek 48fcb2f64a1b). */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { IHexGrid } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import {
  hasFallen,
  hasMoved,
  hasShutDown,
} from '@/engine/__tests__/unitCircumstances';
import { physicalOptionsByTarget } from '@/lib/battle-session/planning/physicalAttackOptions';
import {
  GameEventType,
  GamePhase,
  type IPhysicalAttackDeclaredPayload,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { computePushDisplacement } from '@/utils/gameplay/physicalAttacks/displacementOutcomeValidation';
import { calculatePhysicalToHit } from '@/utils/gameplay/physicalAttacks/toHit';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { EMPTY_DAMAGE } from '../PhysicalAttackPanel.helpers';
import {
  buildPhysicalAttackForecastInput,
  buildPhysicalAttackIntent,
} from '../PhysicalAttackPanel.model';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

it('adds 2 for heavy woods and takes 2 off for a stuck target', () => {
  const { session } = catalogBattle(ATLAS, 1);
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack) {
    session.advancePhase();
  }
  const battle = session.getSession();
  const { target } = battle.currentState.units;
  const open = createRecoveredGridFromSession(battle);
  const key = coordToKey(target.position);
  const woods: IHexGrid = {
    ...open,
    hexes: new Map(open.hexes).set(key, {
      ...open.hexes.get(key)!,
      terrain: TerrainType.HeavyWoods,
    }),
  };
  const kick = (grid: IHexGrid, isStuck: boolean) =>
    physicalOptionsByTarget(
      {
        ...battle,
        currentState: {
          ...battle.currentState,
          units: {
            ...battle.currentState.units,
            target: { ...target, isStuck },
          },
        },
      },
      new Map(),
      'attacker',
      grid,
    ).target.find(({ attackType }) => attackType === 'kick')!.toHit.finalToHit;

  const plain = kick(open, false);
  expect(Number.isFinite(plain)).toBe(true);
  expect(kick(woods, false)).toBe(plain + 2);
  expect(kick(open, true)).toBe(plain - 2);
});

it.each<[string, (session: InteractiveSession) => void]>([
  ['ran itself', (on) => hasMoved(on, 'attacker', MovementType.Run, 4)],
  ['kicks a runner', (on) => hasMoved(on, 'target', MovementType.Run, 5)],
  ['kicks a prone target', (on) => hasFallen(on, 'target')],
  ['kicks one that is shut down', (on) => hasShutDown(on, 'target')],
])('shows the number it rolls against when it %s', (_what, change) => {
  const { session } = catalogBattle(ATLAS, 1);
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack) {
    session.advancePhase();
  }
  change(session);
  const battle = session.getSession();
  const { attacker: state, target } = battle.currentState.units;
  const grid = createRecoveredGridFromSession(battle);
  const listed = physicalOptionsByTarget(
    battle,
    new Map(),
    'attacker',
    grid,
  ).target.find(({ attackType }) => attackType === 'kick')!.toHit.finalToHit;
  const forecast = calculatePhysicalToHit(
    buildPhysicalAttackForecastInput({
      selected: {
        id: 'attacker',
        unit: battle.units.find(({ id }) => id === 'attacker')!,
        state,
      } as ISelectedUnitProjection,
      targetState: target,
      session: battle,
      physicalAttackPlan: {
        targetUnitId: 'target',
        attackType: 'kick',
        limb: 'rightLeg',
        twoHandedZweihander: false,
      },
      selectedTargetIsINarcPod: false,
      attackerTonnage: 100,
      targetTonnage: 100,
      physicalGrid: grid,
      emptyDamage: EMPTY_DAMAGE,
    })!,
  ).finalToHit;

  session.completePhysicalAttack('target');
  session.applyPhysicalAttack('attacker', 'target', 'kick', 'rightLeg');
  const declared = session
    .getSession()
    .events.findLast(
      ({ type }) => type === GameEventType.PhysicalAttackDeclared,
    )?.payload as IPhysicalAttackDeclaredPayload | undefined;
  expect(declared).toBeDefined();
  expect([listed, forecast]).toEqual([
    declared!.toHitNumber,
    declared!.toHitNumber,
  ]);
});

it('tells the push preview which hex the target is shoved into', () => {
  const { session } = catalogBattle(ATLAS, 1);
  const battle = session.getSession();
  const { attacker, target } = battle.currentState.units;
  const grid = createRecoveredGridFromSession(battle);
  const push = { attackType: 'push' } as Parameters<
    typeof buildPhysicalAttackIntent
  >[0];
  const intent = (at: typeof target) =>
    buildPhysicalAttackIntent(
      push,
      { state: attacker } as ISelectedUnitProjection,
      at,
      grid,
    );

  expect(intent(target)).toMatchObject({
    pushDestination: computePushDisplacement(target.position, attacker.facing),
    pushDestinationValid: true,
  });
  // A target at the board's edge has nowhere to go.
  const edge = { q: 0, r: -battle.config.mapRadius };
  expect(intent({ ...target, position: edge })).toMatchObject({
    pushDestinationValid: false,
  });
});
