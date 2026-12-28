/**
 * Hands a saved design to someone on the home network as a link. The link
 * serves the file the design had when it was shared, from this computer, until
 * the player stops sharing or MekStation closes.
 */
import { useRef, useState } from 'react';

import {
  HomeNetworkSelect,
  homeAddress,
} from '@/components/multiplayer/HomeNetworkSelect';
import { useHomeDoor } from '@/components/multiplayer/useHomeDoor';
import { Button, Dialog, Notice } from '@/components/ui';
import {
  getUnitDesignExportFormat,
  type IUnitDesignExportSource,
} from '@/services/units/unitDesignExportFormat';

const DESIGNS_PATH = '/api/multiplayer/home-door-designs';

function SharedLink({ url }: { readonly url: string }): React.ReactElement {
  const text = useRef<HTMLParagraphElement>(null);
  const [said, setSaid] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setSaid('Copied.');
    } catch {
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      setSaid('The link is selected. Copy it by hand.');
    }
  };
  return (
    <div className="space-y-2">
      <p
        ref={text}
        data-testid="shared-design-link"
        className="border-edge-box bg-surface-deep text-text-theme-primary rounded-control border p-2 font-mono text-sm break-all select-all"
      >
        {url}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void copy()}>Copy Link</Button>
        <span role="status">{said}</span>
      </div>
    </div>
  );
}

function ShareDesignDialog({
  unit,
  onClose,
}: {
  readonly unit: IUnitDesignExportSource;
  readonly onClose: () => void;
}): React.ReactElement {
  const { state, error, ask } = useHomeDoor();
  const [picked, setPicked] = useState('');
  const [caveats, setCaveats] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);

  const status = state?.status;
  const shared = status?.open
    ? status.designs.find(({ unitId }) => unitId === unit.id)
    : undefined;
  const isOlder = shared && shared.version !== unit.currentVersion;
  const address = homeAddress(state?.addresses ?? [], picked);

  const send = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    const answer = await ask<{ caveats: readonly string[] }>(
      {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitId: unit.id,
          address,
          accept: caveats.length > 0,
        }),
      },
      DESIGNS_PATH,
    );
    setCaveats(answer?.caveats ?? []);
    setBusy(false);
  };

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Share With a Link"
      footer={
        <>
          {shared && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void send('DELETE')}
            >
              Stop Sharing
            </Button>
          )}
          {(!shared || isOlder) && (
            <Button
              variant="primary"
              isLoading={busy}
              disabled={!state || (!status?.open && address === '')}
              onClick={() => void send('POST')}
            >
              {caveats.length > 0
                ? 'Share Anyway'
                : shared
                  ? 'Share New Version'
                  : 'Share Design'}
            </Button>
          )}
        </>
      }
    >
      <div className="text-text-theme-secondary space-y-3 text-sm">
        {shared ? (
          <>
            <p>
              Send this link to someone on your home network. It works while
              MekStation runs on this computer.
            </p>
            <SharedLink url={shared.url} />
            {isOlder && (
              <p>
                The link still gives version {shared.version}. This design is
                now at version {unit.currentVersion}.
              </p>
            )}
          </>
        ) : (
          <>
            <p>
              Anyone on your home network who has the link can download this
              version of the design. The link does not work anywhere else.
            </p>
            {state && !state.status.open && (
              <HomeNetworkSelect
                addresses={state.addresses}
                picked={picked}
                onPick={setPicked}
              />
            )}
          </>
        )}
        {caveats.length > 0 && (
          <Notice tone="warning">
            <p>The file leaves something out:</p>
            <ul className="list-disc space-y-1 pl-4">
              {caveats.map((caveat) => (
                <li key={caveat}>{caveat}</li>
              ))}
            </ul>
          </Notice>
        )}
        <Notice>{error}</Notice>
      </div>
    </Dialog>
  );
}

/** Nothing for a design MekStation cannot write as a file. */
export function ShareDesignLink({
  unit,
}: {
  readonly unit: IUnitDesignExportSource;
}): React.ReactElement | null {
  const [isOpen, setIsOpen] = useState(false);
  if (!getUnitDesignExportFormat(unit)) return null;
  return (
    <>
      <Button variant="secondary" onClick={() => setIsOpen(true)}>
        Share With a Link
      </Button>
      {isOpen && (
        <ShareDesignDialog unit={unit} onClose={() => setIsOpen(false)} />
      )}
    </>
  );
}
