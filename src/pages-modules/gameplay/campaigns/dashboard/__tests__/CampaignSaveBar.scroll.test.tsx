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
  let observe: ((bottom: number, visible: boolean) => void) | undefined;
  const disconnect = jest.fn();
  globalThis.IntersectionObserver = class {
    constructor(private send: IntersectionObserverCallback) {}
    observe(node: Element) {
      if (!node.matches('h2#campaign-save-status')) return;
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
    const slot = document.getElementById('page-status')!;
    expect(slot).not.toBeEmptyDOMElement();
    expect(observe).toBeDefined();
    observe!(1500, false);
    expect(link()).toBeNull();
    observe!(102, true);
    expect(link()).toBeNull();
    observe!(55, false);
    expect(link()).toHaveAccessibleName(
      'Campaign save: Saved. View save details.',
    );
    expect(slot).toContainElement(link());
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
