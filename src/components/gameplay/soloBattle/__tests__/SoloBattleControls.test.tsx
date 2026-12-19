/**
 * The enemy-turn panel says when enemy choices become visible. Legacy turns
 * seal every declaration until its phase closes; a version-4 move shows once
 * its unit locks, and firing orders show once every shooting unit locks.
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { GamePhase } from '@/types/gameplay';

import { SHOTS_LOCK_GUIDANCE } from '../../turnSequence/turnPresentation';
import {
  OpponentControls,
  opponentRevealGuidance,
} from '../SoloBattleControls';

const noop = (): void => undefined;

function guidance(sequencedPhase?: GamePhase): string {
  render(
    <OpponentControls
      busy={false}
      onOpponent={noop}
      sequencedPhase={sequencedPhase}
    />,
  );
  return screen.getByText(/enemy commander decides/).textContent ?? '';
}

describe('OpponentControls reveal guidance', () => {
  it('keeps the sealed wording for legacy turns', () => {
    expect(guidance()).toBe(
      'The enemy commander decides this activation. Moves and physical attacks stay sealed until their phase ends; weapon attacks stay sealed until all attacks are revealed.',
    );
  });

  it('never claims version-4 moves stay hidden until movement ends', () => {
    const text = guidance(GamePhase.Movement);
    expect(text).toContain('as soon as that unit locks');
    expect(text).not.toMatch(/sealed|hidden|phase ends/i);
  });

  it('shows version-4 firing orders when every shooter locks, then resolves them together', () => {
    const text = guidance(GamePhase.WeaponAttack);
    expect(text).toContain('once every shooting unit locks');
    expect(text).toContain(SHOTS_LOCK_GUIDANCE);
  });

  it('keeps version-4 physical attacks sealed until their phase ends', () => {
    expect(opponentRevealGuidance(GamePhase.PhysicalAttack)).toBe(
      'Enemy physical attacks stay sealed until this phase ends.',
    );
  });
});
