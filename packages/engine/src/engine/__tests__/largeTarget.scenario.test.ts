/**
 * Units that are large targets are 1 easier to shoot
 * (MegaMek 48fcb2f64 ComputeTargetToHitMods.java:303-311).
 */
import { GameEventType } from '@/types/gameplay';
import { isLargeTarget } from '@/utils/gameplay/toHit/largeTarget';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

it.each([
  ['battlemechs/5-civil-war/standard/Omega SHP-4X', -1],
  ['battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus', -1],
  ['vehicles/Devastator II Superheavy Tank', -1],
  ['vehicles/Moray Heavy Attack Submarine', -1],
  ['vehicles/Trireme Infantry Transport', -1],
  ["vehicles/HMRV (Hazardous Materials Recovery Vehicle) 'Oppie' O-65", -1],
  // Six armor sides, but 90 tons is no superheavy by weight class.
  ['vehicles/Hexareme HQ Hovercraft', undefined],
  [ATLAS, undefined],
])('shooting at %s', (file, value) => {
  const { attacker, fire } = catalogBattle(ATLAS, 1, file);
  const { events } = fire([attacker.weapons[0].id], [3, 3]);
  const declared = events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  )?.payload as { modifiers: { name: string; value: number }[] };
  expect(
    declared.modifiers.find(({ name }) => name === 'Large Target')?.value,
  ).toBe(value);
});

// ProtoMechs cannot be adapted into a catalog battle, so the rule is asked
// directly.
it.each([
  [9, false],
  [13, true],
])('a %s ton ProtoMech is a large target: %s', (tonnage, large) => {
  const { attacker, session } = catalogBattle(ATLAS, 1);
  const unit = session.getSession().currentState.units[attacker.id];
  expect(
    isLargeTarget({
      ...unit,
      tonnage,
      unitType: 'ProtoMech',
      combatState: { kind: 'proto', state: {} as never },
    }),
  ).toBe(large);
});
