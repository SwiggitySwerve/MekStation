import { fireEvent, screen } from '@testing-library/react';

/**
 * Opens Match Details on the battle screen. The game master has a button on
 * the board, everybody else one in the menu.
 */
export function openMatchDetails(): HTMLElement {
  const tools = screen.queryByRole('button', { name: /GM Tools$/ });
  if (!tools) fireEvent.click(screen.getByTestId('compact-menu'));
  fireEvent.click(
    tools ?? screen.getByRole('button', { name: 'Match Details' }),
  );
  return screen.getByTestId('networked-surface-side');
}
