import Link from 'next/link';

import { Notice } from '@/components/ui';

import type { CoopCreation } from './coopCreation';

/** What became of the last attempt to create a co-op campaign, and what to do. */
export function CoopCreationNotice({
  creation,
  removeButton,
  identityHelp,
  openRef,
}: {
  readonly creation: CoopCreation;
  /** On the page; in the dialog it stands with the other buttons. */
  readonly removeButton?: React.ReactNode;
  /** For a player who has no vault identity yet. */
  readonly identityHelp: React.ReactNode;
  readonly openRef?: React.Ref<HTMLAnchorElement>;
}): React.ReactElement | null {
  if (creation.step === 'cleaning')
    return (
      <Notice
        tone="info"
        title="Removing Unfinished Campaign"
        action={removeButton}
      >
        Waiting for the server…
      </Notice>
    );
  if (creation.step === 'cleanup-owed')
    // Why the campaign was not created follows once this is out of the way. A
    // lost answer can hide a removal that worked, so it only "may" be there.
    return (
      <Notice
        title="Unfinished Campaign Not Removed"
        data-testid="create-coop-unavailable"
        action={removeButton}
      >
        Co-op did not start, and its new campaign may still be on the server.
        Check that MekStation is running, then remove it to create another.
      </Notice>
    );
  if (creation.step === 'creating' || !creation.problem) return null;
  const { message, needsIdentity } = creation.problem;
  const created = creation.step === 'created';
  return (
    <>
      <Notice
        tone={created ? 'warning' : 'error'}
        data-testid="create-coop-unavailable"
      >
        {message}
        {needsIdentity && identityHelp}
      </Notice>
      {created && (
        <Link
          ref={openRef}
          prefetch={false}
          href={`/gameplay/campaigns/${creation.campaignId}`}
          className="inline-block text-sm font-normal text-sky-300 underline underline-offset-2"
        >
          Open created co-op campaign
        </Link>
      )}
    </>
  );
}
