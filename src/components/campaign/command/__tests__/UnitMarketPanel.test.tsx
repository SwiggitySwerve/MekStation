/** The quality letters the Unit Market shows. */
import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  UnitMarketType,
  type IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';

import { UnitMarketPanel } from '../UnitMarketPanel';

const nothing = () => undefined;
const offer = {
  id: 'offer-1',
  unitName: 'Atlas AS7-D',
  marketType: UnitMarketType.OPEN,
  quality: 'A',
  price: 1000,
} as unknown as IUnitMarketOffer;

describe('UnitMarketPanel quality', () => {
  it('turns the letter shown when the campaign reverses quality names', () => {
    const panel = (qualityNamesReversed?: boolean) => (
      <UnitMarketPanel
        offers={[offer]}
        qualityNamesReversed={qualityNamesReversed}
        marketOpen
        balance={5000}
        units={[]}
        sale={null}
        busy={false}
        onBuy={nothing}
        onAskPrice={nothing}
        onSell={nothing}
        onKeep={nothing}
      />
    );
    const { rerender } = render(panel());
    expect(screen.getByText('Quality: A (Worst)')).toBeInTheDocument();
    rerender(panel(true));
    expect(screen.getByText('Quality: F (Worst)')).toBeInTheDocument();
    expect(offer.quality).toBe('A');
  });
});
