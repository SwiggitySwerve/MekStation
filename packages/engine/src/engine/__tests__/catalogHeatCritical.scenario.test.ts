import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runHeatPhase } from '@/simulation/runner/phases/postCombat';
/**
 * The advanced heat scale's critical hit is an ordinary one on the unit's own
 * slots, so ammunition it finds explodes (MegaMek 48fcb2f64
 * HeatResolver.java:960 `oneCriticalEntity`, TWGameManager.java:20947-20955).
 */
import {
  type CombatLocation,
  GameEventType,
  GamePhase,
  type IAmmoExplosionPayload,
  type ICriticalHitResolvedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameState,
} from '@/types/gameplay';
import { resolveHeatPhase } from '@/utils/gameplay/gameSessionHeat';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Where the location roll points (MegaMek's Mek.LOC_RT and LOC_LT). */
const LOCATION_ROLL = { right_torso: 2, left_torso: 3 } as const;

type Where = 'battle' | 'simulator';

/** The heat phase of an Atlas so hot that its heat hits the slot given. */
function overheat(
  where: Where,
  location: keyof typeof LOCATION_ROLL,
  name: RegExp,
) {
  const session = catalogBattle(ATLAS, 4).session.getSession();
  const hot = session.currentState.units.attacker;
  const slot = hot.criticalSlotManifest![location as CombatLocation].find(
    ({ componentName }) => name.test(componentName),
  )!;
  const currentState: IGameState = {
    ...session.currentState,
    phase: GamePhase.Heat,
    units: { ...session.currentState.units, attacker: { ...hot, heat: 62 } },
  };
  stampFoldRevision(currentState, session.events);
  // Neither the ammunition nor the pilot minds; the critical is not avoided,
  // and the last two dice pick the slot.
  const { slotIndex } = slot;
  const dice = [
    6,
    6,
    6,
    6,
    1,
    1,
    Math.floor(slotIndex / 6) + 1,
    (slotIndex % 6) + 1,
  ];
  const die = () => dice.shift() ?? 3;
  const optionalRules = ['maxtech-heat-scale'];

  let events: readonly IGameEvent[];
  let after: IGameState;
  if (where === 'battle') {
    const next: IGameSession = resolveHeatPhase(
      {
        ...session,
        config: { ...session.config, optionalRules },
        currentState,
      },
      () => {
        const [a, b] = [die(), die()];
        return {
          dice: [a, b],
          total: a + b,
          isSnakeEyes: a + b === 2,
          isBoxcars: a + b === 12,
        };
      },
      { maxTechCriticalLocationRoller: () => LOCATION_ROLL[location] },
    );
    events = next.events.slice(session.events.length);
    after = next.currentState;
  } else {
    const random = new SeededRandom(1);
    random.next = () => (die() - 0.5) / 6;
    random.nextInt = () => LOCATION_ROLL[location];
    const log: IGameEvent[] = [];
    after = runHeatPhase({
      state: currentState,
      events: log,
      gameId: session.id,
      random,
      maxTechHeatScale: true,
      optionalRules,
      manifestsByUnit: new Map<string, CriticalSlotManifest>([
        ['attacker', hot.criticalSlotManifest!],
      ]),
    });
    events = log;
  }
  const of = <T>(type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map(({ payload }) => payload as T);
  return {
    slot,
    unit: after.units.attacker,
    criticals: of<ICriticalHitResolvedPayload>(
      GameEventType.CriticalHitResolved,
    ),
    explosions: of<IAmmoExplosionPayload>(GameEventType.AmmoExplosion),
  };
}

describe.each(['battle', 'simulator'] as const)(
  "a critical hit from heat in the %s's heat phase",
  (where) => {
    it("lands on the unit's own slot and names the gun it wrecks", () => {
      const { criticals, slot, unit } = overheat(
        where,
        'right_torso',
        /^Autocannon/,
      );
      expect(slot.weaponId).toBeDefined();
      expect(criticals).toMatchObject([
        { location: 'right_torso', weaponId: slot.weaponId, destroyed: true },
      ]);
      expect(unit.componentDamage?.weaponsDestroyed).toContain(slot.weaponId);
    });

    it('explodes the ammunition it finds', () => {
      const { criticals, explosions, slot, unit } = overheat(
        where,
        'left_torso',
        /ammo/i,
      );
      expect(slot.ammoBinId).toBeDefined();
      expect(criticals[0]).toMatchObject({ ammoBinId: slot.ammoBinId });
      expect(explosions).toMatchObject([
        { unitId: 'attacker', binId: slot.ammoBinId, source: 'CritInduced' },
      ]);
      expect(unit.ammoState?.[slot.ammoBinId!].remainingRounds).toBe(0);
      expect(unit.destroyedLocations).toContain('left_torso');
    });
  },
);
