/**
 * A battle can end while the page is scrolled down to the orders. The review
 * then opens with its outcome and apply action at the top of the scrolling
 * page and the heading focused, once; later scrubbing, data refreshes and
 * applying leave the reader's scroll position and focus alone.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';

import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { playCampaignBattle } from '@/lib/campaign/battle/campaignAutomation';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import {
  SoloBattleReview,
  type ISoloBattleReviewProps,
} from '../SoloBattleReview';

const battle = playCampaignBattle(open());
const finished = soloPlayerView(battle).session;
const session = {
  ...finished,
  events: [battle.session.events[0], ...finished.events.slice(1)],
};
const report = derivePostBattleReport(finished);
const receipt: SoloSettlementReceipt = {
  campaignId: 'company-A',
  matchId: report.matchId,
  appliedAt: '2026-12-14T09:30:00.000Z',
  result: 'victory',
  payment: 1250000,
  salvageValue: 340000,
  repairTickets: 3,
  pilotIds: [],
  unitIds: [],
};

/** A scrolling main element already scrolled down to the orders. */
function scrolledMain(top: number): HTMLElement {
  const main = document.createElement('main');
  main.style.overflowY = 'auto';
  let scrollTop = top;
  Object.defineProperty(main, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value;
    },
  });
  const content = document.createElement('div');
  main.appendChild(content);
  document.body.appendChild(main);
  return content;
}

function props(
  overrides: Partial<ISoloBattleReviewProps> = {},
): ISoloBattleReviewProps {
  return {
    session,
    report,
    busy: false,
    onApply: jest.fn(),
    onReturn: jest.fn(),
    ...overrides,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('SoloBattleReview arrival', () => {
  it('scrolls the page container to the outcome and focuses the review heading on first arrival', () => {
    const container = scrolledMain(900);
    render(<SoloBattleReview {...props()} />, { container });
    expect(container.parentElement!.scrollTop).toBe(0);
    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Battle complete',
    });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(
      screen.getByRole('button', { name: 'Apply battle result' }),
    ).toBeVisible();
  });

  it('leaves scroll and focus alone while scrubbing, refreshing and applying', () => {
    const container = scrolledMain(900);
    const view = render(<SoloBattleReview {...props()} />, { container });
    const main = container.parentElement!;
    main.scrollTop = 1400;
    const next = screen.getByRole('button', { name: 'Next event' });
    next.focus();
    fireEvent.click(next);
    view.rerender(
      <SoloBattleReview
        {...props({ session: { ...session }, report: { ...report } })}
      />,
    );
    view.rerender(<SoloBattleReview {...props({ busy: true })} />);
    view.rerender(<SoloBattleReview {...props({ receipt })} />);
    expect(main.scrollTop).toBe(1400);
    expect(next).toHaveFocus();
  });
});
