import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { RefitClass } from '@/types/campaign/Refit';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

import {
  advanceRefitOrder,
  applyRefitHours,
  cancelRefitOrder,
  createRefitOrder,
  getConflictingRefitUnitIds,
  getOpenRefitOrders,
  isActiveRefitOrder,
  isOpenRefitOrder,
} from '../refitPipeline';
import { STANDARD_50_TON_CONFIGURATION as VALID } from './standardConfiguration.test-helpers';

/** A construction-INVALID target — an out-of-range engine rating. */
const INVALID: MechBuildConfig = { ...VALID, engineRating: 9999 };

const CREATED_AT = '3025-02-01T00:00:00.000Z';

const base = (
  id = 'refit-lifecycle',
  targetConfiguration: MechBuildConfig = VALID,
) =>
  createRefitOrder({
    id,
    unitId: 'unit-1',
    refitClass: RefitClass.A,
    estimatedCost: 1_250,
    estimatedHours: 20,
    targetConfiguration,
    createdAt: CREATED_AT,
  });

describe('refit lifecycle admission and cancellation', () => {
  it.each(['proposed', 'in-progress', 'completed', 'cancelled'] as const)(
    'defines open and active for %s without changing K6 readiness',
    (status) => {
      const order = { ...base(), status };
      expect(isActiveRefitOrder(order)).toBe(status === 'in-progress');
      expect(isOpenRefitOrder(order)).toBe(
        status === 'proposed' || status === 'in-progress',
      );
    },
  );

  it.each(['proposed', 'in-progress'] as const)(
    'cancels %s by changing status only',
    (status) => {
      const order = {
        ...base(),
        status,
        hoursCompleted: 7,
        validationErrors: ['Retain history'],
      };
      const cancelled = cancelRefitOrder(order);
      expect(cancelled).toEqual({ ...order, status: 'cancelled' });
      expect(order.status).toBe(status);
      expect(applyRefitHours(cancelled, 100).order).toBe(cancelled);
      expect(advanceRefitOrder(cancelled).order).toBe(cancelled);
    },
  );

  it.each(['completed', 'cancelled'] as const)(
    'leaves terminal %s untouched',
    (status) => {
      const order = { ...base(), status };
      expect(cancelRefitOrder(order)).toBe(order);
    },
  );

  it('retains every legacy order while identifying conflicts by unit', () => {
    const first = base();
    const duplicate = {
      ...base(),
      id: 'duplicate',
      status: 'in-progress' as const,
    };
    const terminal = { ...base(), id: 'old', status: 'completed' as const };
    const other = { ...base(), id: 'other', unitId: 'unit-2' };
    const orders = [first, duplicate, terminal, other];
    expect(getOpenRefitOrders(orders)).toEqual([first, duplicate, other]);
    expect(getConflictingRefitUnitIds(orders)).toEqual(new Set(['unit-1']));
    expect(orders).toHaveLength(4);
    expect(
      getConflictingRefitUnitIds([
        cancelRefitOrder(first),
        duplicate,
        terminal,
        other,
      ]),
    ).toEqual(new Set());
  });
});

describe('createRefitOrder', () => {
  it('creates a proposed order carrying every required field', () => {
    const order = createRefitOrder({
      id: 'refit-1',
      unitId: 'unit-1',
      refitClass: RefitClass.A,
      estimatedCost: 1_250,
      estimatedHours: 20,
      targetConfiguration: { ...VALID, totalArmorPoints: 200 },
      createdAt: CREATED_AT,
    });

    expect(order.unitId).toBe('unit-1');
    expect(order.targetConfiguration.totalArmorPoints).toBe(200);
    expect(order.refitClass).toBe(RefitClass.A);
    expect(order.estimatedCost).toBe(1_250);
    expect(order.estimatedHours).toBe(20);
    expect(order.hoursCompleted).toBe(0);
    expect(order.status).toBe('proposed');
  });
});

describe('advanceRefitOrder — construction-validation gate', () => {
  it('advances a proposed order with a valid target to in-progress', () => {
    const order = base('refit-2', { ...VALID, totalArmorPoints: 180 });

    const result = advanceRefitOrder(order);
    expect(result.advanced).toBe(true);
    expect(result.order.status).toBe('in-progress');
    expect(result.errors).toEqual([]);
    expect(result.order.validationErrors).toBeUndefined();
  });

  it('keeps a proposed order proposed and surfaces errors for an invalid target', () => {
    const order = base('refit-3', INVALID);

    const result = advanceRefitOrder(order);
    expect(result.advanced).toBe(false);
    expect(result.order.status).toBe('proposed');
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.order.validationErrors?.length).toBeGreaterThan(0);
  });

  it('is a no-op for an order that is not proposed', () => {
    const order = base('refit-4', { ...VALID, totalArmorPoints: 180 });
    const inProgress = { ...order, status: 'in-progress' as const };
    const result = advanceRefitOrder(inProgress);
    expect(result.advanced).toBe(false);
    expect(result.order).toBe(inProgress);
  });
});

describe('applyRefitHours', () => {
  function inProgressOrder(estimatedHours: number) {
    const order = base('refit-5', { ...VALID, totalArmorPoints: 180 });
    return { ...order, status: 'in-progress' as const, estimatedHours };
  }

  it('advances hoursCompleted by the available hours', () => {
    const order = inProgressOrder(100);
    const result = applyRefitHours(order, 8);
    expect(result.order.hoursCompleted).toBe(8);
    expect(result.completed).toBe(false);
    expect(result.order.status).toBe('in-progress');
  });

  it('completes the order when the hour budget is met', () => {
    const order = { ...inProgressOrder(16), hoursCompleted: 8 };
    const result = applyRefitHours(order, 8);
    expect(result.order.hoursCompleted).toBe(16);
    expect(result.completed).toBe(true);
    expect(result.order.status).toBe('completed');
  });

  it('never overshoots the hour budget', () => {
    const order = { ...inProgressOrder(10), hoursCompleted: 8 };
    const result = applyRefitHours(order, 8);
    expect(result.order.hoursCompleted).toBe(10);
    expect(result.hoursConsumed).toBe(2);
  });

  it('is a no-op for an order that is not in-progress', () => {
    const order = inProgressOrder(100);
    const proposed = { ...order, status: 'proposed' as const };
    const result = applyRefitHours(proposed, 8);
    expect(result.order).toBe(proposed);
    expect(result.hoursConsumed).toBe(0);
  });
});
