import {
  calculationStage,
  summarizeCalculations,
  type ICalculationStageInput,
} from '../calculationAudit';

const stage = (changes: Partial<ICalculationStageInput> = {}) =>
  calculationStage({
    id: 'mass.total',
    unit: 't',
    rule: 'Compare the completed component sum',
    policy: 'tonnage',
    expected: 50,
    actual: 50,
    ...changes,
  });

it('keeps the raw and effective differences, including a decimal tie', () => {
  const rounded = stage({ actual: 50.004 });
  expect(rounded).toMatchObject({
    actual: 50.004,
    status: 'rounding',
    decisionDelta: 0,
  });
  expect(rounded.rawDelta).toBeCloseTo(0.004, 12);
  expect(stage({ actual: 50.005 })).toMatchObject({
    status: 'different',
    decisionDelta: 0.01,
  });
  expect(stage({ actual: 0.1 + 0.2, expected: 0.3 }).status).toBe(
    'floating-point',
  );
  expect(stage({ actual: 49.995 })).toMatchObject({
    status: 'rounding',
    decisionDelta: 0,
  });
  expect(stage({ actual: 0, expected: 0 }).status).toBe('exact');
});

it('requires a complete unrounded handoff even when local readings agree', () => {
  const observations = [
    stage({ id: 'source', expected: 50.004, actual: 50.004 }),
    stage({ id: 'capture', policy: 'binary64', expected: 50.004, actual: 50 }),
    stage({ id: 'display', expected: 50.004, actual: 50 }),
  ];
  expect(summarizeCalculations(observations)).toMatchObject({
    firstFinding: 'capture',
    findings: 1,
    stages: 3,
  });
});

it('attributes cancelling discrepancies to their earliest stage', () => {
  const result = summarizeCalculations([
    stage({ id: 'armor', actual: 49.99 }),
    stage({ id: 'engine', actual: 50.01 }),
    stage({ id: 'total' }),
  ]);
  expect(result).toMatchObject({
    firstFinding: 'armor',
    findings: 2,
    stages: 3,
  });
  expect(result.counts.different).toBe(2);
  expect(result.counts.exact).toBe(1);
});

it('does not borrow tonnage precision for integer slots, modifiers or BV', () => {
  expect(stage({ unit: 'BV', policy: 'integer', actual: 50.001 }).status).toBe(
    'invalid',
  );
  expect(stage({ unit: 'slots', policy: 'integer', actual: 51 }).status).toBe(
    'different',
  );
  expect(
    stage({ unit: 'modifier', policy: 'integer', actual: -1, expected: -1 })
      .status,
  ).toBe('exact');
  expect(
    stage({ unit: 'BV', policy: 'binary64', actual: 50 + 1e-9 }).status,
  ).toBe('different');
  expect(
    stage({
      unit: 'BV',
      policy: 'binary64',
      expected: 0.125,
      actual: 0.125 + 1e-14,
      scale: 200,
    }).status,
  ).toBe('floating-point');
});

it.each([NaN, Infinity, -Infinity, Number.MAX_VALUE])(
  'makes invalid measurements visible after JSON transport (%p)',
  (actual) => {
    const restored = JSON.parse(JSON.stringify(stage({ actual })));
    expect(restored.status).toBe('invalid');
    expect(restored.reason).toMatch(/actual/);
    expect(restored.decisionDelta).toBeNull();
  },
);

it('never certifies a missing, invalid, empty or repeated stage', () => {
  expect(stage({ actual: undefined, reason: 'Unresolved mass' })).toMatchObject(
    { status: 'missing', actual: null, reason: 'Unresolved mass' },
  );
  expect(stage({ expected: null })).toMatchObject({
    status: 'missing',
    expected: null,
  });
  expect(stage({ inputs: { equipment: NaN } })).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('equipment'),
  });
  expect(stage({ inputs: { equipment: null } }).status).toBe('missing');
  expect(stage({ actual: null, invalidReason: 'wrong unit' })).toMatchObject({
    status: 'invalid',
    reason: 'wrong unit',
  });
  expect(() => summarizeCalculations([])).toThrow(/empty/i);
  expect(() => summarizeCalculations([stage(), stage()])).toThrow(
    /duplicate.*mass.total/i,
  );
});
