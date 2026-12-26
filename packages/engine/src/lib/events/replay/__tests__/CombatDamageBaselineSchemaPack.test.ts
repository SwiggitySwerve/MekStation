/**
 * Combat damage/heat/critical baseline schema pack contract
 * (replay-safety PR 7).
 *
 * Pins: the pack is frozen and every variant refuses a
 * missing/extra/ill-typed mutation matrix; `unit_destroyed` accepts BOTH
 * its public and fog-of-war REDACTED stored forms with dedicated redacted
 * mutation coverage, and only the wire taxonomy of causes.
 *
 * Valid fixtures are checked for every pack in
 * ReplayBaselineDomainRegistry.test.ts, unknown types and versions in
 * ReplaySchemaRegistry.test.ts; the runtime import boundary in
 * ReplayDependencyBoundary.test.ts.
 */

import { UNIT_DESTROYED_CAUSES } from '@/types/gameplay/UnitDestroyedCause';

import {
  REDACTED_UNIT_DESTROYED_PAYLOAD,
  VALID_COMBAT_DAMAGE_EVENT_PAYLOADS,
} from '../__fixtures__/CombatDamageBaselineSchemaPack.fixture';
import {
  COMBAT_DAMAGE_BASELINE_SCHEMA_PACK,
  COMBAT_DAMAGE_EVENT_TYPES,
} from '../CombatDamageBaselineSchemaPack';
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
  damage_applied: [
    (p) => delete p['armorRemaining'],
    (p) => (p['penetrated'] = true),
    (p) => (p['damage'] = 'twenty'),
  ],
  heat_generated: [
    (p) => delete p['newTotal'],
    (p) => (p['coolantFlush'] = true),
    (p) => (p['source'] = 'friction'),
  ],
  heat_dissipated: [
    (p) => delete (p['breakdown'] as MutablePayload)['baseDissipation'],
    (p) => ((p['breakdown'] as MutablePayload)['radiatorBonus'] = 2),
    (p) => (p['amount'] = 'minus-fourteen'),
  ],
  heat_effect_applied: [
    (p) => delete p['effect'],
    (p) => (p['durationTurns'] = 1),
    (p) => (p['effect'] = 'meltdown'),
  ],
  pilot_hit: [
    (p) => delete p['consciousnessCheckRequired'],
    (p) => (p['unexpected'] = true),
    (p) => (p['source'] = 'psychic_shock'),
  ],
  pilot_wake_up_rolled: [
    (p) => delete p['roll'],
    (p) => (p['pilot'] = 'gunner'),
    (p) => (p['awake'] = 'yes'),
  ],
  consciousness_rolled: [
    (p) => delete p['roll'],
    (p) => (p['pilot'] = 'gunner'),
    (p) => (p['awake'] = 'yes'),
  ],
  unit_destroyed: [
    (p) => delete p['unitId'],
    (p) => (p['salvageable'] = true),
    (p) => (p['cause'] = 'gm_fiat'),
  ],
  ammo_explosion: [
    (p) => delete p['source'],
    (p) => (p['containment'] = 'full'),
    (p) => (p['caseProtection'] = 'case_iii'),
  ],
  critical_hit: [
    (p) => delete p['location'],
    (p) => (p['severity'] = 'major'),
    (p) => (p['count'] = 'one'),
  ],
  critical_hit_resolved: [
    (p) => delete p['componentName'],
    (p) => (p['throughArmor'] = true),
    (p) => (p['destroyed'] = 'yes'),
  ],
  location_destroyed: [
    (p) => delete p['location'],
    (p) => (p['severed'] = true),
    (p) => (p['viaTransfer'] = 'cascade'),
  ],
  location_breached: [
    (p) => delete p['location'],
    (p) => (p['flooded'] = true),
    (p) => (p['roll'] = 'eleven'),
  ],
  transfer_damage: [
    (p) => delete p['toLocation'],
    (p) => (p['transferChain'] = 2),
    (p) => (p['damage'] = 'six'),
  ],
  component_destroyed: [
    (p) => delete p['slotIndex'],
    (p) => (p['repairable'] = false),
    (p) => (p['slotIndex'] = 'four'),
  ],
};

describe('combat damage/heat/critical baseline schema pack', () => {
  const registry = new ReplaySchemaRegistry({
    events: COMBAT_DAMAGE_BASELINE_SCHEMA_PACK,
  });

  it.each(UNIT_DESTROYED_CAUSES)(
    'preserves UnitDestroyed cause %s at v1',
    (cause) => {
      const payload = { unitId: 'target', cause, killerUnitId: 'attacker' };
      expect(registry.upcast('unit_destroyed', 1, payload).payload).toEqual(
        payload,
      );
    },
  );

  it.each([
    'crew_killed',
    'fuel_tank_explosion',
    'turret_destroyed',
    'sinking',
    'crash',
    'motive_immobilized',
  ])(
    'keeps vehicle-only cause %s outside the UnitDestroyed wire taxonomy',
    (cause) => {
      expect(() =>
        registry.upcast('unit_destroyed', 1, { unitId: 'target', cause }),
      ).toThrow(UnsupportedReplayHistoryError);
    },
  );

  it('registers a frozen pack', () => {
    expect(Object.isFrozen(COMBAT_DAMAGE_BASELINE_SCHEMA_PACK)).toBe(true);
  });

  it('accepts the fog-of-war REDACTED unit_destroyed stored form', () => {
    const result = registry.upcast(
      'unit_destroyed',
      1,
      REDACTED_UNIT_DESTROYED_PAYLOAD,
    );
    expect(result.payload).toEqual(REDACTED_UNIT_DESTROYED_PAYLOAD);
  });

  it('rejects redacted-form mutations (missing/extra/ill-typed)', () => {
    const redactedMutations: readonly ((p: MutablePayload) => void)[] = [
      (p) => delete p['unitId'],
      (p) => (p['cause'] = 'gm_fiat'),
      (p) => (p['unitId'] = 9),
    ];
    for (const mutate of redactedMutations) {
      const payload = clone(REDACTED_UNIT_DESTROYED_PAYLOAD);
      mutate(payload);
      let code: string | null = null;
      try {
        registry.upcast('unit_destroyed', 1, payload);
      } catch (error) {
        if (error instanceof UnsupportedReplayHistoryError) code = error.code;
        else throw error;
      }
      expect(code).toBe('invalid-payload');
    }
  });

  it.each(COMBAT_DAMAGE_EVENT_TYPES)(
    '%s rejects its missing/extra/ill-typed mutation matrix',
    (eventType) => {
      const mutations = MUTATIONS[eventType];
      expect(mutations).toHaveLength(3);
      for (const mutate of mutations) {
        const payload = clone(VALID_COMBAT_DAMAGE_EVENT_PAYLOADS[eventType]);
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
