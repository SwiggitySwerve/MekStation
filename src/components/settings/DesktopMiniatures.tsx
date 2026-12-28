import Link from 'next/link';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  Button,
  ActionMenu,
  type ActionMenuItem,
  ConfirmDialog,
  Dialog,
  Notice,
} from '@/components/ui';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';

import type {
  IMiniatureStatus,
  MiniatureAction,
  MiniatureNotice,
} from '../../../desktop/types/Miniatures';
import type { IElectronAPI } from './useElectron';

import { MiniatureNoticeText } from './MiniatureNoticeText';

const size = (bytes: number) =>
  bytes >= 1e9
    ? (bytes / 1e9).toFixed(2) + ' GB'
    : Math.ceil(bytes / 1e6) + ' MB';

interface IProps {
  readonly api: Pick<IElectronAPI, 'miniatures' | 'miniatureNotice'> | null;
  readonly summary?: boolean;
}

export function DesktopMiniatures({
  api,
  summary = false,
}: IProps): React.ReactElement | null {
  const [state, setState] = useState<IMiniatureStatus>();
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState<{
    kind: MiniatureNotice;
    text: string;
  }>();
  const [error, setError] = useState('');
  const request = useRef(0);
  const command = useCallback(
    async (action: MiniatureAction) => {
      if (!api?.miniatures) return;
      const id = ++request.current;
      try {
        const result = await api.miniatures(action);
        if (action === 'remove' && result.phase === 'absent')
          navigator.serviceWorker?.controller?.postMessage({
            type: 'REMOVE_MINIATURES',
          });
        if (id !== request.current) return;
        setState(result);
        setError('');
      } catch {
        if (id === request.current)
          setError(
            'Cannot check the miniature folder. Restart MekStation and try again.',
          );
      }
    },
    [api],
  );

  useEffect(() => {
    if (!api?.miniatures) return;
    const refresh = () => void command('status');
    const idle = window.requestIdleCallback?.(refresh);
    if (idle === undefined) refresh();
    window.addEventListener('focus', refresh);
    return () => {
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.removeEventListener('focus', refresh);
    };
  }, [api, command]);

  const busy =
    state?.phase === 'checking' ||
    state?.phase === 'downloading' ||
    state?.phase === 'removing';
  useEffect(() => {
    if (!busy && state?.phase !== 'offline') return;
    const timer = window.setTimeout(
      () => void command('status'),
      busy ? 1000 : 10000,
    );
    return () => window.clearTimeout(timer);
  }, [busy, state, command]);

  if (!api?.miniatures) return null;
  if (
    summary &&
    (state?.phase !== 'downloading' || state.remaining === state.total)
  )
    return null;
  if (!state) return error ? <Notice>{error}</Notice> : null;
  const { phase, remaining, total, installedBytes } = state;
  const ready = phase === 'ready';
  const percent = Math.floor(((total - remaining) * 100) / total);
  const progress = (
    <div
      role="progressbar"
      aria-label="Miniature download"
      aria-valuenow={percent}
      className="bg-surface-raised h-1.5 overflow-hidden rounded-full"
    >
      <div
        className={
          phase === 'downloading'
            ? 'bg-accent h-full'
            : 'bg-text-theme-secondary h-full'
        }
        style={{ width: percent + '%' }}
      />
    </div>
  );
  if (summary)
    return (
      <Link
        prefetch={false}
        href="/settings#appearance"
        className={`${CONTROL_HEIGHT} bg-surface-base/40 border-border-theme-subtle hover:border-accent mb-4 flex flex-col justify-center gap-1 rounded-md border px-3 py-1 text-sm leading-4`}
      >
        <span className="flex flex-wrap justify-between gap-x-1 gap-y-1 tabular-nums">
          <span>
            Downloading <span className="hidden sm:inline">3D </span>miniatures
            · {percent}%
          </span>
          <span className="text-text-theme-secondary">
            {size(remaining)} left
          </span>
          <span className="text-accent underline">Details</span>
        </span>
        {progress}
      </Link>
    );
  const showNotice = async (which: MiniatureNotice) => {
    if (!api.miniatureNotice) return;
    try {
      setNotice({
        kind: which,
        text: await api.miniatureNotice(which),
      });
    } catch {
      setError(
        'Cannot open this notice. Check the miniature files and try again.',
      );
    }
  };
  const menu: ActionMenuItem[] = [];
  if (api.miniatureNotice) {
    menu.push(
      { label: 'View Credits', onSelect: () => void showNotice('credits') },
      { label: 'View License', onSelect: () => void showNotice('license') },
    );
  }
  if (state.notices || remaining < total || phase === 'failed')
    menu.push({
      label: 'Remove Miniatures',
      danger: true,
      onSelect: () => setConfirm(true),
    });
  const checking = phase === 'checking';
  const removing = phase === 'removing';
  const absent = phase === 'absent';
  const showProgress = !absent && !ready && !checking && !removing;
  return (
    <section
      aria-label="3D Miniatures"
      className="text-text-theme-secondary border-border-theme-subtle space-y-3 border-b pb-5 text-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-text-theme-primary font-medium">3D Miniatures</h3>
        {!removing && (
          <ActionMenu label="More Miniature Actions" items={menu} />
        )}
      </div>
      {absent && (
        <p>
          Use 3D pieces in battle and the Miniature Workshop. You can always
          play with the built-in pieces.
        </p>
      )}
      {absent && (
        <p>
          {size(total)} download · {size(installedBytes)} on disk
        </p>
      )}
      {ready && (
        <p role="status">
          {state.checked === undefined
            ? 'Ready for new battles.'
            : state.checked === state.files
              ? 'All ' + state.files?.toLocaleString() + ' files verified.'
              : 'Missing or damaged files replaced.'}{' '}
          {size(installedBytes)} on disk.
        </p>
      )}
      {checking && <p role="status">Checking files…</p>}
      {removing && <p role="status">Removing miniatures…</p>}
      {showProgress && (
        <div className="space-y-2">
          <p
            className="text-text-theme-primary flex flex-wrap justify-between gap-2 tabular-nums"
            role="status"
          >
            <span>
              {phase === 'downloading'
                ? 'Downloading'
                : phase === 'paused'
                  ? 'Paused'
                  : phase === 'offline'
                    ? 'Waiting'
                    : 'Stopped'}{' '}
              · {percent}%
            </span>
            <span>{size(remaining)} left</span>
          </p>
          {progress}
        </div>
      )}
      {phase === 'paused' &&
        state.checked !== undefined &&
        state.files !== undefined && (
          <p>
            {(state.files - state.checked).toLocaleString()} files still needed.
            Resume to download them.
          </p>
        )}
      {showProgress && (
        <p className="text-xs">
          {phase === 'downloading' &&
            'Play while the previews and models download. '}
          Full set · {size(installedBytes)} on disk
        </p>
      )}
      {state.notices && !removing && !state.uninstallRemovesModels && (
        <p className="text-xs">
          Before uninstalling, choose Remove Miniatures from the menu above.
        </p>
      )}
      {(error || state.error) && (
        <Notice tone={phase === 'offline' ? 'info' : 'error'}>
          {error || state.error}
        </Notice>
      )}
      {!removing && (
        <div className="flex justify-end gap-2">
          {!absent && !checking && remaining < total && (
            <Button
              variant="secondary"
              className="max-sm:flex-1"
              onClick={() => void command('verify')}
            >
              Check Files
            </Button>
          )}
          {(busy || phase === 'offline') && (
            <Button
              className="max-sm:flex-1"
              onClick={() => void command(checking ? 'cancel-check' : 'stop')}
            >
              {checking ? 'Stop Check' : 'Pause'}
            </Button>
          )}
          {!busy && !ready && phase !== 'offline' && (
            <Button
              variant="primary"
              className="max-sm:flex-1"
              onClick={() =>
                state.removalFailed ? setConfirm(true) : void command('start')
              }
            >
              {state.removalFailed
                ? 'Retry Removal'
                : absent
                  ? 'Download Miniatures'
                  : phase === 'failed'
                    ? 'Retry'
                    : 'Resume'}
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        isOpen={confirm}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void command('remove');
        }}
        title="Remove Miniatures?"
        confirmLabel="Remove Miniatures"
      >
        This deletes downloaded models and previews. Saved designs and battles
        stay here. You can download the files again.
      </ConfirmDialog>
      {notice && (
        <Dialog
          isOpen
          title={
            notice.kind === 'credits'
              ? 'Miniature Credits'
              : 'Miniature License'
          }
          footer={
            <Button variant="ghost" onClick={() => setNotice(undefined)}>
              Close
            </Button>
          }
          className="max-w-3xl"
          onClose={() => setNotice(undefined)}
        >
          <MiniatureNoticeText
            credits={notice.kind === 'credits'}
            text={notice.text}
          />
        </Dialog>
      )}
    </section>
  );
}
