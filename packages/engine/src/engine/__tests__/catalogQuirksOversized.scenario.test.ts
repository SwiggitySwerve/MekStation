/**
 * An oversized catalog unit behind cover, against the same unit read without
 * the quirk. MegaMek 48fcb2f64 LosEffects.java:1143.
 */
import type { IAttackDeclaredPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle, type CatalogUnitFile } from './catalogBattle';
import { ATLAS, payloads, plain, unit } from './catalogQuirks.test-helpers';

const NAME = 'Mackie MSK-5S';

/** The to-hit of a shot at the unit standing in water of depth 1. */
function shotAt(file: CatalogUnitFile) {
  const battle = catalogBattle(ATLAS, 10, file, [], {
    water: [{ q: -2, r: -5 }],
  });
  const { id } = battle.attacker.weapons.find(({ name }) => /LRM/.test(name))!;
  battle.fire([id], [4, 4]);
  const declared = payloads<IAttackDeclaredPayload>(
    battle,
    GameEventType.AttackDeclared,
  ).at(-1);
  return declared?.modifiers.map(({ name }) => name) ?? [];
}

it('gives no partial cover to an oversized unit', () => {
  expect(shotAt(plain(NAME))).toContain('Partial Cover');
  expect(shotAt(unit(NAME))).not.toContain('Partial Cover');
});
