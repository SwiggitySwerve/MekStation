/** Where a catalog 'Mech's ammunition can explode without spreading. */
import { catalogBattle } from './catalogBattle';

const protection = (unit: string) => {
  const { session, attacker } = catalogBattle(unit, 10);
  return session.getSession().currentState.units[attacker.id].caseProtection;
};

describe('CASE of a catalog BattleMech in battle', () => {
  it('comes with a Clan chassis wherever something can explode', () => {
    // Mek.addClanCase, Mek.java:3391-3422 (48fcb2f64).
    expect(
      protection('battlemechs/3-succession-wars/advanced/Atlas C 2'),
    ).toMatchObject({ left_torso: 'case', right_torso: 'case' });
  });

  it('covers an Inner Sphere chassis only where it is mounted', () => {
    expect(
      protection('battlemechs/2-star-league/standard/Atlas AS7-D'),
    ).toBeUndefined();
  });
});
