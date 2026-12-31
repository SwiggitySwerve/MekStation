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

it('offers a way back to the current save only after scrolling past it', () => {
  const original = globalThis.IntersectionObserver;
  let observe: ((bottom: number, visible: boolean) => void) | undefined;
  const disconnect = jest.fn();
  globalThis.IntersectionObserver = class {
    constructor(private send: IntersectionObserverCallback) {}
    observe(node: Element) {
      if (!node.querySelector('#campaign-save-status')) return;
      observe = (bottom, isIntersecting) =>
        act(() => {
          this.send(
            [
              {
                target: node,
                boundingClientRect: { bottom },
                rootBounds: { top: 56 },
                isIntersecting,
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
    expect(observe).toBeDefined();
    observe!(1500, false);
    expect(link()).toBeNull();
    observe!(102, true);
    expect(link()).toBeNull();
    observe!(55, false);
    expect(link()).toHaveAccessibleName(
      'Campaign save: Saved. View save details.',
    );
    const heading = screen.getByRole('heading', { name: 'Campaign Saved' });
    expect(link()).toHaveAttribute('href', '#' + heading.id);
    view.rerender(page(true));
    expect(link()).toHaveAccessibleName(
      'Campaign save: Unsaved Changes. View save details.',
    );
    observe!(102, true);
    expect(link()).toBeNull();
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    globalThis.IntersectionObserver = original;
  }
});
