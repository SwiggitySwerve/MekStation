/**
 * The guest's connection status in the app header, once the shared status has
 * scrolled behind it: the same status as in the panel, and never a save.
 */

import { act, render, screen, within } from '@testing-library/react';
import React from 'react';

import TopBar from '@/components/common/TopBar';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { CampaignCoopRouteSurface } from '../CampaignCoopRouteSurface';
import { guestMirrorSummaryOf } from '../campaignCoopSurfaceHelpers';

const mockRouter = {
  pathname: '/gameplay/campaigns/[id]',
  asPath: '/gameplay/campaigns/patrol',
  events: { on: jest.fn(), off: jest.fn() },
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

/** Moves the status title to where its lower edge is, under a 56 px header. */
let scrollTo: ((bottom: number) => void) | undefined;
const HEIGHT = 24;

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    constructor(private send: IntersectionObserverCallback) {}
    observe(node: Element) {
      if (node.id !== 'campaign-shared-status') return;
      scrollTo = (bottom) =>
        act(() => {
          const top = bottom - HEIGHT;
          const shown = Math.max(0, bottom - Math.max(top, 56));
          this.send(
            [
              {
                target: node,
                boundingClientRect: { top, bottom },
                rootBounds: { top: 56 },
                intersectionRatio: shown / HEIGHT,
                isIntersecting: shown > 0,
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
        });
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});
beforeEach(() => {
  scrollTo = undefined;
});

const mirrorCampaign = {
  balance: 5_000_000,
  salvagePool: 0,
  rosterUnits: {},
} as unknown as Parameters<typeof guestMirrorSummaryOf>[0]['mirrorCampaign'];

/** What the connection and the mirror know, as the connected surface has it. */
type Facts = Partial<Parameters<typeof guestMirrorSummaryOf>[0]>;

function page(facts: Facts, host = false): React.ReactElement {
  return (
    <>
      <TopBar />
      <main>
        <CampaignCoopRouteSurface
          campaign={{
            ...buildPopulatedCampaign(),
            coopSession: host
              ? createHostCoopSession('ROOMAA')
              : createGuestCoopSession('match-1', 'ROOMAA'),
          }}
          routeId="dashboard"
          dashboardMount
          guestMirrorSummary={guestMirrorSummaryOf({
            accessEnded: false,
            mirrorCampaign,
            delivery: 'current',
            gmAway: false,
            hasToken: true,
            ...facts,
          })}
        />
      </main>
    </>
  );
}

const slot = () => document.getElementById('page-status')!;
const link = () => within(slot()).queryByRole('link');

it('shows the status in the header only while the block’s own title is not readable', () => {
  render(page({}));
  expect(link()).toBeNull();
  scrollTo!(300);
  expect(link()).toBeNull();
  // Three quarters of the title are still below the header.
  scrollTo!(74);
  expect(link()).toBeNull();
  scrollTo!(73);
  expect(link()).toHaveTextContent(/^Live with Host$/);
  scrollTo!(300);
  expect(link()).toBeNull();
});

it('leads back to the shared status and offers no save', () => {
  render(page({}));
  scrollTo!(0);
  expect(link()).toHaveAccessibleName(
    'Shared status: Live with Host. View sharing details.',
  );
  // The link lands on a title that says the same as the link.
  const heading = screen.getByRole('heading', { name: 'Live with Host' });
  expect(link()).toHaveAttribute('href', `#${heading.id}`);
  expect(heading).toHaveAttribute('tabindex', '-1');
  expect(slot().innerHTML).not.toMatch(/save|5,000,000|C-bill/i);
  expect(within(slot()).queryByRole('button')).toBeNull();
});

it('says live only once the shared view is applied, in no color of a save', () => {
  const view = render(page({ mirrorCampaign: null }));
  scrollTo!(0);
  const steps: [Facts, string, string][] = [
    [{ mirrorCampaign: null }, 'Loading…', 'text-amber-400'],
    [{ delivery: 'waiting' }, 'Catching Up', 'text-sky-400'],
    [{ delivery: 'current' }, 'Live with Host', 'text-text-theme-secondary'],
    [{ delivery: 'unconfirmed' }, 'May Be Behind', 'text-sky-400'],
    [{ connectionGap: 'reconnecting' }, 'Connection Lost', 'text-amber-400'],
    [{ connectionGap: 'closed' }, 'Not Connected', 'text-red-400'],
    [{ connectionGap: 'signed-out' }, 'Not Connected', 'text-red-400'],
    [{ gmAway: true }, 'Host Away', 'text-amber-400'],
    [{ accessEnded: true }, 'Access Ended', 'text-red-400'],
  ];
  for (const [facts, label, color] of steps) {
    view.rerender(page(facts));
    expect(link()).toHaveTextContent(label);
    expect(link()!.querySelector('svg')).toHaveClass(color);
    expect(slot().children).toHaveLength(1);
    // The host's save mark is green in this place, and says this word.
    expect(slot().innerHTML).not.toMatch(/emerald|up to date/i);
    const title = document.getElementById('campaign-shared-status')!;
    expect(title).toHaveTextContent(label);
    expect(title.querySelector('svg')).toHaveClass(color);
  }
});

it('leaves the header to the save bar for a host', () => {
  render(page({}, true));
  expect(scrollTo).toBeUndefined();
  expect(slot()).toBeEmptyDOMElement();
});
