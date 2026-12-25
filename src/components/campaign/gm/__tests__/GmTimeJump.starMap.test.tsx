/**
 * A time jump needs the star map, which the page fetches when it opens. A game
 * master who presses Preview before it is there sees that it loads, then the
 * preview; one whose fetch failed can try again.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';

import { GmCampaignInterventionControlPlane } from '../GmCampaignInterventionControlPlane';

/** The next fetches of the star map, each ended by the test. */
const mockFetches: { arrive: () => void; fail: () => void }[] = [];
let mockIsLoaded = false;
jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual('@/lib/starmap/starMap');
  return {
    ...actual,
    isStarMapLoaded: () => mockIsLoaded,
    loadStarMap: () =>
      new Promise((resolve, reject) => {
        mockFetches.push({
          arrive: () => {
            void actual.loadStarMap().then((map: unknown) => {
              mockIsLoaded = true;
              resolve(map);
            });
          },
          fail: () => reject(new Error('offline')),
        });
      }),
  };
});

let mockThrows: 'createGmCascadePreview' | 'prepareGmCascadeApproval' | null =
  null;
jest.mock('@/lib/interventions/GmCascadePreviewPipeline', () => {
  const actual = jest.requireActual<Record<string, (args: unknown) => unknown>>(
    '@/lib/interventions/GmCascadePreviewPipeline',
  );
  const orThrow = (name: string) => (args: unknown) => {
    if (mockThrows === name) throw new Error('The ledger is broken.');
    return actual[name]?.(args);
  };
  return {
    ...actual,
    createGmCascadePreview: orThrow('createGmCascadePreview'),
    prepareGmCascadeApproval: orThrow('prepareGmCascadeApproval'),
  };
});

const MISSING = 'gm-ledger-preview-missing';
const EFFECT = 'gm-ledger-preview-time-effect';

function openLedger(): void {
  const campaign = {
    ...createCampaign('Jump Company', 'mercenary'),
    currentDate: new Date('3025-01-20T00:00:00.000Z'),
  };
  useCampaignStore().getState().switchCampaign(campaign);
  render(
    <GmCampaignInterventionControlPlane
      campaign={campaign}
      onApplyCampaignUpdate={() => undefined}
    />,
  );
}

function type(testId: string, value: string): void {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
}

function pressPreview(): void {
  type('gm-ledger-correction-type', 'time');
  type('gm-ledger-days', '3');
  type('gm-ledger-reason', 'Table ruling');
  fireEvent.click(screen.getByTestId('gm-ledger-preview-btn'));
}

/** Ends the newest fetch. */
async function end(how: 'arrive' | 'fail'): Promise<void> {
  await act(async () => {
    mockFetches.at(-1)?.[how]();
    if (how === 'arrive') {
      await jest.requireActual('@/lib/starmap/starMap').loadStarMap();
    }
  });
}

describe('a time jump previewed before the star map is there', () => {
  beforeEach(() => {
    mockFetches.length = 0;
    mockIsLoaded = false;
    mockThrows = null;
    resetCampaignStore();
  });
  afterEach(() => {
    act(() => resetCampaignStore());
  });

  // First in the file: here even the real tables are not loaded.
  it('says that the map loads, then shows the preview', async () => {
    openLedger();
    expect(isStarMapLoaded()).toBe(false);
    pressPreview();
    expect(screen.getByTestId(MISSING)).toHaveTextContent(
      'Loading the star map. The preview follows by itself.',
    );
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeDisabled();

    await end('arrive');
    expect(screen.getByTestId(EFFECT)).toHaveTextContent(
      `${formatCampaignDate('3025-01-20')} → ${formatCampaignDate('3025-01-23')} (3 days)`,
    );
    expect(screen.queryByTestId(MISSING)).toBeNull();
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeEnabled();
  });

  it('says that loading failed, and shows the preview after Try Again', async () => {
    openLedger();
    pressPreview();
    await end('fail');
    expect(screen.getByTestId(MISSING)).toHaveTextContent(
      'The star map could not be loaded, and a time jump needs it.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(screen.getByTestId(MISSING)).toHaveTextContent('Loading');
    await end('arrive');
    expect(screen.getByTestId(EFFECT)).toBeInTheDocument();
  });

  it('fetches again when Preview is pressed after the fetch had failed', async () => {
    openLedger();
    await end('fail');
    expect(screen.queryByTestId(MISSING)).toBeNull();
    pressPreview();
    expect(mockFetches).toHaveLength(2);
    await end('arrive');
    expect(screen.getByTestId(EFFECT)).toBeInTheDocument();
  });

  it('shows no preview of days the game master has changed meanwhile', async () => {
    openLedger();
    pressPreview();
    type('gm-ledger-days', '4');
    expect(screen.queryByTestId(MISSING)).toBeNull();
    await end('arrive');
    expect(screen.queryByTestId(EFFECT)).toBeNull();
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeDisabled();
  });

  it('says why a preview or an approval could not be made', async () => {
    openLedger();
    await end('arrive');
    pressPreview();
    mockThrows = 'prepareGmCascadeApproval';
    await act(async () => {
      fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
    });
    expect(screen.getByTestId('gm-ledger-approval-status')).toHaveTextContent(
      'Approval blocked.',
    );
    expect(screen.getByText(/The ledger is broken\./)).toBeInTheDocument();

    mockThrows = 'createGmCascadePreview';
    fireEvent.click(screen.getByTestId('gm-ledger-preview-btn'));
    expect(screen.getByTestId(MISSING)).toHaveTextContent(
      'The preview could not be made: The ledger is broken.',
    );
    expect(screen.queryByTestId(EFFECT)).toBeNull();
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeDisabled();
  });
});
