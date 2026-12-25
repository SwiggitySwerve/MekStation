import { act, render } from '@testing-library/react';
import React from 'react';

import type { IMechToken, IUnitToken } from '@/types/gameplay';

import { ConcedeButton } from '@/components/gameplay/ConcedeButton';
import { AmmoExplosionAura } from '@/components/gameplay/effects/AmmoExplosionAura';
import { EngineFire } from '@/components/gameplay/effects/EngineFire';
import { HeatGlow } from '@/components/gameplay/effects/HeatGlow';
import { ShutdownOverlay } from '@/components/gameplay/effects/ShutdownOverlay';
import { SmokePuff } from '@/components/gameplay/effects/SmokePuff';
import { MovementTraces } from '@/components/gameplay/turnSequence/MovementTraces';
import { MechToken } from '@/components/gameplay/UnitToken/MechToken';
import { TokenStatusMarkers } from '@/components/gameplay/UnitToken/TokenStatusMarkers';
import { TokenOverlayBadges } from '@/components/gameplay/UnitToken/UnitTokenForType.overlays';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(),
}));
jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const reducedMotion = usePrefersReducedMotion as jest.MockedFunction<
  typeof usePrefersReducedMotion
>;

const token = {
  unitId: 'u1',
  name: 'Unit',
  designation: 'U1',
  side: GameSide.Player,
  unitType: TokenUnitType.Mech,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  isSelected: false,
  isValidTarget: false,
  isDestroyed: false,
  isActiveUnit: true,
  isActiveTarget: true,
} as IUnitToken;

const markers: Readonly<Record<string, React.ReactElement>> = {
  'active unit chevron': <TokenStatusMarkers token={token} />,
  'locked target ring': (
    <MechToken
      token={token as IMechToken}
      eventState={{ destroyed: false } as never}
    />
  ),
  'spotter ring': (
    <TokenOverlayBadges
      unitId="u1"
      isOcclusionHighlighted={false}
      isometricOcclusionReason={undefined}
      isometricVisibilityRule={undefined}
      isometricVisibilityRuleReason={undefined}
      isSpotter
    />
  ),
  'heat glow': <HeatGlow heat={25} />,
  'ammo aura': <AmmoExplosionAura active heat={25} />,
  'shutdown dim': <ShutdownOverlay active />,
  smoke: <SmokePuff unitId="u1" location="center_torso" />,
  fire: <EngineFire unitId="u1" engineCritCount={1} />,
  'pending route': (
    <MovementTraces
      traces={[
        {
          id: 'u1',
          friendly: true,
          jumping: false,
          draft: true,
          mode: MovementType.Walk,
          path: [
            { q: 0, r: 0 },
            { q: 1, r: 0 },
            { q: 1, r: 1 },
          ],
        },
      ]}
    />
  ),
};

/** Elements moved by a class of boardMotion.module.css. */
const moving = (root: ParentNode) =>
  Array.from(root.querySelectorAll('[class]')).filter((node) =>
    /\b(bob|targetPulse|pulse|smokeLow|smokeHigh|fireYellow|fireRed|flow)\b/.test(
      node.getAttribute('class') ?? '',
    ),
  );

describe('idle board motion', () => {
  beforeEach(() => reducedMotion.mockReturnValue(false));

  // An endless SVG animation element runs on the main thread, and every frame
  // of it repaints the whole board.
  it.each(Object.entries(markers))(
    'moves the %s without an endless SVG animation',
    (_name, marker) => {
      const { container } = render(<svg>{marker}</svg>);
      expect(
        container.querySelectorAll('[repeatCount="indefinite"]'),
      ).toHaveLength(0);
      expect(moving(container).length).toBeGreaterThan(0);
    },
  );

  it.each(
    Object.entries(markers).filter(
      ([name]) => !['locked target ring', 'spotter ring'].includes(name),
    ),
  )('holds the %s still under reduced motion', (_name, marker) => {
    reducedMotion.mockReturnValue(true);
    const { container } = render(<svg>{marker}</svg>);
    expect(moving(container)).toHaveLength(0);
  });

  // An SVG element that moves by a transform repaints the whole board in every
  // frame. Unclipped, it also takes the board painted after it into layers.
  // Safari puts HTML inside an SVG at the wrong place, so it keeps the SVG.
  describe.each([
    ['carried by HTML', false, 'foreignObject', HTMLElement],
    ['carried by SVG in Safari', true, 'svg', SVGElement],
  ])('a marker that changes place, %s', (_browser, safari, clip, carrier) => {
    beforeEach(() => {
      if (safari) Object.assign(globalThis, { GestureEvent: class {} });
    });
    afterEach(() => {
      Reflect.deleteProperty(globalThis, 'GestureEvent');
    });

    it.each([
      'active unit chevron',
      'locked target ring',
      'smoke',
      'pending route',
    ])('clips the moving parts of the %s', (name) => {
      const { container } = render(<svg data-board="">{markers[name]}</svg>);
      const parts = moving(container).filter(
        (node) => !/pulse|fire/.test(node.getAttribute('class') ?? ''),
      );
      expect(parts.length).toBeGreaterThan(0);
      for (const part of parts) {
        expect(part).toBeInstanceOf(carrier);
        const box = part.parentElement?.closest(`${clip}, [data-board]`);
        expect(box).not.toHaveAttribute('data-board');
        expect(box).toHaveAttribute('overflow', 'hidden');
      }
    });
  });

  // Pictures and browser settings switch animations off from outside. What is
  // left is the opacity of the element that carries the motion.
  it.each([
    ['moving', false],
    ['held still', true],
  ])('keeps the smoke thin without its animation, %s', (_name, still) => {
    reducedMotion.mockReturnValue(still);
    const { container } = render(<svg>{markers.smoke}</svg>);
    const carriers = Array.from(container.querySelectorAll('circle')).map(
      (circle) => circle.closest<HTMLElement>('[style*="opacity"]'),
    );
    expect(carriers.map((node) => node?.style.opacity)).toEqual([
      '0.58',
      '0.42',
    ]);
    expect(moving(container)).toEqual(still ? [] : carriers);
  });

  it('fades the heat glow by its opacity alone', () => {
    const { container } = render(<svg>{markers['heat glow']}</svg>);
    const faded = Array.from(
      container.querySelectorAll<SVGElement>('[style*="transition"]'),
    ).map((node) => node.style.transition);
    expect(faded.length).toBeGreaterThan(0);
    expect(new Set(faded)).toEqual(new Set(['opacity 300ms ease']));
  });

  it('asks for no animation frames while a battle waits for the player', () => {
    jest.useFakeTimers();
    const frames = jest.spyOn(window, 'requestAnimationFrame');
    try {
      const events: { type: string }[] = [];
      const onNavigate = jest.fn();
      render(
        <ConcedeButton
          interactiveSession={
            {
              isGameOver: () => events.length > 0,
              getSession: () => ({ id: 's1', events }),
              concede: jest.fn(),
            } as never
          }
          sessionId="s1"
          playerSide={GameSide.Player}
          onNavigate={onNavigate}
        />,
      );
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(frames).not.toHaveBeenCalled();
      expect(onNavigate).not.toHaveBeenCalled();

      events.push({ type: 'game_ended' });
      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(onNavigate).toHaveBeenCalledTimes(1);
    } finally {
      frames.mockRestore();
      jest.useRealTimers();
    }
  });
});
