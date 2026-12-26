/**
 * Per-change smoke test for add-damage-feedback-ui.
 *
 * Asserts:
 * - Damage entry formatters produce human-readable strings
 */

import type {
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IPilotHitPayload,
  IUnitDestroyedPayload,
} from '@/types/gameplay';

import {
  formatCriticalEntry,
  formatDamageEntry,
  formatPilotHitEntry,
  formatUnitDestroyedEntry,
  humanLocation,
} from '@/components/gameplay/damageFeedback';

describe('add-damage-feedback-ui — smoke test', () => {
  describe('humanLocation', () => {
    it('title-cases simple locations', () => {
      expect(humanLocation('center_torso')).toBe('Center Torso');
      expect(humanLocation('left_arm')).toBe('Left Arm');
    });

    it('formats rear armor locations with the (Rear) suffix', () => {
      expect(humanLocation('left_torso_rear')).toBe('Left Torso (Rear)');
      expect(humanLocation('center_torso_rear')).toBe('Center Torso (Rear)');
    });
  });

  describe('formatDamageEntry', () => {
    const resolveName = (id: string) =>
      ({ hbk: 'Hunchback', mad: 'Marauder' })[id] ?? id;

    it('names no place for structure lost to hard flying', () => {
      const strained: IDamageAppliedPayload = {
        unitId: 'mad',
        location: 'StructuralIntegrity',
        damage: 1,
        armorRemaining: 0,
        structureRemaining: 4,
        locationDestroyed: false,
      };
      expect(formatDamageEntry(strained, resolveName)).toBe(
        'Marauder loses 1 structural integrity, 4 left',
      );
    });

    it('formats a normal hit', () => {
      const payload: IDamageAppliedPayload = {
        unitId: 'mad',
        location: 'center_torso',
        damage: 5,
        armorRemaining: 15,
        structureRemaining: 16,
        locationDestroyed: false,
      };
      const entry = formatDamageEntry(payload, resolveName);
      expect(entry).toContain('Marauder');
      expect(entry).toContain('5 damage');
      expect(entry).toContain('Center Torso');
    });

    it('leaves out what is left of an enemy not known exactly', () => {
      const shown = (location: string) =>
        formatDamageEntry(
          {
            unitId: 'mad',
            location,
            damage: 5,
            locationDestroyed: false,
          } as IDamageAppliedPayload,
          resolveName,
        );
      expect(shown('left_arm')).toBe(
        'Marauder was hit for 5 damage to Left Arm',
      );
      expect(shown('platoon')).toBe('Marauder: Platoon loses 5 troopers');
      expect(shown('trooper_1')).toBe('Marauder: Trooper 1 takes 5 damage');
    });

    it('emits the destruction message when locationDestroyed', () => {
      const payload: IDamageAppliedPayload = {
        unitId: 'mad',
        location: 'left_arm',
        damage: 8,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      };
      const entry = formatDamageEntry(payload, resolveName);
      expect(entry).toContain('location destroyed');
    });

    it('flags armor breach when armor=0 but structure remains', () => {
      const payload: IDamageAppliedPayload = {
        unitId: 'mad',
        location: 'right_torso',
        damage: 5,
        armorRemaining: 0,
        structureRemaining: 11,
        locationDestroyed: false,
      };
      expect(formatDamageEntry(payload, resolveName)).toContain(
        'armor breached',
      );
    });
  });

  describe('formatCriticalEntry', () => {
    it('formats critical hits with the component name', () => {
      const payload: ICriticalHitResolvedPayload = {
        unitId: 'mad',
        location: 'center_torso',
        slotIndex: 3,
        componentType: 'heat_sink',
        componentName: 'Double Heat Sink',
        effect: 'heat_sink_destroyed',
        destroyed: true,
      };
      const entry = formatCriticalEntry(payload, () => 'Marauder');
      expect(entry).toContain('Double Heat Sink destroyed');
      // One lost slot leaves the engine running.
      expect(
        formatCriticalEntry(
          {
            ...payload,
            componentType: 'engine',
            componentName: 'Fusion Engine',
          },
          () => 'Marauder',
        ),
      ).toContain('Fusion Engine hit');
    });
  });

  describe('formatPilotHitEntry', () => {
    it('formats pilot wound with its count', () => {
      const payload: IPilotHitPayload = {
        unitId: 'mad',
        wounds: 1,
        totalWounds: 2,
        source: 'head_hit',
        consciousnessCheckRequired: true,
        consciousnessCheckPassed: true,
      };
      const entry = formatPilotHitEntry(payload, () => 'Marauder');
      expect(entry).toContain('1 hit');
      expect(entry).toContain('2/6');
      expect(entry).toContain('head hit');
    });

    it('formats pilot death at 6+ wounds', () => {
      const payload: IPilotHitPayload = {
        unitId: 'mad',
        wounds: 1,
        totalWounds: 6,
        source: 'head_hit',
        consciousnessCheckRequired: false,
      };
      const entry = formatPilotHitEntry(payload, () => 'Marauder');
      expect(entry).toContain('Pilot killed');
      expect(entry).toContain('head hit');
    });

    it('marks unconscious when consciousness check fails', () => {
      const payload: IPilotHitPayload = {
        unitId: 'mad',
        wounds: 1,
        totalWounds: 3,
        source: 'head_hit',
        consciousnessCheckRequired: true,
        consciousnessCheckPassed: false,
      };
      expect(formatPilotHitEntry(payload, () => 'Marauder')).toContain(
        'unconscious',
      );
    });
  });

  describe('formatUnitDestroyedEntry', () => {
    it('formats unit destruction with a human-readable cause', () => {
      const payload: IUnitDestroyedPayload = {
        unitId: 'mad',
        cause: 'ammo_explosion',
      };
      const entry = formatUnitDestroyedEntry(payload, () => 'Marauder');
      expect(entry).toContain('Marauder destroyed');
      expect(entry).toContain('ammo explosion');
    });
  });
});
