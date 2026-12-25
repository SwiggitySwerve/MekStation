import { render, screen } from '@testing-library/react';

import type { UnitValidationState } from '@/hooks/useUnitValidation';

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  IUnitValidationError,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

import {
  getReadinessRows,
  getReadinessStatus,
  type ReadinessInput,
} from '../overview/buildReadiness';
import { BuildReadinessList } from '../overview/BuildReadinessList';
import { BuildSummaryCard } from '../overview/BuildSummaryCard';
import { getTonnageBreakdown } from '../overview/tonnageBreakdown';
import { TonnageBreakdownBar } from '../overview/TonnageBreakdownBar';

const balanced: ReadinessInput = {
  tonnage: 100,
  weightUsed: 96,
  weightRemaining: 4,
  criticalSlotsUsed: 62,
  criticalSlotsTotal: 78,
  armorPoints: 304,
  maxArmorPoints: 307,
  heatGenerated: 20,
  heatDissipation: 20,
  equipmentCount: 18,
  unplacedInstanceIds: [],
};

function issue(
  category: ValidationCategory,
  severity: UnitValidationSeverity,
  message: string,
  field?: string,
): IUnitValidationError {
  return { ruleId: 'r', ruleName: 'r', category, severity, message, field };
}

function resultOf(
  errors: IUnitValidationError[],
  warnings: IUnitValidationError[] = [],
): UnitValidationState['result'] {
  return {
    results: [
      {
        ruleId: 'r',
        ruleName: 'r',
        passed: errors.length === 0,
        errors,
        warnings,
        infos: [],
        executionTime: 0,
      },
    ],
  } as unknown as UnitValidationState['result'];
}

function byId(rows: ReturnType<typeof getReadinessRows>) {
  return Object.fromEntries(rows.map((row) => [row.id, row]));
}

const unplacedResult = resultOf([
  issue(
    ValidationCategory.SLOTS,
    UnitValidationSeverity.ERROR,
    'PPC needs a location.',
    'criticalSlots.ppc-1',
  ),
]);

describe('Overview build readiness', () => {
  it('says heat waits for equipment data while it loads, and that it cannot load after a failure', () => {
    const loading = byId(
      getReadinessRows({ ...balanced, heatGenerated: undefined }, null),
    );
    expect(loading.heat.status).toBe('warning');
    expect(loading.heat.sentence).toBe(
      'Heat profile unavailable until equipment data loads.',
    );

    const failed = byId(
      getReadinessRows(
        {
          ...balanced,
          heatGenerated: undefined,
          equipmentDataError: 'weapons/energy-ppc.json: 503',
        },
        null,
      ),
    );
    expect(failed.heat.status).toBe('warning');
    expect(failed.heat.sentence).toBe(
      "Can't load equipment data; heat profile unavailable.",
    );
  });

  it('orders errors before warnings and passing rows on every readiness list', () => {
    const rows = getReadinessRows(
      {
        ...balanced,
        weightUsed: 107,
        weightRemaining: -7,
        heatGenerated: 33,
        unplacedInstanceIds: ['ppc-1'],
        unplacedItemNames: ['ER PPC'],
      },
      unplacedResult,
    );
    expect(rows.map(({ id }) => id)).toEqual([
      'weight',
      'unplaced',
      'heat',
      'slots',
      'armor',
    ]);
    expect(rows.map(({ severity }) => severity)).toEqual([
      'error',
      'error',
      'warning',
      'ok',
      'ok',
    ]);
  });

  it.each([true, false])(
    'keeps issue actions and reasons consistent (compact: %s)',
    (compact) => {
      const rows = getReadinessRows(
        { ...balanced, weightUsed: 107, weightRemaining: -7 },
        null,
      );
      const onNavigate = jest.fn();
      render(
        <BuildReadinessList
          rows={rows.filter(({ severity }) => severity !== 'ok')}
          status={getReadinessStatus(
            { errorCount: 1, warningCount: 0, infoCount: 0 },
            20,
            20,
          )}
          compact={compact}
          onNavigate={onNavigate}
        />,
      );
      const row = screen.getByTestId('overview-readiness-weight');
      // Both are icon | text grids; the phone card always puts the action on
      // its own line under the reason, in the text column.
      expect(row).toHaveClass('grid', 'grid-cols-[auto_minmax(0,1fr)]');
      if (compact) expect(row).not.toHaveClass('sm:flex');
      expect(
        screen.getByText(
          '7.0 t over the 100.0 t limit. Remove equipment or armor.',
        ),
      ).not.toHaveClass('truncate');
      const action = screen.getByRole('button', {
        name: 'Weight: go to Equipment',
      });
      expect(action).toHaveTextContent('Go to Equipment');
      expect(action).toHaveClass('min-h-11', 'col-start-2');
      action.click();
      expect(onNavigate).toHaveBeenCalledWith('equipment');
    },
  );

  it('passes every row for a balanced build', () => {
    const rows = byId(getReadinessRows(balanced, null));
    expect(Object.values(rows).map((row) => row.status)).toEqual([
      'normal',
      'normal',
      'normal',
      'normal',
      'normal',
    ]);
    expect(Object.values(rows).every((row) => row.severity === 'ok')).toBe(
      true,
    );
    expect(rows.weight.sentence).toBe('4.0 t free of 100.0 t.');
    expect(rows.armor.sentence).toBe(
      '304 of 307 armor points allocated (99%).',
    );
    expect(rows.unplaced.sentence).toBe(
      'All 18 items placed in critical slots.',
    );
  });

  it('counts placed slots and leaves the error to the unplaced row', () => {
    const rows = byId(
      getReadinessRows(
        {
          ...balanced,
          criticalSlotsUsed: 69,
          criticalSlotsPlaced: 66,
          criticalSlotsPending: 3,
          unplacedInstanceIds: ['ppc-1'],
          unplacedItemNames: ['PPC'],
        },
        unplacedResult,
      ),
    );
    // The Slots row is about slots only; the PPC is the Unplaced row's.
    expect(rows.slots.sentence).toBe('66 of 78 slots filled, 12 free.');
    expect(rows.slots.label).toBe('Slots');
    expect(rows.slots.status).toBe('normal');
    expect(rows.slots.severity).toBe('ok');
    expect(rows.unplaced.severity).toBe('error');
    // Same title as the status panel; the sentence adds what it leaves out.
    expect(rows.unplaced.label).toBe('PPC needs a location');
    expect(rows.unplaced.sentence).toBe(
      'Takes 3 slots. Not legal until placed.',
    );
    expect(rows.unplaced.detail).toBeUndefined();
  });

  it('titles each failing row with the status panel title for its issue', () => {
    const rows = byId(
      getReadinessRows(
        {
          ...balanced,
          weightUsed: 107,
          weightRemaining: -7,
          heatGenerated: 31,
        },
        resultOf([
          issue(
            ValidationCategory.WEIGHT,
            UnitValidationSeverity.ERROR,
            'Unit weight exceeds maximum tonnage by 7.0 t',
          ),
        ]),
      ),
    );
    expect(rows.weight.label).toBe('Overweight by 7.0 t');
    // The title states the amount, so the sentence does not repeat it.
    expect(rows.weight.sentence).toBe(
      'Over the 100.0 t limit. Remove equipment or armor.',
    );
    expect(rows.heat.label).toBe('Runs 11 heat over dissipation');
    expect(rows.heat.sentence).toBe('Legal, but add heat sinks to run cool.');
    // Passing rows keep their own label.
    expect(rows.armor.label).toBe('Armor');
  });

  it('names unused tonnage as a legal warning', () => {
    const { weight } = byId(
      getReadinessRows(
        balanced,
        resultOf(
          [],
          [
            issue(
              ValidationCategory.WEIGHT,
              UnitValidationSeverity.WARNING,
              'Unit is under its tonnage by 4.0 tons (96.0/100 tons)',
            ),
          ],
        ),
      ),
    );
    expect(weight).toMatchObject({
      label: 'Underweight by 4.0 t',
      status: 'warning',
      sentence: 'Legal, but there is room for equipment or armor.',
    });
  });

  it('keeps the row label when a row holds several issues', () => {
    const rows = byId(
      getReadinessRows(
        { ...balanced, unplacedInstanceIds: ['a', 'b'] },
        resultOf([
          issue(
            ValidationCategory.SLOTS,
            UnitValidationSeverity.ERROR,
            'PPC needs a location.',
            'criticalSlots.a',
          ),
          issue(
            ValidationCategory.SLOTS,
            UnitValidationSeverity.ERROR,
            'AC/20 needs a location.',
            'criticalSlots.b',
          ),
        ]),
      ),
    );
    expect(rows.unplaced.label).toBe('Unplaced Equipment');
    expect(rows.unplaced.sentence).toBe(
      '2 items not placed — not legal until placed.',
    );
  });

  it('shows the placement error and heat warning once each', () => {
    const input = {
      ...balanced,
      criticalSlotsUsed: 69,
      criticalSlotsPlaced: 66,
      criticalSlotsPending: 3,
      unplacedInstanceIds: ['ppc-1'],
      unplacedItemNames: ['PPC'],
      heatGenerated: 31,
    };
    const rows = getReadinessRows(input, unplacedResult);
    const status = getReadinessStatus(
      { errorCount: 1, warningCount: 0, infoCount: 0 },
      input.heatGenerated,
      input.heatDissipation,
    );
    expect(status.legal).toBe(false);
    expect(
      rows.filter((row) => row.severity === 'error').map((row) => row.id),
    ).toEqual(['unplaced']);
    const warningRows = rows.filter((row) => row.severity === 'warning');
    expect(warningRows.map((row) => row.id)).toEqual(['heat']);
    expect(status.parts.find((part) => part.kind === 'warning')?.count).toBe(
      warningRows.length,
    );
  });

  it('names several unplaced items without repeating the slot warning', () => {
    const rows = byId(
      getReadinessRows(
        {
          ...balanced,
          criticalSlotsUsed: 71,
          criticalSlotsPlaced: 66,
          criticalSlotsPending: 5,
          unplacedInstanceIds: ['a', 'b'],
          unplacedItemNames: ['PPC', 'Medium Laser'],
        },
        null,
      ),
    );
    expect(rows.unplaced.sentence).toBe(
      'PPC and Medium Laser (5 slots) not placed — not legal until placed.',
    );
  });

  it('says how many slots are free when nothing is unplaced', () => {
    const rows = byId(getReadinessRows(balanced, null));
    expect(rows.slots.sentence).toBe('62 of 78 slots filled, 16 free.');
    expect(rows.slots.severity).toBe('ok');
  });

  it('checks the slot budget while an item is unplaced, without adding warnings', () => {
    const input = {
      ...balanced,
      criticalSlotsUsed: 69,
      criticalSlotsPlaced: 66,
      criticalSlotsPending: 3,
      unplacedInstanceIds: ['ppc-1'],
    };
    const view = render(
      <BuildReadinessList
        rows={getReadinessRows(input, unplacedResult)}
        status={getReadinessStatus(
          { errorCount: 1, warningCount: 0, infoCount: 0 },
          20,
          20,
        )}
      />,
    );
    const slots = screen.getByTestId('overview-readiness-slots');
    // No hollow circle that reads as an unchecked radio button: the slot
    // budget passes, and the Unplaced row carries the placement error.
    expect(slots).toHaveTextContent('OK:');
    expect(screen.queryByRole('img', { name: 'Pending' })).toBeNull();
    expect(slots.querySelector('[data-readiness-icon="pending"]')).toBeNull();
    expect(slots.querySelector('.text-green-400')).not.toBeNull();
    expect(
      view.container.querySelectorAll('li[data-severity="error"]'),
    ).toHaveLength(1);
    expect(screen.getByTestId('overview-readiness-summary')).toHaveTextContent(
      '1 error',
    );

    view.rerender(
      <BuildReadinessList
        rows={getReadinessRows(balanced, null)}
        status={getReadinessStatus(
          { errorCount: 0, warningCount: 0, infoCount: 0 },
          20,
          20,
        )}
      />,
    );
    expect(slots).toHaveTextContent('OK:');
    expect(slots.querySelector('[data-readiness-icon="pending"]')).toBeNull();
    expect(slots.querySelector('.text-green-400')).not.toBeNull();
  });

  it('keeps an over-capacity slot row an error even with unplaced items', () => {
    const rows = byId(
      getReadinessRows(
        {
          ...balanced,
          criticalSlotsUsed: 80,
          criticalSlotsPlaced: 77,
          criticalSlotsPending: 3,
          unplacedInstanceIds: ['ppc-1'],
        },
        null,
      ),
    );
    expect(rows.slots.status).toBe('error');
    expect(rows.slots.sentence).toBe('2 slots over capacity (80 of 78).');
  });

  it('uses the shared readout thresholds for weight, slots, armor and heat', () => {
    const rows = byId(
      getReadinessRows(
        {
          ...balanced,
          weightUsed: 107,
          weightRemaining: -7,
          criticalSlotsUsed: 80,
          heatGenerated: 31,
        },
        null,
      ),
    );
    expect(rows.weight.status).toBe('error');
    expect(rows.weight.sentence).toBe(
      '7.0 t over the 100.0 t limit. Remove equipment or armor.',
    );
    expect(rows.slots.status).toBe('error');
    expect(rows.heat.status).toBe('warning');
    // Same severities as the status panel: over a cap is an error, running
    // hot is a legal warning.
    expect(rows.weight.severity).toBe('error');
    expect(rows.slots.severity).toBe('error');
    expect(rows.heat.severity).toBe('warning');
    // The Heat readout shows the numbers; the row only says what to do.
    expect(rows.heat.sentence).not.toMatch(/\d/);
    expect(rows.heat.sentence).toMatch(/add heat sinks/i);
  });

  it('raises a row for rule results in its category and shows the message once', () => {
    const rows = byId(
      getReadinessRows(
        balanced,
        resultOf([
          issue(
            ValidationCategory.ARMOR,
            UnitValidationSeverity.ERROR,
            'Head armor exceeds 9 points',
          ),
        ]),
      ),
    );
    expect(rows.armor.status).toBe('error');
    // The rule's short message is the row's title, shown once.
    expect(rows.armor.label).toBe('Head armor exceeds 9 points');
    expect(rows.armor.detail).toBeUndefined();
    expect(rows.armor.severity).toBe('error');
    expect(rows.armor.detailSeverity).toBeUndefined();
    expect(rows.weight.status).toBe('normal');
  });

  it('routes slot results about unplaced items to the unplaced row', () => {
    const rows = byId(
      getReadinessRows(
        { ...balanced, unplacedInstanceIds: ['ppc-1'] },
        resultOf([
          issue(
            ValidationCategory.SLOTS,
            UnitValidationSeverity.ERROR,
            'ER PPC needs a location.',
            'criticalSlots.ppc-1',
          ),
        ]),
      ),
    );
    expect(rows.slots.status).toBe('normal');
    expect(rows.slots.detail).toBeUndefined();
    expect(rows.unplaced.status).toBe('error');
    expect(rows.unplaced.severity).toBe('error');
    expect(rows.unplaced.label).toBe('ER PPC needs a location');
    expect(rows.unplaced.sentence).toBe('Not legal until placed.');
  });
});

describe('Overview tonnage breakdown', () => {
  it('includes conversion gear and other installed systems in the displayed total', () => {
    const breakdown = getTonnageBreakdown(
      {
        structureWeight: 3.5,
        engineWeight: 4,
        gyroWeight: 1,
        cockpitWeight: 3,
        heatSinkWeight: 0,
        jumpJetWeight: 0,
        armorWeight: 5,
        conversionWeight: 4,
        retainedEquipmentWeight: 3.5,
      },
      11,
      { used: 35, max: 35, remaining: 0 },
    );
    expect(
      breakdown.segments.reduce((sum, segment) => sum + segment.tons, 0),
    ).toBe(breakdown.used);
    expect(breakdown.segments.map((segment) => segment.id)).toEqual(
      expect.arrayContaining(['conversion', 'retained']),
    );
  });

  it('keeps non-zero segments and reports overweight tonnage', () => {
    const breakdown = getTonnageBreakdown(
      {
        structureWeight: 10,
        engineWeight: 19,
        gyroWeight: 3,
        cockpitWeight: 3,
        heatSinkWeight: 0,
        jumpJetWeight: 0,
        conversionWeight: 0,
        retainedEquipmentWeight: 0,
        armorWeight: 19,
      },
      53,
      { used: 107, max: 100, remaining: -7 },
    );
    expect(breakdown.segments.map((segment) => segment.id)).toEqual([
      'structure',
      'engine',
      'gyro',
      'cockpit',
      'armor',
      'equipment',
    ]);
    expect(breakdown.free).toBe(0);
    expect(breakdown.over).toBe(7);
  });

  it('agrees on 0.01 t boundary across readiness and breakdown', () => {
    const withinNoiseRows = byId(
      getReadinessRows(
        {
          ...balanced,
          tonnage: 100,
          weightUsed: 100.004,
          weightRemaining: -0.004,
        },
        null,
      ),
    );
    expect(withinNoiseRows.weight.status).toBe('normal');
    expect(withinNoiseRows.weight.sentence).toBe('All 100.0 t used.');

    const overHundredthRows = byId(
      getReadinessRows(
        {
          ...balanced,
          tonnage: 100,
          weightUsed: 100.005,
          weightRemaining: -0.005,
        },
        null,
      ),
    );
    expect(overHundredthRows.weight.status).toBe('error');
    expect(overHundredthRows.weight.sentence).toBe(
      '0.01 t over the 100.0 t limit. Remove equipment or armor.',
    );

    const freeHundredthRows = byId(
      getReadinessRows(
        { ...balanced, tonnage: 100, weightUsed: 99.99, weightRemaining: 0.01 },
        null,
      ),
    );
    expect(freeHundredthRows.weight.status).toBe('normal');
    expect(freeHundredthRows.weight.sentence).toBe('0.01 t free of 100.0 t.');

    const zeroCalcs = {
      structureWeight: 10,
      engineWeight: 19,
      gyroWeight: 3,
      cockpitWeight: 3,
      heatSinkWeight: 0,
      jumpJetWeight: 0,
      conversionWeight: 0,
      retainedEquipmentWeight: 0,
      armorWeight: 19,
    };
    const withinNoiseBreakdown = getTonnageBreakdown(zeroCalcs, 46.004, {
      used: 100.004,
      max: 100,
      remaining: -0.004,
    });
    expect(withinNoiseBreakdown.free).toBe(0);
    expect(withinNoiseBreakdown.over).toBe(0);

    const overHundredthBreakdown = getTonnageBreakdown(zeroCalcs, 46.005, {
      used: 100.005,
      max: 100,
      remaining: -0.005,
    });
    expect(overHundredthBreakdown.free).toBe(0);
    expect(overHundredthBreakdown.over).toBe(0.01);

    render(
      <BuildSummaryCard
        data={{
          stats: {
            name: 'Atlas AS7-D',
            tonnage: 100,
            techBaseMode: 'inner_sphere' as never,
            engineRating: 300,
            walkMP: 3,
            runMP: 5,
            jumpMP: 0,
            weightUsed: 100.01,
            weightRemaining: -0.01,
            armorPoints: 304,
            maxArmorPoints: 307,
            criticalSlotsUsed: 62,
            criticalSlotsTotal: 78,
            heatGenerated: 20,
            heatDissipation: 20,
            validationStatus: 'error',
            errorCount: 1,
            warningCount: 0,
          },
          calculations: zeroCalcs as never,
          equipmentWeight: 46.01,
          equipmentCount: 18,
          unplacedInstanceIds: [],
          unplacedItemNames: [],
          validation: {
            isValid: false,
            errorCount: 1,
            warningCount: 0,
            infoCount: 0,
            status: 'error',
            hasCriticalErrors: false,
            result: null,
            isLoading: false,
            isValidating: false,
          },
        }}
      />,
    );
    expect(screen.getByText('100.01')).toBeInTheDocument();
  });

  it('omits phantom 0.0 t segments from sub-hundredth residuals and non-finite weights', () => {
    const breakdown = getTonnageBreakdown(
      {
        structureWeight: 10,
        engineWeight: 0.004,
        gyroWeight: 0.001,
        cockpitWeight: 0.005,
        heatSinkWeight: Number.NaN,
        jumpJetWeight: Number.POSITIVE_INFINITY,
        conversionWeight: -0,
        retainedEquipmentWeight: 0,
        armorWeight: 5,
      },
      0.004,
      { used: 15.01, max: 50, remaining: 34.99 },
    );
    expect(breakdown.segments.map((s) => [s.id, s.tons])).toEqual([
      ['structure', 10],
      ['cockpit', 0.01],
      ['armor', 5],
    ]);
  });

  it('distinguishes invalid weight from zero in breakdown, bar, and readiness without fabricating 0.0 t', () => {
    const zeroCalcs = {
      structureWeight: 10,
      engineWeight: 19,
      gyroWeight: 3,
      cockpitWeight: 3,
      heatSinkWeight: 0,
      jumpJetWeight: 0,
      conversionWeight: 0,
      retainedEquipmentWeight: 0,
      armorWeight: 19,
    };
    const staleRemaining = getTonnageBreakdown(zeroCalcs, 0, {
      used: 49.995,
      max: 50,
      remaining: 50 - 49.995,
    });
    expect(staleRemaining.used).toBe(50);
    expect(staleRemaining.max).toBe(50);
    expect(staleRemaining.free).toBe(0);
    expect(staleRemaining.over).toBe(0);

    const invalidBreakdown = getTonnageBreakdown(zeroCalcs, 0, {
      used: Number.NaN,
      max: 100,
      remaining: Number.NaN,
    });
    expect(Number.isNaN(invalidBreakdown.used)).toBe(true);
    expect(Number.isNaN(invalidBreakdown.free)).toBe(true);
    expect(Number.isNaN(invalidBreakdown.over)).toBe(true);

    render(<TonnageBreakdownBar breakdown={invalidBreakdown} />);
    expect(screen.getByText('Remaining')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('Free')).not.toBeInTheDocument();
    expect(screen.queryByText('0.0 t')).not.toBeInTheDocument();

    const invalidRows = byId(
      getReadinessRows(
        {
          ...balanced,
          tonnage: 100,
          weightUsed: Number.NaN,
          weightRemaining: Number.NaN,
        },
        null,
      ),
    );
    expect(invalidRows.weight.status).toBe('error');
    expect(invalidRows.weight.sentence).toBe('Weight unavailable.');
  });
});
