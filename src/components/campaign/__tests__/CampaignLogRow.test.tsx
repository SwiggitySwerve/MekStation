/** What a log line says after its icon starts like a sentence. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { CampaignLogRow } from '../CampaignLogRow';

it('starts with a capital when the icon says the first word', () => {
  render(
    <CampaignLogRow
      entry={{
        category: 'finances',
        message: 'Contract fulfilled: hold the line',
      }}
    />,
  );
  expect(screen.getByText('Fulfilled: hold the line')).toBeVisible();
  expect(screen.getByText('Contract')).toHaveClass('sr-only');
});
