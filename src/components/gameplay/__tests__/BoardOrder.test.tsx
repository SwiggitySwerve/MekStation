import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { BoardOrder } from '../BoardOrder';
import { BattleDialog } from '../compactBattle/BattleWindow';

it('hides only the open order and returns focus to its board button on cancel', () => {
  render(
    <>
      {['Strafe', 'Drop Bombs'].map((label) => (
        <BoardOrder
          key={label}
          id={label}
          label={label}
          disabled={false}
          dialog={(close) => (
            <BattleDialog label={label} onCancel={close}>
              <button type="button" onClick={close}>
                Cancel
              </button>
            </BattleDialog>
          )}
        />
      ))}
    </>,
  );
  const trigger = screen.getByRole('button', { name: 'Strafe' });
  expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  trigger.focus();
  fireEvent.click(trigger);
  expect(screen.getByRole('dialog', { name: 'Strafe' })).toBeVisible();
  expect(trigger).toBeInTheDocument();
  expect(trigger).not.toBeVisible();
  expect(screen.getByRole('button', { name: 'Drop Bombs' })).toBeVisible();

  const cancel = screen.getByRole('button', { name: 'Cancel' });
  cancel.focus();
  // A browser refuses to focus a button that is still hidden during cleanup.
  const onReturn = jest.fn(() => getComputedStyle(trigger).visibility);
  trigger.addEventListener('focus', onReturn);
  fireEvent.click(cancel);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toBeVisible();
  expect(onReturn).toHaveReturnedWith('visible');
  expect(trigger).toHaveFocus();
});
