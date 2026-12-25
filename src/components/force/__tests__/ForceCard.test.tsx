import { render, screen } from '@testing-library/react';
import React from 'react';

import { ForceCard } from '@/components/force/ForceCard';
import { calculateStats } from '@/services/forces/ForceRepository.helpers';
import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IForce,
} from '@/types/force';

it('counts a slot as ready only when it has both a pilot and a unit', () => {
  const assignments = [
    { pilotId: 'pilot-a', unitId: null },
    { pilotId: null, unitId: 'unit-b' },
  ].map((filled, index) => ({
    ...filled,
    id: String(index),
    slot: index + 1,
    position: ForcePosition.Member,
  }));
  const force: IForce = {
    id: 'split',
    name: 'Split Lance',
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments,
    stats: calculateStats(assignments),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  render(<ForceCard force={force} />);

  expect(screen.getByText('0 of 2 slots ready')).toBeInTheDocument();
});
