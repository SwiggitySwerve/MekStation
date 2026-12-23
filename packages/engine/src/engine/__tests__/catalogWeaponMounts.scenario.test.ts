/** Which way a catalog 'Mech's weapons point in battle. */
import { GameEventType, type IGameEvent } from '@/types/gameplay';
import { FiringArc } from '@/types/gameplay/HexGridInterfaces';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const fired = (events: readonly IGameEvent[]): readonly string[] =>
  events
    .filter(({ type }) => type === GameEventType.AttackResolved)
    .map(({ payload }) => (payload as { weaponId: string }).weaponId);

describe('Weapon mounts of a catalog BattleMech in battle', () => {
  it('cannot fire a rear weapon at a target in front', () => {
    // Center torso "Medium Laser (R)": Mek.java:2639-2642 (48fcb2f64).
    const battle = catalogBattle(ATLAS, 2);
    const { events } = battle.fire(
      ['atlas-as7-d-medium-laser-1', 'atlas-as7-d-medium-laser-3'],
      [],
    );
    expect(fired(events)).toEqual(['atlas-as7-d-medium-laser-1']);
  });

  it('fires arm weapons to the front and their own side', () => {
    // Mek.java:2654-2663 (48fcb2f64).
    const arcs = new Map(
      catalogBattle(ATLAS, 2).attacker.weapons.map(
        ({ id, mountingArcs }) => [id, mountingArcs] as const,
      ),
    );
    expect(arcs.get('atlas-as7-d-medium-laser-1')).toEqual([
      FiringArc.Front,
      FiringArc.Left,
    ]);
    expect(arcs.get('atlas-as7-d-medium-laser-2')).toEqual([
      FiringArc.Front,
      FiringArc.Right,
    ]);
    expect(arcs.get('atlas-as7-d-ac-20-1')).toEqual([FiringArc.Front]);
    expect(arcs.get('atlas-as7-d-medium-laser-4')).toEqual([FiringArc.Rear]);
  });
});
