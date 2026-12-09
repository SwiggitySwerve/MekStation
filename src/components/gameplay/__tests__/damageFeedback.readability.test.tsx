import { act, render } from '@testing-library/react';
import React from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import { CritHitOverlay } from '@/components/gameplay/CritHitOverlay';
import { DamageFloater } from '@/components/gameplay/DamageFloater';
import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { UnitTokenForType } from '@/components/gameplay/UnitToken/UnitTokenForType';
import { projectEvents } from '@/components/gameplay/UnitToken/UnitTokenForType.projectors';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(),
}));

const mockReducedMotion = usePrefersReducedMotion as jest.MockedFunction<
  typeof usePrefersReducedMotion
>;

function inSvg(ui: React.ReactElement) {
  return render(<svg>{ui}</svg>).container;
}

describe('damageLocationShortLabel', () => {
  it.each([
    ['center_torso', 'CT'],
    ['centerTorso', 'CT'],
    ['CT', 'CT'],
    ['left_arm', 'LA'],
    ['head', 'HD'],
    ['center_torso_rear', 'CTR'],
    ['LTR', 'LTR'],
    ['front_left_leg', 'FLL'],
  ])('labels %s as %s', (location, label) => {
    expect(damageLocationShortLabel(location)).toBe(label);
  });

  it('leaves non-mech locations unlabelled instead of guessing CT', () => {
    expect(damageLocationShortLabel('turret')).toBeNull();
    expect(damageLocationShortLabel('nose')).toBeNull();
    expect(damageLocationShortLabel(undefined)).toBeNull();
  });
});

describe('damage floater readability', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReducedMotion.mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('projects the hit location onto the floater entry', () => {
    const events = [
      {
        id: 'd1',
        sequence: 1,
        type: GameEventType.DamageApplied,
        payload: {
          unitId: 'u1',
          location: 'left_torso',
          damage: 5,
          armorRemaining: 3,
          structureRemaining: 8,
          locationDestroyed: false,
        },
      },
    ] as unknown as IGameEvent[];
    expect(projectEvents('u1', events).damageEntries).toEqual([
      { id: 'd1', amount: 5, variant: 'armor', location: 'LT' },
    ]);
  });

  it('drops the hit location when the viewer cannot see the unit', () => {
    const events = [
      {
        id: 'd1',
        sequence: 1,
        type: GameEventType.DamageApplied,
        payload: { unitId: 'u1', location: 'left_torso', damage: 5 },
      },
    ] as unknown as IGameEvent[];
    expect(
      projectEvents('u1', events, { revealHitLocations: false }).damageEntries,
    ).toEqual([{ id: 'd1', amount: 5, variant: 'armor' }]);
  });

  it.each([
    [undefined, '-5 CT'],
    ['visible', '-5 CT'],
    ['lastKnown', '-5'],
    ['hidden', '-5'],
  ] as const)(
    'a %s mech token floats %s for damage it takes',
    (fogStatus, text) => {
      const token = {
        unitId: 'enemy-1',
        name: 'Enemy',
        side: GameSide.Opponent,
        position: { q: 2, r: 0 },
        lastKnownPosition: { q: 1, r: 0 },
        facing: Facing.North,
        isSelected: false,
        isValidTarget: false,
        isDestroyed: false,
        designation: 'ENM-1',
        unitType: TokenUnitType.Mech,
        fogStatus,
      } as IUnitToken;
      const events = [
        {
          id: 'fall-1',
          gameId: 'game',
          sequence: 1,
          timestamp: '2026-12-09T00:00:01.000Z',
          type: GameEventType.DamageApplied,
          turn: 1,
          phase: GamePhase.Movement,
          payload: { unitId: 'enemy-1', location: 'center_torso', damage: 5 },
        },
      ] as unknown as IGameEvent[];
      const container = inSvg(
        <UnitTokenForType token={token} onClick={jest.fn()} events={events} />,
      );
      act(() => {
        jest.advanceTimersByTime(0);
      });
      const entry = container.querySelector(
        '[data-testid="damage-floater-entry"]',
      );
      expect(entry?.textContent).toBe(text);
      if (text === '-5') expect(entry).not.toHaveAttribute('data-location');
    },
  );

  it('shows how much and where, rising and fading', () => {
    const container = inSvg(
      <DamageFloater entries={[{ id: 'd1', amount: 5, location: 'CT' }]} />,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const entry = container.querySelector(
      '[data-testid="damage-floater-entry"]',
    );
    expect(entry).toHaveTextContent('-5 CT');
    expect(entry).toHaveAttribute('data-location', 'CT');
    expect(entry?.querySelectorAll('animate')).toHaveLength(2);
  });

  it('keeps the bare number when there is no mech location', () => {
    const container = inSvg(
      <DamageFloater entries={[{ id: 'd1', amount: 7 }]} />,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    expect(
      container.querySelector('[data-testid="damage-floater-entry"] text')
        ?.textContent,
    ).toBe('-7');
  });

  it('under reduced motion shows the number statically for its dwell', () => {
    mockReducedMotion.mockReturnValue(true);
    const container = inSvg(
      <DamageFloater entries={[{ id: 'd1', amount: 5, location: 'RA' }]} />,
    );
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const entry = container.querySelector(
      '[data-testid="damage-floater-entry"]',
    );
    expect(entry).toHaveTextContent('-5 RA');
    expect(entry).toHaveAttribute('data-reduced-motion', 'true');
    expect(entry?.querySelectorAll('animate')).toHaveLength(0);

    act(() => {
      jest.advanceTimersByTime(1200);
    });
    expect(
      container.querySelector('[data-testid="damage-floater-entry"]'),
    ).toBeNull();
  });
});

describe('crit burst under reduced motion', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('animates expanding rings when motion is allowed', () => {
    mockReducedMotion.mockReturnValue(false);
    const container = inSvg(<CritHitOverlay critCount={1} />);
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const burst = container.querySelector('[data-testid="crit-hit-burst"]');
    expect(burst?.querySelectorAll('circle')).toHaveLength(2);
    expect(burst?.querySelectorAll('animate').length).toBeGreaterThan(0);
  });

  it('shows only the static warning glyph under reduced motion', () => {
    mockReducedMotion.mockReturnValue(true);
    const container = inSvg(<CritHitOverlay critCount={1} />);
    act(() => {
      jest.advanceTimersByTime(0);
    });
    const burst = container.querySelector('[data-testid="crit-hit-burst"]');
    expect(burst?.querySelectorAll('circle')).toHaveLength(0);
    expect(burst?.querySelectorAll('animate')).toHaveLength(0);
    expect(
      burst?.querySelector('[data-testid="crit-hit-glyph"]'),
    ).toHaveTextContent('⚠');
  });
});
