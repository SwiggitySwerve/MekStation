/**
 * Presentational contract for the authority strip and the player-safe result
 * feed: plain-language role and path labels over raw contract tokens (which
 * stay on data attributes), and a bounded feed.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ICommandAuthorityProjection } from '@/types/command-screen';
import type { IPlayerCommandResult } from '@/types/command-screen/CommandScreenTypes';

import {
  MatchGmTools,
  MAX_VISIBLE_COMMAND_RESULTS,
  NetworkedAuthorityStrip,
  NetworkedCommandResultFeed,
} from '../NetworkedGameSurface.panels';

function projection(
  overrides: Partial<ICommandAuthorityProjection> = {},
): ICommandAuthorityProjection {
  return {
    screenId: 'networked-tactical',
    domain: 'multiplayer',
    viewerRole: 'guest-player',
    authority: 'player',
    commandPath: 'host-validated-intent',
    enabledControls: ['send-intent', 'view-public-result'],
    hiddenControls: ['approve'],
    canViewPrivateGmMetadata: false,
    publicResultOnly: true,
    summary: 'Guest validated intent path',
    details: [],
    ...overrides,
  };
}

function result(index: number, status: IPlayerCommandResult['status']) {
  return {
    publicSummary: `Result ${index}`,
    result: {
      commandId: `cmd-${index}`,
      domain: 'multiplayer',
      status,
      subjectRefs: [],
      publicEffect: { summary: `Result ${index}` },
      diagnosticEvent: 'command-committed',
      committedAt: '2026-12-16T00:00:00.000Z',
    } as unknown as IPlayerCommandResult,
  };
}

it('shows the heading of the GM actions at every width', () => {
  render(
    <MatchGmTools>
      <button>Rewind Battle…</button>
      <button>Correct a Value</button>
    </MatchGmTools>,
  );
  const tools = screen.getByRole('group', { name: 'GM Tools' });
  expect(within(tools).getByText('GM Tools')).not.toHaveClass('sr-only');
  expect(
    within(tools).getByRole('button', { name: 'Rewind Battle…' }),
  ).toBeVisible();
  expect(
    within(tools).getByRole('button', { name: 'Correct a Value' }),
  ).toBeVisible();
});

describe('NetworkedAuthorityStrip', () => {
  it('names the role and path in plain language, keeping raw tokens as attributes', () => {
    render(<NetworkedAuthorityStrip projection={projection()} />);

    const strip = screen.getByRole('group', { name: 'Command authority' });
    expect(strip).toHaveAttribute('data-viewer-role', 'guest-player');
    expect(strip).toHaveAttribute('data-command-path', 'host-validated-intent');
    expect(
      screen.getByTestId('network-command-authority-role'),
    ).toHaveTextContent('Guest player');
    const path = screen.getByTestId('network-command-authority-path');
    expect(path).toHaveTextContent('Host checks orders');
    expect(path).toHaveAttribute('data-command-path', 'host-validated-intent');
    // Negative: the raw kebab token is never the visible copy.
    expect(strip).not.toHaveTextContent('host-validated-intent');
    expect(strip).not.toHaveTextContent('GM-private');
    expect(strip).not.toHaveTextContent('You see private details');
  });

  it('labels every viewer role and command path without raw tokens', () => {
    const cases: readonly Partial<ICommandAuthorityProjection>[] = [
      { viewerRole: 'host-gm', commandPath: 'host-authoritative' },
      { viewerRole: 'spectator', commandPath: 'read-only' },
      { viewerRole: 'solo-player', commandPath: 'direct-commit' },
      { viewerRole: 'owner-gm', commandPath: 'host-approved-proposal' },
      { viewerRole: 'guest-player', commandPath: 'public-mirror' },
    ];
    for (const overrides of cases) {
      const { unmount } = render(
        <NetworkedAuthorityStrip projection={projection(overrides)} />,
      );
      const text = screen.getByTestId(
        'network-command-authority-projection',
      ).textContent;
      expect(text).not.toContain(String(overrides.commandPath));
      expect(text).not.toContain(String(overrides.viewerRole));
      // A role alone never grants access to private details.
      expect(
        screen.queryByTestId('network-command-authority-private'),
      ).not.toBeInTheDocument();
      unmount();
    }
  });

  it('explains the short GM label when private details are visible', () => {
    render(
      <NetworkedAuthorityStrip
        projection={projection({
          viewerRole: 'host-gm',
          authority: 'host-gm',
          commandPath: 'host-authoritative',
          canViewPrivateGmMetadata: true,
          publicResultOnly: false,
          summary: 'Host tactical authority',
        })}
      />,
    );
    expect(
      screen.getByTestId('network-command-authority-private'),
    ).toHaveTextContent('You see private details');
    expect(
      screen.getByTestId('network-command-authority-role'),
    ).toHaveTextContent(/^Host$/);
    expect(
      screen.queryByTestId('network-command-authority-public-only'),
    ).not.toBeInTheDocument();
  });
});

describe('NetworkedCommandResultFeed', () => {
  it('renders nothing with no results', () => {
    const { container } = render(<NetworkedCommandResultFeed results={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('bounds the visible history to the most recent results', () => {
    const total = MAX_VISIBLE_COMMAND_RESULTS + 3;
    const results = Array.from({ length: total }, (_, i) =>
      result(i + 1, 'committed'),
    );
    render(<NetworkedCommandResultFeed results={results} />);

    const feed = screen.getByTestId('network-command-result-feed');
    const entries = within(feed).getAllByTestId('network-command-result-entry');
    expect(entries).toHaveLength(MAX_VISIBLE_COMMAND_RESULTS);
    expect(feed).toHaveTextContent(`Result ${total}`);
    expect(feed).not.toHaveTextContent(/Result 1\b/);
    expect(
      screen.getByTestId('network-command-result-overflow'),
    ).toHaveTextContent('3 earlier results not shown');
  });

  it('labels status in plain language and keeps the raw status attribute', () => {
    render(
      <NetworkedCommandResultFeed
        results={[result(1, 'committed'), result(2, 'manual-required')]}
      />,
    );
    const list = screen.getByRole('list', { name: 'Command results' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(first).toHaveAttribute('data-status', 'committed');
    expect(first).toHaveTextContent('Applied');
    expect(second).toHaveAttribute('data-status', 'manual-required');
    expect(second).toHaveTextContent('Needs manual resolution');
    expect(list).not.toHaveTextContent('manual-required');
    expect(first!.querySelector('[data-icon-name="check"]')).not.toBeNull();
    expect(second!.querySelector('[data-icon-name="edit"]')).not.toBeNull();
    expect(
      screen.queryByTestId('network-command-result-overflow'),
    ).not.toBeInTheDocument();
  });
});
