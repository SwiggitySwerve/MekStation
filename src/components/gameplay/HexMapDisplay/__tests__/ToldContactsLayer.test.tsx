/** The map marks a place only the game master told the player of. */
import { render, screen } from '@testing-library/react';

import type { IFogContact } from '@/types/gameplay/FogView';

import { ToldContactsLayer } from '../ToldContactsLayer';

const contact = (q: number, rest: Partial<IFogContact> = {}): IFogContact => ({
  detail: 'contact',
  seen: false,
  turn: 3,
  told: true,
  lastKnown: { position: { q, r: -2 }, facing: 0 },
  ...rest,
});

const draw = (contacts: Readonly<Record<string, IFogContact>>) =>
  render(
    <svg>
      <ToldContactsLayer
        fogView={{ contacts, activeSide: null, activeUnitId: null }}
      />
    </svg>,
  );

it('marks the hex the game master showed, with the round', () => {
  draw({ told: contact(1), found: contact(2, { told: undefined }) });
  const mark = screen.getByRole('img', {
    name: 'Shown by the game master in round 3: hex 1, -2',
  });
  expect(mark.querySelector('[data-icon-name="eye"]')).not.toBeNull();
  expect(screen.getAllByRole('img')).toHaveLength(1);
});

it('draws nothing without a place, or in a battle that hides nothing', () => {
  draw({ gone: contact(1, { lastKnown: undefined }) });
  expect(screen.queryByTestId('told-contacts-layer')).toBeNull();
  render(
    <svg>
      <ToldContactsLayer fogView={undefined} />
    </svg>,
  );
  expect(screen.queryByTestId('told-contacts-layer')).toBeNull();
});
