/**
 * The Multi-Trac quirk of a catalog unit in a player's battle: no secondary
 * target penalty unless the secondary target is in the rear arc
 * (Compute.java:2648-2658, MegaMek 48fcb2f64).
 */
import type { IAttackDeclaredPayload, IGameUnit } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import {
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

function unit(name: string): CatalogUnitFile {
  const file = catalogUnitFiles('battlemechs').find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return readCatalogUnit(file);
}

function adapted(source: CatalogUnitFile, side: GameSide, id: string) {
  const result = adaptUnitFromData(source, { side });
  if (!result) throw new Error(`Unit did not load: ${id}`);
  return { ...result, id };
}

const pilot = (id: string, side: GameSide): IGameUnit =>
  ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
  }) as IGameUnit;

/**
 * The Secondary Target and Multi-Trac modifiers of a shot at a second Atlas,
 * one hex north-east of the attacker, after shooting the Atlas due north.
 */
function secondShot(
  source: CatalogUnitFile,
  facing: Facing,
  abilities: readonly string[] = [],
) {
  const attacker = adapted(source, GameSide.Player, 'attacker');
  const foes = ['north', 'east'].map((id) =>
    adapted(unit('Atlas AS7-D'), GameSide.Opponent, id),
  );
  const session = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    createMinimalGrid(20),
    [attacker],
    foes,
    [
      { ...pilot('attacker', GameSide.Player), abilities },
      pilot('north', GameSide.Opponent),
      pilot('east', GameSide.Opponent),
    ],
    {},
    () => 3,
    [],
    ['elimination'],
    7,
  );
  const reach = (phase: GamePhase): void => {
    do session.advancePhase();
    while (session.getSession().currentState.phase !== phase);
  };
  // They deploy at (-2,-5) and (-1,-5); the attacker starts ten hexes south.
  reach(GamePhase.Movement);
  session.applyMovement(
    'attacker',
    { q: -2, r: 0 },
    Facing.North,
    MovementType.Walk,
  );
  reach(GamePhase.Movement);
  session.applyMovement(
    'attacker',
    { q: -2, r: -4 },
    facing,
    MovementType.Walk,
  );
  reach(GamePhase.WeaponAttack);

  const lasers = attacker.weapons.filter((w) => w.name === 'Large Laser');
  const arm = lasers.find((w) => /right.?arm/i.test(w.location ?? ''));
  const torso = lasers.find((w) => /torso/i.test(w.location ?? ''));
  if (!arm || !torso) throw new Error('Lynx lasers not found');
  // The right arm reaches the right side arc.
  session.applyVolley('attacker', [
    { targetId: 'north', weaponIds: [torso.id], modesByWeaponId: {} },
    { targetId: 'east', weaponIds: [arm.id], modesByWeaponId: {} },
  ]);
  const declared = session
    .getSession()
    .events.filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload)
    .find((payload) => payload.targetId === 'east');
  if (!declared) throw new Error('No second attack declared');
  const value = (name: string): number =>
    declared.modifiers?.find((m) => m.name === name)?.value ?? 0;
  return {
    penalty: value('Secondary Target'),
    multiTrac: value('Multi-Trac'),
    multiTasker: value('Multi-Tasker'),
  };
}

describe('Multi-Trac on a catalog unit in battle', () => {
  const lynx = unit('Lynx LNX-8Q');

  it.each([
    ['front', Facing.North, 1],
    ['side', Facing.Northwest, 2],
  ])(
    'cancels the penalty for a second target in the %s arc',
    (_arc, facing, penalty) => {
      expect(secondShot({ ...lynx, quirks: [] }, facing)).toEqual({
        penalty,
        multiTrac: 0,
        multiTasker: 0,
      });
      expect(secondShot(lynx, facing)).toEqual({
        penalty,
        multiTrac: -penalty,
        multiTasker: 0,
      });
    },
  );

  // No penalty is left for the ability to lower (Compute.java:2656, 2750).
  it('leaves nothing for a Multi-Tasker pilot to lower', () => {
    const shot = (source: CatalogUnitFile) =>
      secondShot(source, Facing.North, ['multi_tasker']);
    expect(shot({ ...lynx, quirks: [] })).toEqual({
      penalty: 1,
      multiTrac: 0,
      multiTasker: -1,
    });
    expect(shot(lynx)).toEqual({ penalty: 1, multiTrac: -1, multiTasker: 0 });
  });
});
