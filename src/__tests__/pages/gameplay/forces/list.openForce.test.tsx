import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { fakeFolderServer } from '@/components/units/folders/__tests__/folderServer.test-helpers';
import ForceRosterPage from '@/pages/gameplay/forces/index';
import { useForceStore } from '@/stores/useForceStore';

import { force } from './list.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

/** jsdom cannot navigate; cancel the link's default once React has seen it. */
const stay = (event: Event) => event.preventDefault();

describe('opening a force from the list', () => {
  beforeEach(() => document.addEventListener('click', stay));
  afterEach(() => document.removeEventListener('click', stay));

  it('is a link to the force that the keyboard reaches and opens', async () => {
    const user = userEvent.setup();
    fakeFolderServer([]);
    useForceStore.setState({
      forces: [force('a', 'Red Lance')],
      isLoading: false,
      error: null,
      searchQuery: '',
      loadForces: () => Promise.resolve(),
    });
    render(<ForceRosterPage />);
    // The first render of the page takes over a second on a busy machine.
    await screen.findByRole(
      'button',
      { name: 'New Folder' },
      { timeout: 4000 },
    );

    const link = screen.getByRole('link', { name: 'Red Lance, Lance, Active' });
    expect(link.getAttribute('href')).toBe('/gameplay/forces/a');
    // Its own control, not wrapped around or inside another one.
    expect(link.querySelector('a, button, input')).toBeNull();
    expect(link.parentElement?.closest('a, button')).toBeNull();

    for (let i = 0; i < 40 && document.activeElement !== link; i += 1) {
      await user.tab();
    }
    expect(document.activeElement).toBe(link);
    const opened = jest.fn();
    link.addEventListener('click', opened);
    await user.keyboard('{Enter}');
    expect(opened).toHaveBeenCalledTimes(1);
  });
});
