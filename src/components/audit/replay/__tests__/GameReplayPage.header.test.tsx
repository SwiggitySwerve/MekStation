/**
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ReplayProjection } from '../GameReplayPage.types';

import { ReplayBattleRules, ReplayHeader } from '../GameReplayPage.header';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const replay = {
  speed: 1,
  setSpeed: jest.fn(),
  totalEvents: 4,
} as unknown as ReplayProjection;

function renderHeader(
  battleRules?: React.ComponentProps<typeof ReplayBattleRules>['battleRules'],
) {
  return render(
    <>
      <ReplayHeader
        gameId="game-1"
        replaySourceLabel="loaded from match log"
        replay={replay}
        showKeyboardHelp={false}
        onToggleKeyboardHelp={jest.fn()}
      />
      {battleRules && <ReplayBattleRules battleRules={battleRules} />}
    </>,
  );
}

const rulesRegion = () =>
  screen.queryByRole('region', { name: 'Rules used in this battle' });

describe('ReplayHeader battle rules', () => {
  it('adds nothing for a battle outside any campaign', () => {
    renderHeader();
    expect(rulesRegion()).toBeNull();
    expect(screen.queryByText('Rules not recorded')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says rules were not recorded for a historical campaign battle', () => {
    renderHeader({ kind: 'not-recorded' });
    const region = rulesRegion()!;
    expect(within(region).getByText('Rules not recorded')).toBeInTheDocument();
    expect(region).not.toHaveTextContent(/Using defaults|\+1|Replace/);
  });

  it('shows the frozen values read-only, with every rule behind a disclosure', async () => {
    renderHeader({
      kind: 'recorded',
      rules: {
        baseId: 'mekstation',
        baseVersion: 1,
        sourceRevision: 3,
        values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
      },
    });
    const region = rulesRegion()!;
    expect(region).toHaveTextContent('MekStation v1');
    expect(region).toHaveTextContent('1 house rule');
    expect(
      within(region).queryByRole('textbox') ??
        within(region).queryByRole('combobox') ??
        within(region).queryByRole('radio'),
    ).toBeNull();
    const toggle = within(region).getByRole('button', {
      name: 'Show all rules',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('announces an opening it could not read and assumes nothing', () => {
    renderHeader({ kind: 'unreadable' });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/could not be read/);
    expect(screen.queryByText(/Using defaults|Rules not recorded/)).toBeNull();
  });

  it('keeps the existing header controls', () => {
    renderHeader({ kind: 'not-recorded' });
    expect(screen.getByTestId('replay-header')).toBeInTheDocument();
    expect(screen.getByTestId('replay-event-count')).toHaveTextContent(
      '4 events',
    );
    expect(
      screen.getByRole('button', { name: 'Show keyboard shortcuts' }),
    ).toBeInTheDocument();
  });
});
