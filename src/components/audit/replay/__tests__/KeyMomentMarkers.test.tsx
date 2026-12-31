import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import {
  makeEvent,
  makeStandardGameCreatedEvent,
} from '@/hooks/replay/__tests__/useHexMapStateFromEvents.test-helpers';
import { GameEventType } from '@/types/gameplay';

import { KeyMomentMarkers } from '../KeyMomentMarkers';

it.each([
  [GameEventType.UnitDestroyed, /text-red-/],
  [GameEventType.CriticalHit, /text-orange-/],
  [GameEventType.CriticalHitResolved, /text-orange-/],
  [GameEventType.AmmoExplosion, /text-purple-/],
  [GameEventType.PilotHit, /text-yellow-/],
  [GameEventType.UnitFell, /text-tactical-text-muted/],
])('marks %s in its own colour at its place', (type, colour) => {
  render(
    <KeyMomentMarkers
      events={[
        makeStandardGameCreatedEvent(),
        makeEvent({ id: 'moment', sequence: 50, turn: 1, type, payload: {} }),
      ]}
      minSequence={0}
      maxSequence={200}
    />,
  );
  const mark = screen.getByTestId('key-moment-marker-moment');
  expect(mark).toHaveStyle({ left: '25%' });
  expect(mark.className).toMatch(colour);
});
