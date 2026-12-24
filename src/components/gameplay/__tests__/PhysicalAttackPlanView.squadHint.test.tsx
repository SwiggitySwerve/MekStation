/**
 * The "move into its hex first" hint belongs to a squad with no target in its
 * own hex.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { PhysicalAttackPlanView } from '../PhysicalAttackPlanView';

const view = (targetQ: number) => (
  <PhysicalAttackPlanView
    isSquad
    attackerPosition={{ q: 0, r: 0 }}
    meleeTargets={[
      {
        id: 'mech',
        carrierUnitId: 'mech',
        name: 'Awesome AWS-8Q',
        position: { q: targetQ, r: 0 },
      },
    ]}
    onSelectTarget={jest.fn()}
    hasTarget={false}
    options={[]}
    onRowHover={jest.fn()}
    onRowLeave={jest.fn()}
    onDeclare={jest.fn()}
    onPreview={jest.fn()}
    previewedOption={null}
    preview={null}
    previewId="preview"
  />
);

it('tells a squad to move in only while no target shares its hex', () => {
  const { rerender } = render(view(1));
  expect(screen.getByText(/Move into its hex first/)).toBeInTheDocument();
  rerender(view(0));
  expect(screen.queryByText(/Move into its hex first/)).toBeNull();
});
