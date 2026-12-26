import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { IForce } from '@/types/force';

import { fakeFolderServer } from '@/components/units/folders/__tests__/folderServer.test-helpers';
import ForceRosterPage from '@/pages/gameplay/forces/index';
import { useForceStore } from '@/stores/useForceStore';
import { ForceStatus, ForceType } from '@/types/force';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const RED_LANCE = {
  id: 'a',
  name: 'Red Lance',
  forceType: ForceType.Lance,
  status: ForceStatus.Active,
  childIds: [],
  assignments: [],
  stats: {
    totalBV: 0,
    totalTonnage: 0,
    assignedPilots: 0,
    assignedUnits: 0,
    emptySlots: 4,
  },
} as unknown as IForce;

/** jsdom cannot navigate; cancel the link's default once React has seen it. */
const stay = (event: Event) => event.preventDefault();

describe('opening a force from the list', () => {
  beforeEach(() => document.addEventListener('click', stay));
  afterEach(() => document.removeEventListener('click', stay));

  it('is a link to the force that the keyboard reaches and opens', async () => {
    const user = userEvent.setup();
    fakeFolderServer([]);
    useForceStore.setState({
      forces: [RED_LANCE],
      selectedForceId: null,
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
    await user.keyboard('{Enter}');
    expect(useForceStore.getState().selectedForceId).toBe('a');
  });
});
