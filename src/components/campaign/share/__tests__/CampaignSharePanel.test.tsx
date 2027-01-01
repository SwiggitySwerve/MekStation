/**
 * Campaign share panel (task 2.2).
 *
 * Pins the two decisions that carry the meaning:
 *
 * - A revoked grant stays visible and marked, because "never shared with
 *   them" and "shared and later withdrawn" are different answers to the
 *   question an owner is actually asking when auditing access.
 * - A replica renders no share controls, and says why. The server
 *   refuses a replica's share anyway, so offering a control that always
 *   fails would be its own lie.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';

import { CampaignSharePanel } from '../CampaignSharePanel';

function grant(overrides: Partial<ICampaignGrant> = {}): ICampaignGrant {
  return {
    grantId: 'grant-1',
    campaignId: 'campaign-1',
    participantId: 'participant-guest',
    issuerPublicKey: 'pk',
    scopes: ['campaign'],
    issuedAt: '2026-08-23T00:00:00.000Z',
    expiresAt: '2026-09-23T00:00:00.000Z',
    revokedAt: null,
    ...overrides,
  } as ICampaignGrant;
}

describe('CampaignSharePanel', () => {
  it('lists a grant with its scopes and offers revoke', async () => {
    const onRevoke = jest
      .fn<Promise<boolean>, [string]>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(
      <CampaignSharePanel
        authority={{ role: 'source' }}
        grants={[grant({ scopes: ['campaign', 'team:alpha'] })]}
        onRevoke={onRevoke}
      />,
    );

    // The SCOPE is shown, not just the fact of access: "shared" without
    // "shared how widely" is not an answer.
    expect(screen.getByTestId('share-grant-scopes-grant-1')).toHaveTextContent(
      'Whole Campaign, Team alpha',
    );
    const press = () =>
      act(async () => {
        fireEvent.click(screen.getByTestId('share-grant-revoke-grant-1'));
      });
    await press();
    expect(onRevoke).toHaveBeenCalledWith('grant-1');
    expect(screen.getByText(/could not be revoked/i)).toBeVisible();
    await press();
    expect(screen.queryByText(/could not be revoked/i)).toBeNull();
  });

  it('asks before it revokes a player of the running session', async () => {
    let answer: (revoked: boolean) => void = () => undefined;
    const onRevoke = jest.fn(
      () => new Promise<boolean>((resolve) => (answer = resolve)),
    );
    render(
      <CampaignSharePanel
        authority={{ role: 'source' }}
        grants={[
          grant({ grantId: 'grant-2', participantId: 'pid_later' }),
          grant(),
        ]}
        onRevoke={onRevoke}
        playersInSession={['pid_later']}
      />,
    );
    const press = (name: string) =>
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name }),
      );

    fireEvent.click(screen.getByTestId('share-grant-revoke-grant-2'));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Guest 2 stops receiving this campaign',
    );
    press('Keep Player');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onRevoke).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('share-grant-revoke-grant-2'));
    press('Remove Player');
    expect(onRevoke).toHaveBeenCalledWith('grant-2');
    await act(async () => answer(false));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The player could not be removed.',
    );

    press('Remove Player');
    await act(async () => answer(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names a player in words and tells two apart, oldest first', () => {
    const { rerender } = render(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={{ role: 'source' }}
        grants={[grant({ scopes: ['gm', 'player:participant-guest'] })]}
      />,
    );
    const panel = screen.getByTestId('campaign-share-panel');
    expect(screen.getByRole('heading', { name: 'Guest' })).toBeInTheDocument();
    expect(screen.getByTestId('share-grant-scopes-grant-1')).toHaveTextContent(
      'GM Only, Private to Guest',
    );
    expect(panel).not.toHaveTextContent(/participant-guest|particip/);

    rerender(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={{ role: 'source' }}
        grants={[
          grant({ grantId: 'grant-2', participantId: 'pid_later' }),
          grant(),
        ]}
      />,
    );
    expect(
      screen
        .getAllByRole('heading', { name: /^Guest/ })
        .map((heading) => heading.textContent),
    ).toEqual(['Guest 2', 'Guest 1']);
  });

  it('keeps a revoked grant visible and marked, with no revoke control', () => {
    render(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={{ role: 'source' }}
        grants={[grant({ revokedAt: '2026-08-25T00:00:00.000Z' })]}
      />,
    );

    expect(
      screen.getByTestId('share-grant-revoked-grant-1'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('share-grant-revoke-grant-1'),
    ).not.toBeInTheDocument();
  });

  it('distinguishes never-shared from all-revoked', () => {
    const { rerender } = render(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={{ role: 'source' }}
        grants={[]}
      />,
    );
    expect(screen.getByTestId('campaign-share-empty')).toBeInTheDocument();

    rerender(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={{ role: 'source' }}
        grants={[grant({ revokedAt: '2026-08-25T00:00:00.000Z' })]}
      />,
    );
    // A campaign whose only grant was withdrawn is NOT "never shared".
    expect(
      screen.queryByTestId('campaign-share-empty'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('share-grant-revoked-grant-1'),
    ).toBeInTheDocument();
  });

  it('offers no share controls on a replica, and says why', () => {
    render(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={{
          role: 'replica',
          sourceInstanceId: 'other-host',
          grantId: 'grant-upstream',
          scopes: ['campaign'],
        }}
        grants={[grant()]}
      />,
    );

    expect(
      screen.getByTestId('campaign-share-replica-notice'),
    ).toBeInTheDocument();
    // Not merely hidden - no grant row or revoke affordance is rendered
    // at all, so nothing can be clicked into a guaranteed failure.
    expect(screen.queryByTestId('share-grant-grant-1')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('share-grant-revoke-grant-1'),
    ).not.toBeInTheDocument();
  });

  it('points the browser-only campaign to the save action on the list', () => {
    // A campaign this server has never held has no authority at all, so
    // the panel used to render blank and leave the owner guessing why the
    // share controls were missing.
    render(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={null}
        grants={[]}
        legacyUnadopted
      />,
    );

    expect(
      screen.getByTestId('campaign-share-legacy-notice'),
    ).toHaveTextContent(
      'To share this browser copy, choose Save to Server on the Campaigns page.',
    );
  });

  it('renders nothing at all when the authority is simply not loaded yet', () => {
    const { container } = render(
      <CampaignSharePanel
        onRevoke={jest.fn()}
        authority={null}
        grants={[grant()]}
      />,
    );

    // Distinct from the legacy case: unknown is not the same as legacy,
    // and guessing `source` here would flash controls onto a replica.
    expect(container).toBeEmptyDOMElement();
  });
});
