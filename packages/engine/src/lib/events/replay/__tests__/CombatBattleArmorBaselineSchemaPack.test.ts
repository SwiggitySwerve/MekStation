/**
 * Combat battle-armor baseline schema pack contract (replay-safety
 * PR 10).
 *
 * Pins: the pack is frozen and every variant refuses a
 * missing/extra/ill-typed mutation matrix.
 *
 * Valid fixtures are checked for every pack in
 * ReplayBaselineDomainRegistry.test.ts, unknown types and versions in
 * ReplaySchemaRegistry.test.ts; the runtime import boundary in
 * ReplayDependencyBoundary.test.ts.
 */

import { VALID_COMBAT_BATTLE_ARMOR_EVENT_PAYLOADS } from '../__fixtures__/CombatBattleArmorBaselineSchemaPack.fixture';
import {
  COMBAT_BATTLE_ARMOR_BASELINE_SCHEMA_PACK,
  COMBAT_BATTLE_ARMOR_EVENT_TYPES,
} from '../CombatBattleArmorBaselineSchemaPack';
import {
  ReplaySchemaRegistry,
  UnsupportedReplayHistoryError,
} from '../ReplaySchemaRegistry';

type MutablePayload = Record<string, unknown>;

const clone = (value: unknown): MutablePayload =>
  JSON.parse(JSON.stringify(value)) as MutablePayload;

/**
 * Per-variant mutation matrix: one missing required field, one extra
 * field, one ill-typed field.
 */
const MUTATIONS: Readonly<
  Record<string, readonly ((payload: MutablePayload) => void)[]>
> = {
  trooper_killed: [
    (p) => delete p['trooperIndex'],
    (p) => (p['killedBy'] = 'weapon-mlas-2'),
    (p) => (p['survivingTroopers'] = 'four'),
  ],
  squad_eliminated: [
    (p) => delete p['unitId'],
    (p) => (p['lastStand'] = true),
    (p) => (p['unitId'] = 11),
  ],
  swarm_attached: [
    (p) => delete p['targetNumber'],
    (p) => (p['attachLocation'] = 'rear'),
    (p) => (p['rollTotal'] = 'nine'),
  ],
  swarm_damage: [
    (p) => delete p['locationLabel'],
    (p) => (p['critical'] = true),
    (p) => (p['damage'] = 'twenty'),
  ],
  swarm_dismounted: [
    (p) => delete p['cause'],
    (p) => (p['unexpected'] = true),
    (p) => (p['cause'] = 'shaken_off'),
  ],
  leg_attack: [
    (p) => delete p['success'],
    (p) => (p['legTargeted'] = 'left'),
    (p) => (p['damageToLeg'] = 'four'),
  ],
  leg_attack_resolved: [
    (p) => delete p['hitLocation'],
    (p) => (p['psrTriggered'] = true),
    (p) => (p['critModifier'] = 'minus-two'),
  ],
  vibro_claw_attack_resolved: [
    (p) => delete p['missileHits'],
    (p) => (p['unexpected'] = true),
    (p) => (p['vibroClawCount'] = 'two'),
  ],
  mimetic_bonus: [
    (p) => delete p['toHitBonus'],
    (p) => (p['hexesMoved'] = 0),
    (p) => (p['toHitBonus'] = 'three'),
  ],
  stealth_bonus: [
    (p) => delete p['source'],
    (p) => (p['ecmActive'] = true),
    (p) => (p['source'] = 'mimetic'),
  ],
};

describe('combat battle-armor baseline schema pack', () => {
  const registry = new ReplaySchemaRegistry({
    events: COMBAT_BATTLE_ARMOR_BASELINE_SCHEMA_PACK,
  });

  it('registers a frozen pack', () => {
    expect(Object.isFrozen(COMBAT_BATTLE_ARMOR_BASELINE_SCHEMA_PACK)).toBe(
      true,
    );
  });

  it.each(COMBAT_BATTLE_ARMOR_EVENT_TYPES)(
    '%s rejects its missing/extra/ill-typed mutation matrix',
    (eventType) => {
      const mutations = MUTATIONS[eventType];
      expect(mutations).toHaveLength(3);
      for (const mutate of mutations) {
        const payload = clone(
          VALID_COMBAT_BATTLE_ARMOR_EVENT_PAYLOADS[eventType],
        );
        mutate(payload);
        let code: string | null = null;
        try {
          registry.upcast(eventType, 1, payload);
        } catch (error) {
          if (error instanceof UnsupportedReplayHistoryError) code = error.code;
          else throw error;
        }
        expect(code).toBe('invalid-payload');
      }
    },
  );
});
