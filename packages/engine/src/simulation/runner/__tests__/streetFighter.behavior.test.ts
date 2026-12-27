import {
  GameEventType,
  type IGameEvent,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { physicalAttacksSpent } from '@/utils/gameplay/physicalAttacks';

import hatchetman from '../../../../../../public/data/units/battlemechs/4-clan-invasion/advanced/Hatchetman HCT-5D.json';
import { duel } from './duel.test-helpers';

const declaredBy = (events: readonly IGameEvent[], attackerId: string) =>
  events.filter(
    (event) =>
      event.type === GameEventType.PhysicalAttackDeclared &&
      (event.payload as IPhysicalAttackDeclaredPayload).attackerId ===
        attackerId,
  );

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

describe('Melee Master in the simulator', () => {
  test('strikes twice in a turn with different limbs, and no other pilot does', () => {
    let twice = 0;
    for (const seed of SEEDS) {
      // No arm guns, so shooting never costs it a punch; the hatchet is in the
      // right arm, which a punch would try first.
      const events = duel(seed, ['melee_master'], hatchetman);
      for (const turn of new Set(events.map((event) => event.turn))) {
        const turnEvents = events.filter((event) => event.turn === turn);
        const blowsOf = (unitId: string) =>
          declaredBy(turnEvents, unitId).map(
            (event) => event.payload as IPhysicalAttackDeclaredPayload,
          );
        const blows = blowsOf('player-1');
        // A third attack, or a second of the other pilot.
        expect(physicalAttacksSpent(blows, 3)).toBe(false);
        expect(physicalAttacksSpent(blowsOf('opponent-1'), 2)).toBe(false);
        if (!physicalAttacksSpent(blows, 2)) continue;
        twice++;
        const types = [...new Set(blows.map(({ attackType }) => attackType))];
        expect(types).toHaveLength(2);
        expect(['kick', 'punch']).toContain(types[1]);
        expect(new Set(blows.map(({ limb }) => limb)).size).toBe(blows.length);
      }
    }
    expect(twice).toBeGreaterThan(0);
  });
});

describe('Street Fighter in the simulator', () => {
  test('fights hand to hand before the weapon phase, once, from the next hex', () => {
    let early = 0;
    for (const seed of SEEDS) {
      const events = duel(seed, ['street_fighter']);
      for (const attack of declaredBy(events, 'player-1')) {
        const turn = events.filter((event) => event.turn === attack.turn);
        const at = turn.indexOf(attack);
        const firstShot = turn.findIndex(
          (event) => event.type === GameEventType.AttackDeclared,
        );
        // A turn without shooting cannot show the order.
        if (firstShot === -1) continue;
        early++;
        expect(at).toBeLessThan(firstShot);
        expect(declaredBy(turn, 'player-1')).toHaveLength(1);

        const before = deriveState(
          attack.gameId,
          events.slice(0, events.indexOf(attack)),
        );
        expect(
          hexDistance(
            before.units['player-1'].position,
            before.units['opponent-1'].position,
          ),
        ).toBe(1);

        // A kick at a standing unit, hit or miss, forces a piloting roll; the
        // window's rolls are made before any shot.
        const { attackType } = attack.payload as IPhysicalAttackDeclaredPayload;
        if (attackType === 'kick' && !before.units['opponent-1'].prone) {
          expect(
            turn
              .slice(at, firstShot)
              .some((event) => event.type === GameEventType.PSRResolved),
          ).toBe(true);
        }

        // The other pilot still punches and kicks after shooting; only a charge
        // or a jump onto a target comes first.
        for (const reply of declaredBy(turn, 'opponent-1')) {
          const { attackType: kind } =
            reply.payload as IPhysicalAttackDeclaredPayload;
          if (kind === 'charge' || kind === 'dfa') continue;
          expect(turn.indexOf(reply)).toBeGreaterThan(firstShot);
        }
      }
    }
    expect(early).toBeGreaterThan(0);
  });
});
