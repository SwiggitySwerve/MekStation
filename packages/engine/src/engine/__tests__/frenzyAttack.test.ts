/** A ProtoMech goes into a frenzy at a unit in its own hex. */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  calculatePhysicalDamage,
  calculatePhysicalToHit,
  type IPhysicalAttackInput,
} from '@/utils/gameplay/physicalAttacks';

import { catalogBattle } from './catalogBattle';

const MINOTAUR = 'protomechs/Minotaur';
const BASILISK = 'protomechs/Basilisk ProtoMech (Quad) B';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const attack = (
  rest: Partial<IPhysicalAttackInput> = {},
): IPhysicalAttackInput => ({
  attackType: 'frenzy',
  attackerTonnage: 9,
  pilotingSkill: 5,
  componentDamage: DEFAULT_COMPONENT_DAMAGE,
  targetUnitType: 'BattleMech',
  targetDistance: 0,
  frenzy: {},
  ...rest,
});

it.each<[number, Partial<IPhysicalAttackInput>]>([
  [4, {}],
  [4, { pilotingSkill: 8 }],
  [7, { attackerMovementModifier: 1, targetMovementModifier: 2 }],
  [2, { targetProne: true }],
  [0, { targetImmobile: true }],
  // A kick or a punch at battle armor needs 1 more, a frenzy does not.
  [4, { targetUnitType: 'BattleArmor' }],
])('needs %i with %j', (needed, rest) => {
  expect(calculatePhysicalToHit(attack(rest)).finalToHit).toBe(needed);
});

it.each<[string, Partial<IPhysicalAttackInput>]>([
  ['TargetNotSameHex', { targetDistance: 1 }],
  ['AttackerNotProto', { frenzy: undefined }],
])('is refused as %s', (reason, rest) => {
  expect(calculatePhysicalToHit(attack(rest)).restrictionReasonCode).toBe(
    reason,
  );
});

it.each<[number, Partial<IPhysicalAttackInput>]>([
  [1, { attackerTonnage: 5 }],
  [2, { attackerTonnage: 6 }],
  [3, { attackerTonnage: 10 }],
  [4, { frenzy: { meleeSystem: 'standard' } }],
  [6, { frenzy: { meleeSystem: 'quad' } }],
  [3, { frenzy: { meleeSystem: 'quad' }, attackerWaterDepth: 1 }],
  [4, { pilotAbilities: ['melee_master'] }],
])('does %i with %j', (points, rest) => {
  expect(calculatePhysicalDamage(attack(rest)).targetDamage).toBe(points);
});

it("strikes a standing 'Mech's legs and anything else anywhere", () => {
  const table = (rest: Partial<IPhysicalAttackInput>) =>
    calculatePhysicalDamage(attack(rest)).hitTable;
  expect(table({})).toBe('kick');
  expect(table({ targetProne: true })).toBe('normal');
  expect(table({ targetUnitType: 'Vehicle' })).toBe('normal');
});

it.each([
  [MINOTAUR, ATLAS, 2],
  [BASILISK, ATLAS, 6],
  [MINOTAUR, 'protomechs/Siren 2', 2],
  [MINOTAUR, 'infantry/foot-platoon-rifle', 2],
  [MINOTAUR, 'battlearmor/Elemental Battle Armor [Laser](Sqd5)', 2],
])('%s orders one at %s for %i', (attacker, target, damage) => {
  const battle = catalogBattle(attacker, 0, target);
  const { session } = battle;
  session.advancePhase();
  expect(session.getState().phase).toBe(GamePhase.PhysicalAttack);
  if (session.getActiveUnitId() === 'target') session.passActivation('target');
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', 'frenzy');
  battle.load([6, 3, 6, 3]);
  session.advancePhase();
  const { id, events, currentState } = session.getSession();
  const since = events.slice(from);
  expect(
    since.find(({ type }) => type === GameEventType.PhysicalAttackResolved)
      ?.payload,
  ).toMatchObject({ attackType: 'frenzy', hit: true, damage });
  // Nobody falls or rolls for it.
  expect(
    since.filter(({ type }) => type === GameEventType.PSRTriggered),
  ).toEqual([]);
  expect(currentState.units.target).not.toEqual(
    deriveState(id, events.slice(0, from)).units.target,
  );
  expect(
    deriveState(id, JSON.parse(JSON.stringify(events)) as IGameEvent[]),
  ).toEqual(currentState);
});

it("the computer's ProtoMech goes into a frenzy", () => {
  const { session } = catalogBattle(MINOTAUR, 0, ATLAS);
  session.runAITurn(GameSide.Player);
  session.advancePhase();
  session.runAITurn(GameSide.Player);
  const orders = session
    .getSession()
    .events.filter(({ actorId }) => actorId === 'attacker')
    .map(({ type }) => type);
  expect(orders).toContain(GameEventType.PhysicalAttackDeclared);
});
