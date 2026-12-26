/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';

import type { ICampaignRepairInfo } from '@/types/campaign/CampaignRepair';

import { useElectron } from '@/components/settings/useElectron';
import { toast } from '@/components/shared/Toast';
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  Dialog,
  LoadingState,
  Notice,
  PageLayout,
} from '@/components/ui';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  loadCampaignRepair,
  repairCampaign,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import { forgetUnsavedCopy } from '@/stores/campaign/campaignWindowCopies';
import { clearLiveCampaign } from '@/stores/campaign/coopSessionActions';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';

import { RepairFacts } from './CampaignRepairFacts';

const Preferences = dynamic(
  () =>
    import('@/components/settings/DesktopSettingsDialog').then(
      (m) => m.DesktopSettingsDialog,
    ),
  { ssr: false },
);
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const pathOf = (campaignId: string): string =>
  `/gameplay/campaigns/${encodeURIComponent(campaignId)}`;

/** Export Data and the updater belong to the desktop app, not web Settings. */
function RecoveryHelp({ update }: { readonly update: boolean }) {
  const [open, setOpen] = useState(false);
  const desktop = useElectron();
  const title = update ? 'Update Help' : 'Export Help';
  const close = () => setOpen(false);
  return (
    <>
      <Button
        variant="primary"
        className="mt-3 max-sm:w-full"
        onClick={() => setOpen(true)}
      >
        {desktop ? 'Open Preferences' : title}
      </Button>
      {desktop ? (
        <>
          <p className="mt-2">
            {update
              ? 'Choose Updates, then Check for Updates Now.'
              : 'Choose Data, then Export Data to back up the original.'}
          </p>
          {open && <Preferences isOpen onClose={close} />}
        </>
      ) : (
        <Dialog isOpen={open} onClose={close} title={title}>
          {update ? (
            <p>
              Ask the host to update MekStation, then reopen this campaign. In
              the desktop app, open Help and choose Check for Updates.
            </p>
          ) : (
            <p>
              Ask the host to back up the campaign. In the desktop app, open
              Preferences, choose Data, then Export Data. This backs up all your
              data.
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}

interface IRecoveryProps {
  readonly campaignId: string;
  readonly page?: boolean;
  /** The live dashboard supplies co-op credentials. */
  readonly deleteOriginal?: () => Promise<void>;
}

// A failed read can leave the original in the browser. Remove only that copy
// once the server confirms deletion and the player is still here.
export function forgetDeletedCampaign(campaignId: string): void {
  if (getCampaignStore().getState().campaign?.id === campaignId)
    clearLiveCampaign();
  forgetUnsavedCopy(campaignId);
}

async function removeUnreadable(campaignId: string) {
  const response = await fetch(
    `/api/campaigns/${encodeURIComponent(campaignId)}`,
    { method: 'DELETE' },
  );
  if (!response.ok) {
    const answer = await response.json().catch(() => null);
    throw new Error(answer?.error ?? 'The campaign could not be deleted.');
  }
}

/** Keyed by the original so a late answer cannot become another campaign's review. */
function CampaignRecovery({
  campaignId,
  page,
  deleteOriginal,
}: IRecoveryProps) {
  const router = useRouter();
  const untilLeft = useLeaveSignal(campaignId);
  const [info, setInfo] = useState<ICampaignRepairInfo | null>();
  const [checkError, setCheckError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<'repair' | 'delete'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setDialog(undefined);
    setError(null);
  };
  useEffect(() => {
    let current = true;
    loadCampaignRepair(campaignId).then(
      (found) => {
        if (current) setInfo(found ?? null);
      },
      (failure) => {
        if (current) setCheckError(messageOf(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [campaignId, attempt]);

  const checkAgain = () => {
    setInfo(undefined);
    setCheckError(null);
    setAttempt((value) => value + 1);
  };

  const open = async (id: string) => {
    if ((await router.push(pathOf(id))) === false)
      throw new Error('The copy could not be opened. Try again.');
  };

  const create = async () => {
    if (!info?.save || busy) return;
    const left = untilLeft();
    setBusy(true);
    setError(null);
    try {
      const id = await repairCampaign(campaignId, info.save);
      if (left.aborted) return;
      if (typeof id !== 'string' || !id.trim() || id === campaignId)
        throw new Error('No copy was identified.');
      await open(id);
      close();
    } catch (failure) {
      if (left.aborted) return;
      // The server may have created the copy before the reply was lost.
      // Never offer another POST until a fresh check has found no copy.
      const message = `Could not confirm the copy. ${messageOf(failure)}`;
      try {
        const latest = await loadCampaignRepair(campaignId);
        setInfo(latest ?? null);
        if (latest?.save && !latest.repaired && latest.damage !== 'newer') {
          const changed =
            latest.save.source !== info.save.source ||
            latest.save.version !== info.save.version;
          setError(
            changed
              ? `${message} The save changed. Review it before retrying.`
              : message,
          );
        } else close();
      } catch {
        close();
        setCheckError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleteOriginal || !info || busy) return;
    const left = untilLeft();
    setBusy(true);
    setError(null);
    try {
      await deleteOriginal();
      if (left.aborted) return;
      forgetDeletedCampaign(campaignId);
      close();
      toast({
        variant: 'success',
        message: `${info.name} deleted.${info.repaired ? ` ${info.repaired.name} kept.` : ''}`,
      });
      await router.push('/gameplay/campaigns');
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const newer = info?.damage === 'newer';
  const copy = info?.repaired;
  const save = info?.save;
  const content =
    checkError || info === null ? (
      <Notice
        title="Read Only"
        action={<Button onClick={checkAgain}>Check Again</Button>}
      >
        {checkError ??
          'Recovery information is unavailable. Reopen the campaign or check again.'}
      </Notice>
    ) : !info ? (
      <LoadingState
        inline
        message={
          page
            ? 'Checking for a usable save…'
            : 'Read only. Checking for a usable save…'
        }
      />
    ) : (
      <Notice
        tone={copy && !newer ? 'info' : 'warning'}
        className="mb-4 max-w-2xl"
        data-testid="campaign-repair-notice"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            {newer
              ? 'Read Only · Update Required'
              : copy
                ? 'Read Only · Original Campaign'
                : save
                  ? 'Read Only'
                  : 'Read Only · No Usable Save on This Computer'}
          </h2>
          {!newer && deleteOriginal && (
            <ActionMenu
              label="Manage Original"
              items={[
                {
                  label: 'Delete Original',
                  danger: true,
                  onSelect: () => {
                    setError(null);
                    setDialog('delete');
                  },
                },
              ]}
            />
          )}
        </div>
        <p>
          {info.detail}
          {!page && ' Changes won’t be saved here.'}
        </p>
        {newer ? (
          <RecoveryHelp update />
        ) : copy ? (
          <>
            <p className="mt-2">
              <strong>{copy.name}</strong> is the playable copy from the last
              good save.
            </p>
            <Button
              className="mt-3 max-sm:w-full"
              variant="primary"
              onClick={() =>
                void open(copy.campaignId).catch((failure) =>
                  setError(messageOf(failure)),
                )
              }
            >
              Open Repaired Campaign
            </Button>
          </>
        ) : save ? (
          <>
            <p className="mt-2">
              Start a playable copy from the last good save on campaign day{' '}
              <strong>{formatCampaignDate(save.date)}</strong>. The original
              stays unchanged.
            </p>
            <Button
              className="mt-3 max-sm:w-full"
              variant="primary"
              onClick={() => setDialog('repair')}
            >
              Review Repair
            </Button>
          </>
        ) : (
          <>
            <p className="mt-2">
              Keep the original in a backup with Export Data.
            </p>
            <RecoveryHelp update={false} />
          </>
        )}
      </Notice>
    );

  const body = (
    <>
      {content}
      {!dialog && error && <Notice>{error}</Notice>}
      {info && !newer && !checkError && (
        <>
          {save && !copy && (
            <ConfirmDialog
              isOpen={dialog === 'repair'}
              tone="primary"
              title="Create a Repaired Copy?"
              confirmTestId="campaign-repair-confirm"
              confirmLabel={
                busy
                  ? 'Creating Copy…'
                  : error
                    ? 'Retry Repair'
                    : 'Create Repaired Copy'
              }
              onConfirm={() => void create()}
              onCancel={close}
              busy={busy}
              error={error}
            >
              <p className="mb-3">
                A playable copy of <strong>{info.name}</strong> will open. The
                original stays unchanged.
              </p>
              <RepairFacts save={save} />
            </ConfirmDialog>
          )}
          {deleteOriginal && (
            <ConfirmDialog
              isOpen={dialog === 'delete'}
              title="Delete Original?"
              confirmLabel={busy ? 'Deleting Original…' : 'Delete Original'}
              onConfirm={() => void remove()}
              onCancel={close}
              busy={busy}
              error={error}
            >
              <p>
                {info.name} and its saves will be gone for good.{' '}
                {copy ? `${copy.name} stays.` : 'You cannot undo this.'}
              </p>
            </ConfirmDialog>
          )}
        </>
      )}
    </>
  );
  return page ? (
    <PageLayout
      title={info?.name || 'Campaign'}
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
      maxWidth="narrow"
      data-testid="damaged-campaign"
    >
      <div className="max-w-xl">{body}</div>
    </PageLayout>
  ) : (
    body
  );
}

export function CampaignRepairNotice({
  campaignId,
  deleteOriginal,
}: IRecoveryProps): React.ReactElement | null {
  const readOnly = useCampaignDamageStore(
    ({ damaged }) => damaged[campaignId] ?? false,
  );
  return readOnly ? (
    <CampaignRecovery
      key={campaignId}
      campaignId={campaignId}
      deleteOriginal={deleteOriginal}
    />
  ) : null;
}

export function DamagedCampaignPage({
  campaignId,
}: {
  readonly campaignId: string;
}): React.ReactElement {
  return (
    <CampaignRecovery
      key={campaignId}
      page
      campaignId={campaignId}
      deleteOriginal={() => removeUnreadable(campaignId)}
    />
  );
}
