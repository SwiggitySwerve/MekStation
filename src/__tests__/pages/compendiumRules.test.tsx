/**
 * The construction rules page states numbers the customizer computes; these
 * check them against the engine that computes them.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';

import ConstructionRulesPage from '@/pages/compendium/rules';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { getArmorDefinition } from '@/types/construction/ArmorType';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import {
  getMaxJumpMP,
  JUMP_JET_DEFINITIONS,
  JumpJetType,
} from '@/utils/construction/movementCalculations';
import { calculateEnhancementWeight } from '@/utils/equipment/enhancementEquipmentUtils';

beforeAll(() => {
  window.IntersectionObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof IntersectionObserver;
});

/** The card text under a rule's title. */
function rule(title: string): string {
  render(<ConstructionRulesPage />);
  return screen.getByRole('heading', { name: title }).parentElement!
    .textContent!;
}

it('gives Heavy Ferro-Fibrous the points per ton the engine uses', () => {
  const { pointsPerTon } = getArmorDefinition(ArmorTypeEnum.HEAVY_FERRO)!;
  expect(rule('Heavy Ferro-Fibrous')).toContain(
    `${pointsPerTon} points per ton`,
  );
});

it('gives MASC weight from unit tonnage, as the engine computes it', () => {
  const weigh = (techBase: TechBase) =>
    calculateEnhancementWeight(MovementEnhancementType.MASC, 100, techBase, 19);
  expect([weigh(TechBase.INNER_SPHERE), weigh(TechBase.CLAN)]).toEqual([5, 4]);
  expect(rule('MASC')).toContain('Tonnage ÷ 20 (IS) or Tonnage ÷ 25 (Clan)');
});

it('gives each weight class the jump jet weight the engine uses', () => {
  const { getWeight } = JUMP_JET_DEFINITIONS.find(
    ({ type }) => type === JumpJetType.STANDARD,
  )!;
  const text = rule('Standard Jump Jets');
  for (const [name, lightest, heaviest] of [
    ['Light', 20, 35],
    ['Medium', 40, 55],
    ['Heavy', 60, 75],
  ] as const) {
    expect(getWeight(lightest)).toBe(getWeight(heaviest));
    expect(text).toContain(`${name} mechs: ${getWeight(lightest)}t each`);
  }
  // Assault 'Mechs of 80 and 85 tons still carry the one-ton jet.
  expect([80, 85, 90, 100].map(getWeight)).toEqual([1, 1, 2, 2]);
  expect(text).toContain('Assault mechs: 1t each up to 85 tons, 2t each above');
});

it('says improved jump jets reach the running MP', () => {
  expect(getMaxJumpMP(4, JumpJetType.IMPROVED)).toBe(6);
  const text = rule('Improved Jump Jets');
  expect(text).toContain('as far as the running MP');
  expect(text).not.toContain('2×');
});
