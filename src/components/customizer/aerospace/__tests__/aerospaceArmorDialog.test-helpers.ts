import { fireEvent, screen, within } from '@testing-library/react';

/** Clicks the armor tab's Auto-Allocate and returns the dialog it opens. */
export function requestAutoAllocate() {
  fireEvent.click(screen.getByTestId('aerospace-armor-auto-allocate'));
  return screen.getByRole('dialog', { name: 'Auto-allocate armor?' });
}

export function confirmAutoAllocate() {
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Auto-Allocate',
    }),
  );
}

/** The strip's Weight cell as "used / design". */
export function weightText() {
  const root = screen.getByText('Weight', { selector: 'span' })
    .parentElement as HTMLElement;
  return `${root.children[1].textContent} ${root.children[2].textContent}`;
}
