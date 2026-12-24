import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { axe } from '@/__tests__/helpers/axe';

import { ActionMenu } from '../ActionMenu';

it('has no accessibility problems while open', async () => {
  const { container } = render(
    <ActionMenu
      label="More Actions for Atlas"
      items={[{ label: 'Rename', onSelect: jest.fn() }]}
    />,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(await axe(container)).toHaveNoViolations();
});
