import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import {
  GameEventType,
  makeEvent,
  makeToken,
} from '../../UnitToken/__tests__/UnitTokenForType.test-helpers';
import { UnitTokensLayer } from '../HexMapDisplay.layers';

it('clears order and thermal rings at the result while keeping facing, wrecks and inspection', () => {
  const inspect = jest.fn();
  const tokens = [
    makeToken({ unitId: 'actor', isSelected: true }),
    makeToken({ unitId: 'target', isActiveTarget: true }),
    makeToken({ unitId: 'other', isSecondaryTarget: true }),
    makeToken({ unitId: 'wreck', isDestroyed: true }),
  ];
  const events = ['actor', 'wreck'].map((unitId, i) =>
    makeEvent(
      GameEventType.HeatGenerated,
      {
        unitId,
        amount: 10,
        source: 'firing',
        previousTotal: 9,
        newTotal: 19,
        ammoExplosionRisk: true,
      },
      i + 1,
    ),
  );
  const board = (finished: boolean) => (
    <BattleSurface.Provider
      value={{ finished: finished ? {} : undefined } as IBattleSurface}
    >
      <svg>
        <UnitTokensLayer
          orderedTokens={tokens}
          tokens={tokens}
          events={events}
          movementAnimationsByUnit={new Map()}
          onTokenClick={inspect}
          onTokenDoubleClick={jest.fn()}
          isIsometricView={false}
          isometricOcclusionUnitIds={new Set()}
          combatProjectionValidTargetUnitIds={new Set(['other'])}
        />
      </svg>
    </BattleSurface.Provider>
  );
  const rings = [
    'mech-sprite-selection-ring',
    'unit-active-target-pulse',
    'unit-secondary-target-ring',
    'unit-valid-target-ring',
    'heat-glow',
    'ammo-explosion-aura',
  ];
  const view = render(board(false));
  for (const ring of rings)
    expect(screen.getAllByTestId(ring).length).toBeGreaterThan(0);
  view.rerender(board(true));
  for (const ring of rings)
    expect(screen.queryAllByTestId(ring)).toHaveLength(0);
  expect(screen.getAllByTestId('front-marker')).toHaveLength(3);
  expect(screen.getByTestId('unit-destroyed-overlay')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('unit-token-actor'));
  expect(inspect).toHaveBeenCalledWith('actor');
});
