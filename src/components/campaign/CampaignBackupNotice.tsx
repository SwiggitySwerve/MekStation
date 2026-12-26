import React, { useEffect, useState } from 'react';

import type { ICampaignBackupInfo } from '@/types/campaign/CampaignBackup';

import { toast } from '@/components/shared/Toast';
import { Button, ConfirmDialog, Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import {
  forgetMadeBackup,
  useCampaignSharedLogStore,
} from '@/stores/campaign/campaignSharedLog';
import {
  loadCampaignBackup,
  restoreCampaignBackup,
} from '@/stores/campaign/correctCountedBattle';

import { CampaignPanel } from './CampaignPanel';
import { LossList } from './gm/LossList';

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Asks before the campaign goes back to its backup, and says what is lost. */
function RestoreBackupButton({
  campaignId,
}: {
  readonly campaignId: string;
}): React.ReactElement | null {
  const readOnly = useCampaignDamageStore(({ damaged }) => damaged[campaignId]);
  const [asked, setAsked] = useState<ICampaignBackupInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (readOnly) return null;

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  /** Read again, so the question shows what is lost by now. */
  const ask = () =>
    run(async () => {
      const backup = await loadCampaignBackup(campaignId);
      if (!backup)
        throw new Error(
          'The campaign cannot go back to its backup while it is hosted.',
        );
      setAsked(backup);
    });
  const restore = () =>
    run(async () => {
      if (!asked) return;
      await restoreCampaignBackup(campaignId, asked.version);
      setAsked(null);
      forgetMadeBackup(campaignId);
      toast({
        message: 'The campaign went back to its backup.',
        variant: 'success',
      });
    });

  const today = asked && formatCampaignDate(asked.lost.backTo);
  return (
    <>
      {/* On a phone a line of its own, so the long file name has room. */}
      <div className="w-full sm:w-auto">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void ask()}
          disabled={busy}
          data-testid="restore-backup"
        >
          Restore Backup
        </Button>
      </div>
      {error && !asked && <Notice className="w-full">{error}</Notice>}
      <ConfirmDialog
        isOpen={asked !== null}
        title="Restore Backup?"
        confirmLabel="Restore Backup"
        confirmTestId="restore-backup-confirm"
        onConfirm={() => void restore()}
        onCancel={() => {
          setAsked(null);
          setError(null);
        }}
        busy={busy}
        error={error}
      >
        <p className="mb-3">
          The campaign goes back to {today}, as the backup has it. Everything
          that happened in it since the backup is lost, and that cannot be
          undone. The backup itself stays.
        </p>
        {asked && <LossList lost={asked.lost} />}
      </ConfirmDialog>
    </>
  );
}

/** Says once, after an old campaign got its shared log, where its backup is. */
export function CampaignBackupNotice({
  campaignId,
}: {
  readonly campaignId: string;
}): React.ReactElement | null {
  const backup = useCampaignSharedLogStore(({ made }) => made[campaignId]);
  if (!backup) return null;
  return (
    <Notice
      tone="info"
      className="mt-2 mb-4"
      action={<RestoreBackupButton campaignId={campaignId} />}
      data-testid="campaign-backup-notice"
    >
      This campaign now has a shared log, and a backup from before that was
      saved in {backup.file}.
    </Notice>
  );
}

/** The backup among the campaign's options; nothing for one without. */
export function CampaignBackupPanel({
  campaignId,
}: {
  readonly campaignId: string;
}): React.ReactElement | null {
  const made = useCampaignSharedLogStore((state) => state.made[campaignId]);
  const [found, setFound] = useState<ICampaignBackupInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    loadCampaignBackup(campaignId).then(
      (backup) => {
        if (!current) return;
        setFound(backup);
        setError(null);
      },
      (failure) => {
        if (current) setError(messageOf(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [campaignId, made]);
  if (error) return <Notice>{error}</Notice>;
  if (!found) return null;
  return (
    <CampaignPanel
      title="Campaign Backup"
      className="mt-4"
      data-testid="campaign-backup-panel"
    >
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-text-theme-secondary min-w-0 flex-1 basis-60 text-sm [overflow-wrap:anywhere]">
          Saved on {new Date(found.madeAt).toLocaleDateString()}, before the
          campaign got its shared log, in {found.file}.
        </p>
        <RestoreBackupButton campaignId={campaignId} />
      </div>
    </CampaignPanel>
  );
}
