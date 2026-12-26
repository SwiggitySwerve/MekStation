import { render, screen } from '@testing-library/react';

import { ShockSigns } from '../ShockSigns';

it('shows each effect as an icon with the turns it has left', () => {
  render(
    <ShockSigns
      unit={{
        shock: {
          shutdownTurns: 2,
          interferenceTurns: 3,
          penalty: 2,
          heat: true,
          feedbackTurns: 1,
        },
      }}
    />,
  );
  const signs = screen.getAllByRole('img');
  expect(
    signs.map((sign) => [
      sign.querySelector('[data-icon-name]')?.getAttribute('data-icon-name'),
      sign.textContent,
      sign.getAttribute('aria-label'),
    ]),
  ).toEqual([
    ['power', '2', 'Shut down by a taser, 2 turns left'],
    [
      'shock',
      '3',
      'Systems disrupted: +2 to hit and on piloting rolls, +5 heat a turn, 3 turns left',
    ],
    ['shock', '1', 'Taser feedback: +1 to hit, 1 turn left'],
  ]);
});

it('shows nothing on a unit without a shock', () => {
  const { container } = render(<ShockSigns unit={{}} />);
  expect(container).toBeEmptyDOMElement();
});
