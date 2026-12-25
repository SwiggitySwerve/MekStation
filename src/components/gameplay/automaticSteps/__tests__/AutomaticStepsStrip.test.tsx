import { render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import { AutomaticStepsStrip } from '../AutomaticStepsStrip';

describe('AutomaticStepsStrip stop reasons', () => {
  it.each([
    ['Destroyed Heat Jenner: Unit destroyed', 'destroyed'],
    ['Destroyed Heat Jenner: Pilot wounded', 'wound'],
    ['Destroyed Heat Jenner: Left Arm lost', 'destroyed'],
    ['Destroyed Heat Jenner: Enemy revealed', undefined],
  ])('keeps the sentence of "%s" and its name', (reason, icon) => {
    render(
      <AutomaticStepsStrip
        steps={1}
        skipped={[]}
        stoppedBy={[reason]}
        names={{}}
        weaponNames={{}}
        onFolded={jest.fn()}
      />,
    );

    const line = screen.getByRole('listitem');
    expect(line).toHaveTextContent(reason);
    expect(line).toHaveTextContent(/^Destroyed Heat Jenner: /);
    expect(
      line.querySelector('[data-icon-name]')?.getAttribute('data-icon-name'),
    ).toBe(icon);
  });
});
