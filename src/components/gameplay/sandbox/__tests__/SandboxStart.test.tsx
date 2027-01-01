import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React, { createRef } from 'react';

import { SandboxStart } from '../SandboxStart';

function Menu({ id }: { readonly id: string }) {
  const menu = createRef<HTMLButtonElement>();
  return (
    <>
      <button ref={menu} type="button">
        Battle menu
      </button>
      <SandboxStart sessionId={id} menu={menu} />
    </>
  );
}
const button = () => screen.getByRole('button', { name: 'Battle menu' });

it('puts the focus on the menu button and says a new battle began', () => {
  render(<Menu id="sandbox" />);
  expect(button()).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('New battle.');
});

it('leaves every other battle alone', () => {
  render(<Menu id="other" />);
  expect(button()).not.toHaveFocus();
  expect(screen.queryByRole('status')).toBeNull();
});
