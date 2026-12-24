/** A conventional infantry platoon swarms a 'Mech in its own hex. */
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { acceptAttributedReplayEvent } from '@/lib/events/replay/ReplayEventAcceptance';
import { bindLegacyJsonImage } from '@/lib/events/replay/ReplayLegacySourceAdapters';
import { Facing, GameEventType, MovementType } from '@/types/gameplay';
import { dislodgeByFall } from '@/utils/gameplay/battlearmor/swarmDislodge';
import { resolveJumpShakeOff } from '@/utils/gameplay/battlearmor/swarmSession';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { calculatePhysicalToHit } from '@/utils/gameplay/physicalAttacks';
import { type ISwarmFacts } from '@/utils/gameplay/physicalAttacks/swarmAttack';
import { isAdjacentEnemy } from '@/utils/gameplay/physicalTiming';

import { rankAntiMekAttacks } from '../aiLegAttack';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';

const units = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units;
const men = (log: IGameSession): number =>
  log.currentState.units.attacker.structure.platoon ?? 0;

/** A battle in which the platoon has just attached to the Atlas. */
function attached(): ICatalogBattle {
  const battle = catalogBattle(PLATOON, 0);
  battle.session.advancePhase();
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  // An attack roll of 12; each die is the first of a pair.
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  return battle;
}

const facts: ISwarmFacts = {
  platoon: true,
  activeTroopers: 22,
  magneticClaws: false,
  cannotClimb: false,
  swims: false,
  targetSwarmed: false,
  attachedToTarget: false,
  burdened: false,
  jumpedOnBooster: false,
  swarming: false,
  targetQuirks: [],
};
const toHit = (platoon: Partial<ISwarmFacts>) =>
  calculatePhysicalToHit({
    attackType: 'swarm',
    attackerTonnage: 5,
    pilotingSkill: 5,
    componentDamage: DEFAULT_COMPONENT_DAMAGE,
    targetUnitType: 'BattleMech',
    targetDistance: 0,
    swarm: { ...facts, ...platoon },
  });

// Compute.java:6188-6197: 22 or more take +2, 16 or more +5, fewer may not.
it('needs more the fewer troopers are left, and 16 at least', () => {
  expect(toHit({}).finalToHit).toBe(7);
  expect(toHit({ activeTroopers: 21 }).finalToHit).toBe(10);
  expect(toHit({ activeTroopers: 16 }).finalToHit).toBe(10);
  expect(toHit({ activeTroopers: 15 }).allowed).toBe(false);
  // ConvInfantry.java:279-285: without the gear the skill is 8 at best.
  expect(toHit({ noAntiMekGear: true }).finalToHit).toBe(10);
});

// InfantryWeaponHandler.java:100-119: every trooper hits, in groups of two.
it('attaches and hits its host with every trooper each turn', () => {
  const battle = attached();
  expect(units(battle).attacker.combatState).toMatchObject({
    state: { swarmingUnitId: 'target' },
  });
  expect(units(battle).target.swarmedByUnitId).toBe('attacker');
  battle.nextWeaponPhase();
  const from = battle.session.getSession().events.length;
  battle.session.advancePhase();
  const hits = battle.session
    .getSession()
    .events.slice(from)
    .flatMap((event) =>
      event.type === GameEventType.SwarmDamage
        ? [(event.payload as { damage: number }).damage]
        : [],
    );
  expect(hits.length).toBeGreaterThan(1);
  expect(Math.max(...hits)).toBe(2);
});

// TWGameManager.java:25110-25160, SwarmShakeOffHandler.java: a fall is 2D6.
it('loses troopers when its host falls, and drowns in water', () => {
  const log = attached().session.getSession();
  const fell = dislodgeByFall(log, 'target', {
    d6Roller: () => 3,
    waterDepth: 0,
  });
  expect(fell.currentState.units.target.swarmedByUnitId).toBeUndefined();
  expect(men(log) - men(fell)).toBeGreaterThan(0);
  const drowned = dislodgeByFall(log, 'target', {
    d6Roller: () => 3,
    waterDepth: 1,
  });
  expect(drowned.currentState.units.attacker.destroyed).toBe(true);
});

// MovePathHandler.java:1704-1770, SwarmShakeOffHandler.java: 3D6.
it('takes 3D6 when a jump shakes it off', () => {
  const now = attached().session.getSession();
  const at = now.currentState.units.target.position;
  const jumped = appendEvent(
    now,
    createMovementDeclaredEvent(
      now.id,
      now.events.length,
      now.currentState.turn,
      'target',
      at,
      at,
      Facing.South,
      MovementType.Jump,
      3,
      3,
    ),
  );
  const thrown = resolveJumpShakeOff(jumped, { d6Roller: () => 6 });
  expect(thrown.currentState.units.target.swarmedByUnitId).toBeUndefined();
  expect(
    thrown.events.find(({ type }) => type === GameEventType.SwarmDismounted)
      ?.payload,
  ).toMatchObject({ cause: 'host_jumped', dismountDamage: 18 });
  expect(men(now) - men(thrown)).toBeGreaterThan(0);
});

it('lets go when ordered, and its battle reads back from a saved log', () => {
  const battle = attached();
  battle.nextWeaponPhase();
  battle.session.advancePhase();
  battle.session.applyPhysicalAttack('attacker', 'target', 'stop-swarm');
  battle.session.advancePhase();
  expect(units(battle).target.swarmedByUnitId).toBeUndefined();
  expect(units(battle).attacker.combatState).not.toHaveProperty(
    'state.swarmingUnitId',
  );
  const { id, events, currentState } = battle.session.getSession();
  const stored = events.map(
    (event) =>
      JSON.parse(
        JSON.stringify(prepareEventForSerialization(event)),
      ) as IGameEvent,
  );
  expect(deriveState(id, stored)).toEqual(currentState);
  for (const event of stored) {
    expect(() =>
      acceptAttributedReplayEvent(
        bindLegacyJsonImage('match-log-idb', 2, event),
        'match-log-idb',
      ),
    ).not.toThrow();
  }
});

// Matches take turns in order, which asks what the platoon can reach.
it('can reach the Mech in its own hex when turns are sequenced', () => {
  const { attacker, target } = units(catalogBattle(PLATOON, 0));
  expect(isAdjacentEnemy(attacker, target)).toBe(true);
});

it('is what the computer picks over 4 points on a leg', () => {
  const battle = catalogBattle(PLATOON, 0);
  battle.session.advancePhase();
  const { attacker, target } = units(battle);
  expect(
    rankAntiMekAttacks({
      unit: attacker,
      enemies: [target],
      piloting: 5,
    })[0],
  ).toBe('swarm');
});

it('is brushed off by an arm', () => {
  const battle = attached();
  battle.nextWeaponPhase();
  battle.session.advancePhase();
  // The platoon, first to act, gives no order.
  battle.session.completePhysicalAttack('attacker');
  battle.session.applyPhysicalAttack(
    'target',
    'attacker',
    'brush-off',
    'rightArm',
  );
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  expect(units(battle).target.swarmedByUnitId).toBeUndefined();
  expect(units(battle).attacker.isSwarming).toBe(false);
});
