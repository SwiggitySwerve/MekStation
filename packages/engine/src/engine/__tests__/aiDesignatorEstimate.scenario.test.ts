/**
 * What the computer player's estimate counts of TAG and iNarc pods, through the
 * functions the shot itself reads (MegaMek 48fcb2f64a1b).
 */
import type { IUnitGameState } from '@/types/gameplay';

import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { MovementType } from '@/types/gameplay';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, readCatalogUnit } from './catalogBattle';

const SLING = 'battlemechs/2-star-league/advanced/Sling SL-1G';
const KINTARO = 'battlemechs/6-dark-age/advanced/Kintaro KTO-22';

const units = (battle: ReturnType<typeof catalogBattle>) => {
  const state = battle.session.getSession().currentState.units;
  return [state[battle.attacker.id], state[battle.target.id]] as const;
};

/** The estimate of the attacker's `name` with these unit states. */
function estimate(
  battle: ReturnType<typeof catalogBattle>,
  name: RegExp,
  attacker: IUnitGameState,
  target: IUnitGameState,
) {
  const weapon = battle.attacker.weapons.find((w) => name.test(w.name))!;
  const shooter = toAIUnitState(attacker, battle.attacker.weapons, 4);
  return estimateAIAttackToHit(shooter, toAIUnitState(target, [], 4), {
    weapon: shooter.weapons.find((w) => w.id === weapon.id),
  }).finalToHit;
}

describe("the computer player's estimate", () => {
  it('counts a haywire pod on the shooter', () => {
    const battle = catalogBattle(SLING, 3);
    const [attacker, target] = units(battle);
    const haywired: IUnitGameState = {
      ...attacker,
      iNarcPods: [{ teamId: target.side, podType: 'haywire' }],
    };

    expect(estimate(battle, /LRM 5/, haywired, target)).toBe(
      estimate(battle, /LRM 5/, attacker, target) + 1,
    );
  });

  it('gives semi-guided missiles their relief against a tagged target', () => {
    const unit = readCatalogUnit(SLING);
    const battle = catalogBattle(
      {
        ...unit,
        criticalSlots: Object.fromEntries(
          Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
            location,
            slots.map((slot) =>
              slot?.startsWith('IS Ammo LRM') ? `${slot} Semi-guided` : slot,
            ),
          ]),
        ),
      } as typeof unit,
      3,
    );
    const [attacker, target] = units(battle);
    const moved: IUnitGameState = {
      ...target,
      movementThisTurn: MovementType.Run,
      hexesMovedThisTurn: 5,
    };
    const tagged = { ...moved, tagDesignated: true };

    expect(estimate(battle, /LRM 5/, attacker, tagged)).toBeLessThan(
      estimate(battle, /LRM 5/, attacker, moved),
    );
  });

  it('counts the damage of explosive pods once the homing ones are gone', () => {
    const battle = catalogBattle(KINTARO, 3);
    const [attacker] = units(battle);
    const damage = (state: IUnitGameState) =>
      toAIUnitState(state, battle.attacker.weapons, 4).weapons.find((w) =>
        /narc/i.test(w.name),
      )?.damage;
    const spent = Object.fromEntries(
      Object.entries(attacker.ammoState ?? {}).map(([id, bin]) => [
        id,
        bin.weaponType === 'inarc' ? { ...bin, remainingRounds: 0 } : bin,
      ]),
    );

    expect(damage(attacker)).toBe(0);
    expect(damage({ ...attacker, ammoState: spent })).toBe(6);
  });
});
