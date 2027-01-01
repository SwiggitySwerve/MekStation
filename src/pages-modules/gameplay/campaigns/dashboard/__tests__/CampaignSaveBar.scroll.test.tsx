import { act, render, screen, within } from '@testing-library/react';
import React from 'react';

import { describeSaveState } from '@/components/campaign/campaignSaveStatus';
import TopBar from '@/components/common/TopBar';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { CampaignSaveBar } from '../CampaignSaveBar';

const mockRouter = {
  pathname: '/gameplay/campaigns/[id]',
  asPath: '/gameplay/campaigns/patrol',
  events: { on: jest.fn(), off: jest.fn() },
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

it('offers a way back as soon as the save heading scrolls out, even with the rest of the card in view', () => {
  const original = globalThis.IntersectionObserver;
  let observe: ((bottom: number) => void) | undefined;
  let threshold: IntersectionObserverInit['threshold'];
  const disconnect = jest.fn();
  globalThis.IntersectionObserver = class {
    constructor(
      private send: IntersectionObserverCallback,
      private options?: IntersectionObserverInit,
    ) {}
    observe(node: Element) {
      if (!node.matches('h2#campaign-save-status')) return;
      threshold = this.options?.threshold;
      // A 24 px heading in a 900 px window whose top 56 px are the bar.
      observe = (bottom) =>
        act(() => {
          const top = bottom - 24;
          const shown = Math.min(bottom, 900) - Math.max(top, 56);
          this.send(
            [
              {
                target: node,
                boundingClientRect: { top, bottom },
                rootBounds: { top: 56 },
                intersectionRatio: Math.max(0, shown) / 24,
                isIntersecting: shown >= 0,
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
        });
    }
    unobserve() {}
    disconnect = disconnect;
  } as unknown as typeof IntersectionObserver;
  try {
    const page = (dirty: boolean) => (
      <>
        <TopBar />
        <main>
          <CampaignSaveBar
            status={describeSaveState({
              ...useCampaignPersistenceStore.getState(),
              saveState: 'saved',
              dirty,
            })}
            layout="single"
          />
        </main>
      </>
    );
    const view = render(page(false));
    const header = within(screen.getByTestId('app-top-bar'));
    const link = () => header.queryByRole('link', { name: /Campaign save:/ });
    expect(link()).toBeNull();
    const slot = document.getElementById('page-status')!;
    expect(slot).not.toBeEmptyDOMElement();
    expect(observe).toBeDefined();
    // The browser reports the crossing that the bar decides on.
    expect(threshold).toBe(0.75);
    observe!(1500);
    expect(link()).toBeNull();
    // Cut by the lower edge of the window, not by the bar.
    observe!(910);
    expect(link()).toBeNull();
    observe!(102);
    expect(link()).toBeNull();
    // Three quarters of the heading still show at 74 px.
    observe!(74);
    expect(link()).toBeNull();
    observe!(73);
    expect(link()).not.toBeNull();
    observe!(80);
    expect(link()).toBeNull();
    // A short page ends with one empty pixel of the heading below the bar.
    observe!(57);
    expect(link()).toHaveAccessibleName(
      'Campaign save: Saved. View save details.',
    );
    expect(slot).toContainElement(link());
    const heading = screen.getByRole('heading', { name: 'Campaign Saved' });
    expect(link()).toHaveAttribute('href', '#' + heading.id);
    view.rerender(page(true));
    expect(link()).toHaveTextContent(/^Unsaved View Details$/);
    expect(within(slot).getByText('Unsaved').closest('.underline')).toBeNull();
    expect(within(slot).getByText('View Details')).toHaveClass('underline');
    expect(link()).toHaveAttribute('href', '#' + heading.id);
    expect(within(slot).queryByRole('button')).toBeNull();
    expect(link()).toHaveAccessibleName(
      'Campaign save: Unsaved Changes. View save details.',
    );
    observe!(80);
    expect(link()).toBeNull();
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    globalThis.IntersectionObserver = original;
  }
});
