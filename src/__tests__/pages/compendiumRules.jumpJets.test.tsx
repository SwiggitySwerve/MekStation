/** The jump jet texts of the rules page, against the engine's own numbers. */
import { render, screen } from '@testing-library/react';
import React from 'react';

import ConstructionRulesPage from '@/pages/compendium/rules';
import {
  getMaxJumpMP,
  JUMP_JET_DEFINITIONS,
  JumpJetType,
} from '@/utils/construction/movementCalculations';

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
