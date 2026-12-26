/** How an order stands shows as an icon; the part's name stays text. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import {
  type AcquisitionStatus,
  AvailabilityRating,
} from '@/types/campaign/acquisition/acquisitionTypes';

import { AcquisitionRequestRow } from '../AcquisitionRows';

it.each<[AcquisitionStatus, string, string]>([
  ['pending', 'ordered', 'pending'],
  ['rolling', 'roll', 'rolling'],
  ['in_transit', 'travel', 'in transit'],
  ['delivered', 'inbox', 'delivered'],
  ['failed', 'close', 'failed'],
])('%s', (status, icon, word) => {
  render(
    <AcquisitionRequestRow
      request={{
        id: 'one',
        partId: 'part',
        partName: 'Delivered Failed',
        quantity: 1,
        availability: AvailabilityRating.C,
        isConsumable: false,
        status,
        attempts: 0,
      }}
      refundOf={(paid) => paid}
      onRemove={() => {}}
    />,
  );
  const badge = screen.getByTestId('acquisition-status-one');
  expect(badge).toHaveTextContent(word);
  expect(badge.querySelector(`[data-icon-name="${icon}"]`)).not.toBeNull();
  expect(
    screen.getByRole('heading', { name: 'Delivered Failed' }),
  ).toBeVisible();
});
