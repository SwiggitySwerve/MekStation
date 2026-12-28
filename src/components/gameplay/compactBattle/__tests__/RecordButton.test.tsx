/** The record button is one picture, beside the unit and in the team list. */
import { fireEvent, render, screen } from '@testing-library/react';

import { RecordButton } from '../RecordButton';

it('looks the same beside the unit and in the team list, and opens the record', () => {
  const open = jest.fn();
  render(
    <>
      <RecordButton unitName="Atlas AS7-D" open={{ onClick: open }} />
      <RecordButton unitName="Atlas AS7-D" open={{ onClick: open }} />
    </>,
  );
  const [beside, listed] = screen.getAllByRole('button', {
    name: 'Inspect Atlas AS7-D',
  });
  expect(listed.outerHTML).toBe(beside.outerHTML);
  expect(listed.querySelector('[data-icon-name="notebook"]')).not.toBeNull();
  expect(listed).toHaveTextContent('');
  expect(listed.title).toBe('Inspect Atlas AS7-D');
  fireEvent.click(listed);
  expect(open).toHaveBeenCalledTimes(1);
});
