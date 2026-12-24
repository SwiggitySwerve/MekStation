import { fireEvent, render, screen } from '@testing-library/react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  MarketExperienceLevel,
  type IPersonnelMarketOffer,
} from '@/types/campaign/markets/marketTypes';

import { SoloHiringPanel } from '../SoloHiringPanel';

const offer: IPersonnelMarketOffer = {
  id: 'offer-mw',
  name: 'Kai Ward',
  role: CampaignPersonnelRole.PILOT,
  experienceLevel: MarketExperienceLevel.VETERAN,
  skills: { gunnery: 3, piloting: 4 },
  hireCost: 100_000,
  expirationDate: '3025-03-01',
};

function show(hiring?: readonly IPersonnelMarketOffer[], busy = false) {
  const onHire = jest.fn();
  const { container } = render(
    <SoloHiringPanel
      desk={{ hiring } as ISoloOperationDesk}
      busy={busy}
      onHire={onHire}
    />,
  );
  const summary = container.querySelector('summary, button[aria-expanded]');
  if (summary) fireEvent.click(summary);
  return { container, onHire };
}

it('sends the id of the chosen offer and nothing else', () => {
  const { onHire } = show([offer]);
  fireEvent.click(screen.getByText('Hire'));
  expect(onHire.mock.calls).toEqual([['offer-mw']]);
});

it('takes no second order while the first is under way', () => {
  const { onHire } = show([offer], true);
  fireEvent.click(screen.getByText('Hire'));
  expect(onHire).not.toHaveBeenCalled();
});

it('says that the market is empty, and is absent during a deployment', () => {
  show([]);
  screen.getByText('Nobody is looking for work today.');
  expect(show(undefined).container.childElementCount).toBe(0);
});
