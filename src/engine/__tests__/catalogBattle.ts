/** Battles between units read from the published catalog, set up as a player's
 * battle is: the unit file, the compendium adapter, then `InteractiveSession`. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IGameEvent, IGameUnit } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import { Facing, GamePhase, GameSide, MovementType } from '@/types/gameplay';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';

const UNITS = join(process.cwd(), 'public/data/units');
const TARGET = 'battlemechs/2-star-league/standard/Atlas AS7-D';

export type CatalogUnitFile = IFullUnit & {
  readonly criticalSlots?: Readonly<Record<string, readonly (string | null)[]>>;
};

export function readCatalogUnit(file: string): CatalogUnitFile {
  return JSON.parse(
    readFileSync(join(UNITS, `${file}.json`), 'utf8'),
  ) as CatalogUnitFile;
}

/** Every unit file of a family, without its index files. */
export function catalogUnitFiles(family: string): readonly string[] {
  return readdirSync(join(UNITS, family), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((name) => name.endsWith('.json') && !/index|manifest/i.test(name))
    .map((name) => join(family, name.slice(0, -'.json'.length)))
    .sort();
}

function adapted(
  source: string | CatalogUnitFile,
  side: GameSide,
  id: string,
): IAdaptedUnit {
  const unit = adaptUnitFromData(
    typeof source === 'string' ? readCatalogUnit(source) : source,
    { side },
  );
  if (!unit) throw new Error(`Unit did not load: ${String(source)}`);
  return { ...unit, id };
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

export interface ICatalogBattle {
  readonly session: InteractiveSession;
  readonly attacker: IAdaptedUnit;
  readonly target: IAdaptedUnit;
  /** Fire every named weapon this turn. `dice` start with the attack roll. */
  readonly fire: (
    weaponIds: readonly string[],
    dice: readonly number[],
  ) => { events: readonly IGameEvent[]; diceDrawn: number };
  /** Play on to the next weapon phase with both units standing still. */
  readonly nextWeaponPhase: () => void;
}

/** A battle in its first weapon phase, the target `distance` hexes ahead. */
export function catalogBattle(
  attackerSource: string | CatalogUnitFile,
  distance: number,
  targetSource: string | CatalogUnitFile = TARGET,
): ICatalogBattle {
  const attacker = adapted(attackerSource, GameSide.Player, 'attacker');
  const target = adapted(targetSource, GameSide.Opponent, 'target');
  const queue: number[] = [];
  let drawn = 0;
  const d6 = (): number => {
    drawn += 1;
    return queue.shift() ?? 3;
  };
  const session = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    createMinimalGrid(20),
    [attacker],
    [target],
    [pilot(attacker.id, GameSide.Player), pilot(target.id, GameSide.Opponent)],
    {},
    d6,
    [],
    ['elimination'],
    7,
  );
  const reach = (phase: GamePhase): void => {
    do session.advancePhase();
    while (session.getSession().currentState.phase !== phase);
  };
  const nextWeaponPhase = (): void => reach(GamePhase.WeaponAttack);
  const row = (id: string): number =>
    session.getSession().currentState.units[id].position.r;
  // Both deploy in one column, ten hexes apart and facing each other. They
  // walk forward, or backward, until the gap is `distance`.
  const walk = (unit: IAdaptedUnit, toward: number, facing: Facing): void => {
    const gap = row(attacker.id) - row(target.id) - distance;
    const steps = Math.min(Math.abs(gap), Math.max(1, unit.walkMP));
    const { position } = session.getSession().currentState.units[unit.id];
    session.applyMovement(
      unit.id,
      { q: position.q, r: position.r + toward * Math.sign(gap) * steps },
      facing,
      steps === 0 ? MovementType.Stationary : MovementType.Walk,
    );
  };
  while (row(attacker.id) - row(target.id) !== distance) {
    reach(GamePhase.Movement);
    walk(attacker, -1, Facing.North);
    walk(target, 1, Facing.South);
  }
  nextWeaponPhase();
  return {
    session,
    attacker,
    target,
    nextWeaponPhase,
    fire(weaponIds, dice) {
      const from = session.getSession().events.length;
      session.applyAttack(attacker.id, target.id, [...weaponIds]);
      queue.push(...dice);
      drawn = 0;
      session.advancePhase();
      queue.length = 0;
      return {
        events: session.getSession().events.slice(from),
        diceDrawn: drawn,
      };
    },
  };
}
