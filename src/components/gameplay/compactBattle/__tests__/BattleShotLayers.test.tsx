import { render, screen } from '@testing-library/react';
import React from 'react';

import { GameSide } from '@/types/gameplay';

import { makeToken } from '../../effects/__tests__/effectsToken.test-helpers';
import { DESKTOP_SURFACE } from '../../HexMapDisplay/__tests__/mapViewport.test-helpers';
import { TabletopProjectionContext } from '../../HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { BattleAimLine, BattleShotMarkers } from '../BattleShotLayers';
import { BattleSurface, type IBattleSurface } from '../BattleSurface';

const ally = makeToken('loader', { q: -2, r: -3 });
const enemy = makeToken('enemy', { q: -2, r: -2 }, GameSide.Opponent);
const tokens = [
  ally,
  enemy,
  makeToken('safe', { q: 1, r: 0 }, GameSide.Opponent),
  { ...makeToken('wreck', { q: 2, r: 0 }), isDestroyed: true },
  { ...makeToken('unseen', { q: 3, r: 0 }), fogStatus: 'hidden' as const },
  { ...makeToken('contact', { q: 4, r: 0 }), fogStatus: 'lastKnown' as const },
];
const projection = createTabletopProjection(
  tokens.map((token) => token.position),
  new Map(),
  2,
);

function board(surface: IBattleSurface) {
  return (
    <BattleSurface.Provider value={surface}>
      <TabletopProjectionContext.Provider value={projection}>
        <svg>
          <BattleAimLine />
          <BattleShotMarkers tokens={tokens} mapId="board" />
        </svg>
      </TabletopProjectionContext.Provider>
    </BattleSurface.Provider>
  );
}

it('rings only live, visible units under the strafe, including the player’s own unit', () => {
  const { container } = render(
    board({
      ...DESKTOP_SURFACE,
      strafeTargets: new Set(['loader', 'enemy', 'wreck', 'unseen', 'contact']),
    }),
  );
  const rings = container.querySelectorAll('[data-strafe-target-id]');
  expect(rings).toHaveLength(2);
  for (const token of [ally, enemy]) {
    const ring = container.querySelector(
      `[data-strafe-target-id="${token.unitId}"]`,
    )!;
    expect(ring).toHaveAttribute('pointer-events', 'none');
    expect(ring).toHaveAttribute('aria-hidden', 'true');
    expect(ring).toHaveTextContent(/^$/);
    const { x, y } = projection.center(token.position);
    expect(ring.querySelector('[data-tabletop-upright]')).toHaveAttribute(
      'transform',
      `translate(${x} ${y})`,
    );
    const rim = ring.querySelector('circle');
    expect(rim).toHaveAttribute('stroke', 'var(--tactical-danger)');
    expect(rim).not.toHaveAttribute('stroke-dasharray');
  }
});

it('hides the weapon aim and numbers even when the strafe is empty, then restores them on close', () => {
  const combat = { hex: enemy.position, attackable: true };
  const surface = {
    ...DESKTOP_SURFACE,
    aim: {
      origin: { q: 0, r: 0 },
      intent: { focusedTargetId: 'enemy' },
      combat,
    },
    shooting: {
      choices: new Map([['enemy', { combat }]]),
      targetNumbers: new Map([
        ['enemy', 1],
        ['safe', 2],
      ]),
    },
  } as unknown as IBattleSurface;
  const { container, rerender } = render(board(surface));
  const expectWeaponAim = () => {
    expect(screen.getByTestId('cover-shot-aim-line')).toBeInTheDocument();
    expect(screen.getByTestId('compact-target-reticle')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-split-target]')).toHaveLength(2);
    expect(container.querySelector('[data-strafe-target-id]')).toBeNull();
  };
  expectWeaponAim();
  for (const ids of [['loader'], []]) {
    rerender(board({ ...surface, strafeTargets: new Set(ids) }));
    expect(screen.queryByTestId('cover-shot-aim-line')).toBeNull();
    expect(screen.queryByTestId('compact-target-reticle')).toBeNull();
    expect(screen.queryByTestId('cover-shot-preview')).toBeNull();
    expect(container.querySelectorAll('[data-strafe-target-id]')).toHaveLength(
      ids.length,
    );
  }
  rerender(board(surface));
  expectWeaponAim();
});

it('replaces the wheel’s browsed and eligible rings with the current strafe alone', () => {
  const contacts = new Map([
    ['enemy', { chance: 42 }],
    ['safe', { chance: 80 }],
  ]);
  const surface = {
    ...DESKTOP_SURFACE,
    shooting: { browsedTarget: 'enemy', reach: new Map([['laser', contacts]]) },
  } as unknown as IBattleSurface;
  const { container, rerender } = render(board(surface));
  const browsed = screen
    .getByTestId('eligible-target-enemy')
    .querySelector('circle');
  expect(browsed).toHaveAttribute('stroke', 'var(--tactical-opposing)');
  expect(browsed).not.toHaveAttribute('stroke-dasharray');
  expect(
    screen.getByTestId('eligible-target-safe').querySelector('circle'),
  ).toHaveAttribute('stroke-dasharray', '4 4');
  rerender(board({ ...surface, strafeTargets: new Set(['loader']) }));
  expect(container.querySelectorAll('circle')).toHaveLength(1);
  expect(
    container.querySelector('[data-strafe-target-id="loader"] circle'),
  ).toBeInTheDocument();
});
