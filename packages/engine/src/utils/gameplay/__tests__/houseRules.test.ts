/** @spec openspec/specs/campaign-presets/spec.md */
import {
  houseRulesDraftSchema,
  recordedHouseRulesSchema,
} from '@/types/gameplay/HouseRules';

import {
  resolveHouseRules,
  reviewHouseRules,
  validateBattleFlags,
} from '../houseRules';

const base = { baseId: 'mekstation', baseVersion: 1 } as const;
const known = {
  ...base,
  revision: 12,
  overrides: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
} as const;

it('pins the exact version, preserves zero and removes inherited choices without changing the draft', () => {
  const result = resolveHouseRules(known);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  expect(result.selection).toEqual({
    ...base,
    revision: 12,
    overrides: { rangedPenaltyPerWound: 0 },
  });
  expect(result.recorded).toEqual({
    ...base,
    sourceRevision: 12,
    values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
  });
  expect(known.overrides.hullDownCover).toBe('replace');
  expect(Object.isFrozen(result.recorded.values)).toBe(true);
  expect(reviewHouseRules(result.selection).changes).toEqual([
    expect.objectContaining({
      key: 'rangedPenaltyPerWound',
      defaultValue: 1,
      value: 0,
    }),
  ]);
  const reset = reviewHouseRules({ ...known, revision: 13, overrides: {} });
  expect(reset.changes).toEqual([]);
  expect(reset.digest).not.toBe(reviewHouseRules(known).digest);
  expect(reset.digest).toBe(
    reviewHouseRules({
      ...known,
      revision: 21,
      overrides: { hullDownCover: 'replace', rangedPenaltyPerWound: 1 },
    }).digest,
  );
});

it.each([
  [{ baseVersion: 2 }, 'baseVersion'],
  [{ baseId: 'other' }, 'baseId'],
  [{ revision: 0 }, 'revision'],
  [{ revision: Number.MAX_SAFE_INTEGER + 1 }, 'revision'],
  [{ overrides: { newRule: 1 } }, 'overrides.newRule'],
  [
    { overrides: { rangedPenaltyPerWound: '0' } },
    'overrides.rangedPenaltyPerWound',
  ],
  [
    { overrides: { rangedPenaltyPerWound: 0.5 } },
    'overrides.rangedPenaltyPerWound',
  ],
  [
    { overrides: { rangedPenaltyPerWound: -1 } },
    'overrides.rangedPenaltyPerWound',
  ],
  [
    { overrides: { rangedPenaltyPerWound: undefined } },
    'overrides.rangedPenaltyPerWound',
  ],
  [{ overrides: { hullDownCover: 'always' } }, 'overrides.hullDownCover'],
  [{ extra: {} }, 'extra'],
] as const)(
  'identifies an invalid field without replacing the failed draft %#',
  (input, field) => {
    const draft = { ...known, ...input };
    const result = resolveHouseRules(draft);
    expect(result).toEqual({
      ok: false,
      errors: expect.arrayContaining([expect.objectContaining({ field })]),
    });
    expect(() => reviewHouseRules(draft)).toThrow(field);
  },
);

it('requires an entire import and an entire recorded value set, with no script or provenance injection', () => {
  expect(houseRulesDraftSchema.safeParse(known).success).toBe(false);
  expect(
    houseRulesDraftSchema.safeParse({
      ...base,
      overrides: { script: 'return 3' },
    }).success,
  ).toBe(false);
  expect(
    houseRulesDraftSchema.safeParse({ ...base, overrides: {} }).success,
  ).toBe(true);
  expect(
    recordedHouseRulesSchema.safeParse({
      ...base,
      sourceRevision: 1,
      values: { rangedPenaltyPerWound: 1 },
    }).success,
  ).toBe(false);
});

it('keeps the four flags and opaque terrain identifiers separate, refusing aliases of typed choices', () => {
  const flags = [
    'tacops_los1',
    'tacops_leg_damage',
    'tacops_trip_attack',
    'tacops_grappling',
    'terrain:stack',
  ];
  expect(() => validateBattleFlags(flags)).not.toThrow();
  for (const flag of [
    'hullDownCover',
    'hull-down-cover=stack',
    'ranged_penalty_per_wound:0',
  ]) {
    expect(() => validateBattleFlags([...flags, flag])).toThrow(
      'optionalRules',
    );
  }
});
