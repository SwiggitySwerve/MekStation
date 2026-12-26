/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import dynamic from 'next/dynamic';
import { useState } from 'react';

import { useElectron } from '@/components/settings/useElectron';
import { Button, Dialog } from '@/components/ui';

const Preferences = dynamic(
  () =>
    import('@/components/settings/DesktopSettingsDialog').then(
      (m) => m.DesktopSettingsDialog,
    ),
  { ssr: false },
);

export function RecoveryAction({
  children,
  onClick,
}: {
  readonly children: string;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <div className="mt-3 flex justify-end">
      <Button variant="primary" className="max-sm:w-full" onClick={onClick}>
        {children}
      </Button>
    </div>
  );
}

/** Export Data and the updater belong to the desktop app, not web Settings. */
export function RecoveryHelp({
  update,
}: {
  readonly update: boolean;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const desktop = useElectron();
  const title = update ? 'Update Help' : 'How to Back Up';
  const close = () => setOpen(false);
  return (
    <>
      {desktop ? (
        <p className="mt-2">
          {update
            ? 'In Preferences, choose Updates, then Check for Updates Now. Reopen the campaign after updating.'
            : 'In Preferences, choose Data, then Export Data. This backs up all data, including the damaged original.'}
        </p>
      ) : (
        !update && (
          <p className="mt-2">
            Ask the desktop host to export a backup. This keeps the original but
            cannot repair it.
          </p>
        )
      )}
      <RecoveryAction onClick={() => setOpen(true)}>
        {desktop ? 'Open Preferences' : title}
      </RecoveryAction>
      {desktop ? (
        open && <Preferences isOpen onClose={close} />
      ) : (
        <Dialog
          isOpen={open}
          onClose={close}
          title={title}
          footer={
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
          }
        >
          <p>
            {update
              ? 'Ask the host to update MekStation.'
              : 'Ask the host to back up the damaged original.'}
          </p>
          <p className="mt-3">
            In the desktop app, the host chooses{' '}
            <strong className="block">
              {update
                ? 'Help → Check for Updates'
                : 'Preferences → Data → Export Data'}
            </strong>
          </p>
          <p className="mt-3">
            {update
              ? 'Reopen this campaign after the update.'
              : 'The backup includes all data. It keeps the original as it is.'}
          </p>
        </Dialog>
      )}
    </>
  );
}
