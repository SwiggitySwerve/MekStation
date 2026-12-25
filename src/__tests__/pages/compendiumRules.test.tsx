/**
 * The construction rules page states numbers the customizer computes; these
 * check them against the engine that computes them.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import ConstructionRulesPage from '@/pages/compendium/rules';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { getArmorDefinition } from '@/types/construction/ArmorType';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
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
  return screen.getByRole('heading', { name: title }).parentElement!
    .textContent!;
}

it('gives Heavy Ferro-Fibrous the points per ton the engine uses', () => {
  render(<ConstructionRulesPage />);

  const { pointsPerTon } = getArmorDefinition(ArmorTypeEnum.HEAVY_FERRO)!;
  expect(rule('Heavy Ferro-Fibrous')).toContain(
    `${pointsPerTon} points per ton`,
  );
});

it('gives MASC weight from unit tonnage, as the engine computes it', () => {
  render(<ConstructionRulesPage />);

  const weigh = (techBase: TechBase) =>
    calculateEnhancementWeight(MovementEnhancementType.MASC, 100, techBase, 19);
  expect([weigh(TechBase.INNER_SPHERE), weigh(TechBase.CLAN)]).toEqual([5, 4]);
  expect(rule('MASC')).toContain('Tonnage ÷ 20 (IS) or Tonnage ÷ 25 (Clan)');
});
