/** A refused action is told on the page it was tried on; the page stays. */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { CampaignCommandBody } from '../campaignPageShell';

const loadStatus = (saveState: 'idle' | 'error') => ({
  saveState,
  errorMessage: saveState === 'error' ? 'The campaign is gone.' : null,
  saveRefusal: null,
  loadCampaign: jest.fn(),
});

it('tells a refused action above the page and closes on request', () => {
  const onClear = jest.fn();
  render(
    <CampaignCommandBody
      campaignId="c1"
      loadStatus={loadStatus('idle')}
      actionError="You cannot pay for this unit."
      onClearActionError={onClear}
    >
      <p>The unit market</p>
    </CampaignCommandBody>,
  );
  expect(screen.getByText('You cannot pay for this unit.')).toBeInTheDocument();
  expect(screen.getByText('The unit market')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClear).toHaveBeenCalledTimes(1);
});

it('shows no page for a campaign that did not load', () => {
  render(
    <CampaignCommandBody campaignId="c1" loadStatus={loadStatus('error')}>
      <p>The unit market</p>
    </CampaignCommandBody>,
  );
  expect(screen.getByText('The campaign is gone.')).toBeInTheDocument();
  expect(screen.queryByText('The unit market')).toBeNull();
});
