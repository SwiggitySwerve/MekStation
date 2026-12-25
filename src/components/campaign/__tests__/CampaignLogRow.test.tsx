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

it('keeps the names around a hidden word apart', () => {
  const { container } = render(
    <CampaignLogRow
      entry={{
        category: 'personnel',
        message: 'Rook is now a veteran and gained Dodge',
      }}
    />,
  );
  const shown = container.cloneNode(true) as HTMLElement;
  shown.querySelectorAll('.sr-only').forEach((word) => word.remove());
  expect(shown).toHaveTextContent(/^Rook Dodge$/);
});
