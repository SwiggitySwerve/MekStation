/** @spec openspec/specs/campaign-authority/spec.md */
import {
  DEFAULT_HOUSE_RULES,
  HISTORICAL_RANGED_RULES,
} from '@/types/gameplay/HouseRules';
import { HISTORICAL_BATTLE_SOURCE } from '@/utils/gameplay/battleOpening';

import {
  compareBattleBehavior,
  measureBattleBehavior,
} from '../battleBehavior';

const reference = {
  campaignId: 'red',
  instanceId: 'home',
  sourceSha256: 'a'.repeat(64),
};
const evidence = () => ({
  ...reference,
  verifiedBuild: 'b'.repeat(40),
  observations: measureBattleBehavior(DEFAULT_HOUSE_RULES),
});

it('only admits complete observations from a verified build bound to this source', () => {
  const proof = evidence();
  expect(compareBattleBehavior(reference, proof)).toBe('equivalent');
  for (const input of [
    undefined,
    2,
    { replayFidelityVersion: 2 },
    {},
    { ...proof, instanceId: 'other' },
    { ...proof, sourceSha256: 'f'.repeat(64) },
    { ...proof, campaignId: 'blue' },
    { ...proof, verifiedBuild: '' },
    { ...proof, observations: { ...proof.observations, other: 1 } },
  ])
    expect(compareBattleBehavior(reference, input)).toBe('unknown');
  for (const key of Object.keys(proof.observations)) {
    const partial = { ...proof.observations };
    delete partial[key];
    expect(
      compareBattleBehavior(reference, { ...proof, observations: partial }),
    ).toBe('unknown');
    expect(
      compareBattleBehavior(reference, {
        ...proof,
        observations: { ...proof.observations, [key]: null },
      }),
    ).toBe('unknown');
  }
});
it('checks wounds, cover with and without posture, hit redirection and absorption even when the campaign has no launches', () => {
  const current = evidence();
  expect(current.observations['wounds:0']).toBe(0);
  expect(current.observations['wounds:5']).toBe(5);
  expect(current.observations['standing:open:hull-down:defense']).toBe(0);
  expect(current.observations['standing:covered:hull-down:defense']).toBe(2);
  expect(current.observations['standing:covered:normal:defense']).toBe(1);
  expect(current.observations['standing:open:hull-down:front:5:location']).toBe(
    'center_torso',
  );
  expect(current.observations['standing:covered:normal:front:5:absorbed']).toBe(
    true,
  );
  for (const key of [
    'wounds:5',
    'standing:covered:hull-down:defense',
    'standing:open:hull-down:defense',
    'standing:open:hull-down:front:5:location',
    'standing:covered:normal:front:5:absorbed',
  ]) {
    const value = current.observations[key];
    const different =
      typeof value === 'number'
        ? value + 1
        : typeof value === 'boolean'
          ? !value
          : 'right_leg';
    expect(
      compareBattleBehavior(reference, {
        ...current,
        observations: { ...current.observations, [key]: different },
      }),
    ).toBe('different');
  }
  expect(
    compareBattleBehavior(reference, {
      ...current,
      observations: measureBattleBehavior({
        ...DEFAULT_HOUSE_RULES,
        hullDownCover: 'stack',
      }),
    }),
  ).toBe('different');
  expect(
    compareBattleBehavior(reference, {
      ...current,
      observations: measureBattleBehavior({
        ...DEFAULT_HOUSE_RULES,
        rangedPenaltyPerWound: 0,
      }),
    }),
  ).toBe('different');
});
it('cannot auto-pin a known incompatible archive even if purported results were substituted', () => {
  const original = measureBattleBehavior(HISTORICAL_RANGED_RULES);
  expect(original['standing:open:hull-down:defense']).toBe(2);
  expect(original['standing:open:hull-down:front:5:location']).toBe(
    'right_leg',
  );
  expect(original['standing:covered:normal:front:5:absorbed']).toBe(false);
  expect(
    compareBattleBehavior(reference, {
      ...reference,
      verifiedBuild: HISTORICAL_BATTLE_SOURCE,
    }),
  ).toBe('different');
  expect(
    compareBattleBehavior(reference, {
      ...evidence(),
      verifiedBuild: HISTORICAL_BATTLE_SOURCE,
    }),
  ).not.toBe('equivalent');
});
