import {
  GameEventType,
  Facing,
  type IUnitGameState,
  type IDamageAppliedPayload,
  type IPSRTriggeredPayload,
  type IPSRResolvedPayload,
  type IUnitFellPayload,
  type IUnitStuckPayload,
  type IShutdownCheckPayload,
  PSRTrigger,
} from '@/types/gameplay';

import { applyEvent } from '../gameState';
import {
  createStateWithUnit,
  makeEvent,
} from './unitStateExtension.test-helpers';

function destroyLocation(
  state: ReturnType<typeof createStateWithUnit>,
  location: string,
  damage: number,
) {
  const event = makeEvent(GameEventType.DamageApplied, {
    unitId: 'unit-1',
    location,
    damage,
    armorRemaining: 0,
    structureRemaining: 0,
    locationDestroyed: true,
  } satisfies IDamageAppliedPayload);
  return applyEvent(state, event).units['unit-1'];
}

describe('Phase 4: IUnitGameState Extension', () => {
  describe('DamageApplied physical equipment lifecycle', () => {
    it('removes claw punch modifiers when an arm location is destroyed', () => {
      const state = createStateWithUnit({
        leftArmHasClaw: true,
        rightArmHasClaw: true,
      });
      const unit = destroyLocation(state, 'left_arm', 12);
      expect(unit.leftArmHasClaw).toBe(false);
      expect(unit.rightArmHasClaw).toBe(true);
    });

    it('removes cascaded claw modifiers when side torso destruction destroys the arm', () => {
      const state = createStateWithUnit({
        leftArmHasClaw: true,
        rightArmHasClaw: true,
      });
      const unit = destroyLocation(state, 'left_torso', 30);
      expect(unit.destroyedLocations).toEqual(['left_torso', 'left_arm']);
      expect(unit.leftArmHasClaw).toBe(false);
      expect(unit.rightArmHasClaw).toBe(true);
    });

    it('removes talon kick modifiers when a leg location is destroyed', () => {
      const state = createStateWithUnit({
        leftLegHasTalons: true,
        rightLegHasTalons: true,
      });
      const unit = destroyLocation(state, 'right_leg', 18);
      expect(unit.leftLegHasTalons).toBe(true);
      expect(unit.rightLegHasTalons).toBe(false);
    });

    it('removes quad front-leg talon modifiers when an arm location is destroyed', () => {
      const state = createStateWithUnit({
        isQuad: true,
        rightArmHasTalons: true,
      });
      const unit = destroyLocation(state, 'right_arm', 18);
      expect(unit.rightArmHasTalons).toBe(false);
    });
  });

  describe('PSRTriggered reducer', () => {
    it('preserves canonical PSR reason codes on pending PSRs', () => {
      const state = createStateWithUnit();
      const event = makeEvent(GameEventType.PSRTriggered, {
        unitId: 'unit-1',
        reason: 'Reactor shutdown',
        additionalModifier: 0,
        triggerSource: 'heat_shutdown',
        reasonCode: PSRTrigger.Shutdown,
      } satisfies IPSRTriggeredPayload);

      const result = applyEvent(state, event);
      const psrs = result.units['unit-1'].pendingPSRs ?? [];

      expect(psrs).toHaveLength(1);
      expect(psrs[0]).toMatchObject({
        entityId: 'unit-1',
        reason: 'Reactor shutdown',
        reasonCode: PSRTrigger.Shutdown,
      });
    });

    it('preserves fixed PSR target numbers on pending PSRs', () => {
      const state = createStateWithUnit();
      const event = makeEvent(GameEventType.PSRTriggered, {
        unitId: 'unit-1',
        reason: 'MASC failure check',
        additionalModifier: 0,
        triggerSource: PSRTrigger.MASCFailure,
        reasonCode: PSRTrigger.MASCFailure,
        fixedTargetNumber: 7,
      } satisfies IPSRTriggeredPayload);

      const result = applyEvent(state, event);
      const psrs = result.units['unit-1'].pendingPSRs ?? [];

      expect(psrs).toHaveLength(1);
      expect(psrs[0]).toMatchObject({
        entityId: 'unit-1',
        reason: 'MASC failure check',
        reasonCode: PSRTrigger.MASCFailure,
        fixedTargetNumber: 7,
      });
    });

    it('accumulates multiple PSRs', () => {
      const initial = createStateWithUnit();

      const afterFirst = applyEvent(
        initial,
        makeEvent(GameEventType.PSRTriggered, {
          unitId: 'unit-1',
          reason: '20+ damage this phase',
          additionalModifier: 0,
          triggerSource: 'damage',
        } satisfies IPSRTriggeredPayload),
      );

      const afterSecond = applyEvent(
        afterFirst,
        makeEvent(GameEventType.PSRTriggered, {
          unitId: 'unit-1',
          reason: 'gyro hit',
          additionalModifier: 3,
          triggerSource: 'critical_hit',
        } satisfies IPSRTriggeredPayload),
      );

      const psrs = afterSecond.units['unit-1']?.pendingPSRs ?? [];
      expect(psrs).toHaveLength(2);
    });
  });

  describe('PSRResolved reducer', () => {
    it('removes resolved PSR from pending list', () => {
      const state = createStateWithUnit({
        pendingPSRs: [
          {
            entityId: 'unit-1',
            reason: '20+ damage',
            additionalModifier: 0,
            triggerSource: 'damage',
          },
          {
            entityId: 'unit-1',
            reason: 'gyro hit',
            additionalModifier: 3,
            triggerSource: 'critical_hit',
          },
        ],
      });

      const event = makeEvent(GameEventType.PSRResolved, {
        unitId: 'unit-1',
        targetNumber: 5,
        roll: 8,
        modifiers: 0,
        passed: true,
        reason: '20+ damage',
      } satisfies IPSRResolvedPayload);

      const result = applyEvent(state, event);
      const psrs = result.units['unit-1'].pendingPSRs ?? [];
      expect(psrs).toHaveLength(1);
      expect(psrs[0].reason).toBe('gyro hit');
    });
  });

  describe('UnitFell reducer', () => {
    it('sets unit prone with new facing and clears pending PSRs', () => {
      const state = createStateWithUnit({
        pendingPSRs: [
          {
            entityId: 'unit-1',
            reason: 'test',
            additionalModifier: 0,
            triggerSource: 'test',
          },
        ],
      });

      const event = makeEvent(GameEventType.UnitFell, {
        unitId: 'unit-1',
        fallDamage: 5,
        newFacing: Facing.Southeast,
        pilotDamage: 1,
      } satisfies IUnitFellPayload);

      const result = applyEvent(state, event);
      const unit = result.units['unit-1'];
      expect(unit.prone).toBe(true);
      expect(unit.facing).toBe(Facing.Southeast);
      expect(unit.pendingPSRs).toEqual([]);
    });
  });

  describe('UnitStuck reducer', () => {
    it('sets unit stuck and clears pending PSRs without changing prone state', () => {
      const state = createStateWithUnit({
        pendingPSRs: [
          {
            entityId: 'unit-1',
            reason: 'Avoid bogging down',
            reasonCode: PSRTrigger.SwampBogDown,
            additionalModifier: 0,
            triggerSource: PSRTrigger.SwampBogDown,
          },
        ],
        prone: false,
      });

      const event = makeEvent(GameEventType.UnitStuck, {
        unitId: 'unit-1',
        reason: 'Avoid bogging down',
        reasonCode: PSRTrigger.SwampBogDown,
      } satisfies IUnitStuckPayload);

      const result = applyEvent(state, event);
      const unit = result.units['unit-1'];
      expect(unit.isStuck).toBe(true);
      expect(unit.prone).toBe(false);
      expect(unit.pendingPSRs).toEqual([]);
    });
  });

  describe('ShutdownCheck reducer', () => {
    it.each([
      ['sets shutdown when check fails', 4, true, true],
      ['does not set shutdown when check passes', 8, false, false],
    ])('%s', (_name, roll, shutdownOccurred, shutdown) => {
      const state = createStateWithUnit();
      const event = makeEvent(GameEventType.ShutdownCheck, {
        unitId: 'unit-1',
        heatLevel: 18,
        targetNumber: 6,
        roll,
        shutdownOccurred,
      } satisfies IShutdownCheckPayload);

      const result = applyEvent(state, event);
      expect(result.units['unit-1'].shutdown).toBe(shutdown);
    });
  });
});
