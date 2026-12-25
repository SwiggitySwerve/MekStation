/**
 * Precision autocannon rounds take up to 2 off what the target's movement adds
 * (MegaMek 48fcb2f64a1b ComputeTargetToHitMods.java:266-273).
 */
import {
  GameEventType,
  GameSide,
  type IAttackDeclaredPayload,
  type IDamageAppliedPayload,
  type IGameSession,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import {
  adapted,
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const BLACKJACK = 'battlemechs/2-star-league/standard/Blackjack BJ-1';

function withPrecision(): CatalogUnitFile {
  const unit = readCatalogUnit(BLACKJACK);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots!).map(([location, slots]) => [
        location,
        slots.map((slot) =>
          slot === 'IS Ammo AC/2' ? 'AC/2 Precision Ammo' : slot,
        ),
      ]),
    ),
  };
}

/** Fire one AC/2 at an Atlas that has moved like this. */
function fire(unit: CatalogUnitFile, moved: Partial<IUnitGameState> = {}) {
  const battle = catalogBattle(unit, 6);
  const held = battle.session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const posed = {
    ...currentState,
    units: {
      ...currentState.units,
      target: { ...currentState.units.target, ...moved },
    },
  };
  stampFoldRevision(posed, events);
  held.session = { ...held.session, currentState: posed };
  const gun = battle.attacker.weapons.find(({ name }) => name === 'AC/2')!;
  const { events: fired } = battle.fire([gun.id], [6, 6, 3, 4]);
  const declared = fired.find(
    ({ type }) => type === GameEventType.AttackDeclared,
  )!.payload as IAttackDeclaredPayload;
  const damage = fired
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => (payload as IDamageAppliedPayload).damage);
  return { toHit: declared.weaponAttacks![0].toHitNumber!, damage };
}

const relief = (moved?: Partial<IUnitGameState>) =>
  fire(readCatalogUnit(BLACKJACK), moved).toHit -
  fire(withPrecision(), moved).toHit;

const walked = (hexesMovedThisTurn: number): Partial<IUnitGameState> => ({
  hexesMovedThisTurn,
  movementThisTurn: MovementType.Walk,
});

describe('precision AC/2 rounds', () => {
  it('load as their own bins', () => {
    const { ammoState } = adapted(withPrecision(), GameSide.Player, 'a');
    const bins = Object.values(ammoState ?? {});
    expect(bins.length).toBeGreaterThan(0);
    for (const bin of bins) expect(bin.munition).toBe('precision');
  });

  it.each([
    ['stands still', {}, 0],
    ['walked 3 hexes, 1 harder', walked(3), 1],
    ['walked 5 hexes, 2 harder', walked(5), 2],
    ['walked 7 hexes, 3 harder', walked(7), 2],
    [
      'jumped 3 hexes, 2 harder',
      { ...walked(3), movementThisTurn: MovementType.Jump },
      2,
    ],
  ])('at a target that %s', (_, moved, expected) => {
    expect(relief(moved)).toBe(expected);
  });

  it('do the damage of a standard round', () => {
    expect(fire(withPrecision()).damage).toEqual([2]);
  });
});
