import { useId, useState } from 'react';

import { Button, Input, Select } from '@/components/ui';
import { DialogTemplate } from '@/components/ui/DialogTemplate';

/**
 * The frame the folder dialogs share: it submits, keeps the dialog open while
 * the request runs, and shows why a submit was refused.
 */
function FolderDialog({
  title,
  submitLabel,
  danger = false,
  onSubmit,
  onClose,
  children,
}: {
  readonly title: string;
  readonly submitLabel: string;
  readonly danger?: boolean;
  /** Resolves to a message when nothing was done, or null when it was. */
  readonly onSubmit: () => Promise<string | null>;
  readonly onClose: () => void;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const message = await onSubmit();
    setBusy(false);
    if (message === null) onClose();
    else setProblem(message);
  }

  return (
    <DialogTemplate
      isOpen
      onClose={onClose}
      title={title}
      preventClose={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={danger ? 'danger' : 'primary'}
            isLoading={busy}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)}>
        {children}
        {problem && (
          <p role="alert" className="mt-2 text-sm text-red-400">
            {problem}
          </p>
        )}
      </form>
    </DialogTemplate>
  );
}

/** Asks for a folder name, for a new folder or a rename. */
export function FolderNameDialog({
  title,
  submitLabel,
  initialName = '',
  onSubmit,
  onClose,
}: {
  readonly title: string;
  readonly submitLabel: string;
  readonly initialName?: string;
  readonly onSubmit: (name: string) => Promise<string | null>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [name, setName] = useState(initialName);
  return (
    <FolderDialog
      title={title}
      submitLabel={submitLabel}
      onSubmit={() => onSubmit(name)}
      onClose={onClose}
    >
      <Input
        label="Folder Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="off"
      />
    </FolderDialog>
  );
}

export function DeleteFolderDialog({
  folderName,
  hasSubfolders,
  onSubmit,
  onClose,
}: {
  readonly folderName: string;
  readonly hasSubfolders: boolean;
  readonly onSubmit: () => Promise<string | null>;
  readonly onClose: () => void;
}): React.ReactElement {
  return (
    <FolderDialog
      title="Delete Folder"
      submitLabel="Delete Folder"
      danger
      onSubmit={onSubmit}
      onClose={onClose}
    >
      <p className="text-text-theme-secondary text-sm [overflow-wrap:anywhere]">
        Delete the folder &quot;{folderName}&quot;? The designs in it stay
        saved.
        {hasSubfolders && ' Folders inside it move up one level.'}
      </p>
    </FolderDialog>
  );
}

export function AddToFolderDialog({
  options,
  onSubmit,
  onClose,
}: {
  readonly options: Array<{ value: string; label: string }>;
  readonly onSubmit: (folderId: string) => Promise<string | null>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [folderId, setFolderId] = useState(options[0]?.value ?? '');
  return (
    <FolderDialog
      title="Add To Folder"
      submitLabel="Add"
      onSubmit={() => onSubmit(folderId)}
      onClose={onClose}
    >
      <Select
        label="Folder"
        options={options}
        value={folderId}
        onChange={(event) => setFolderId(event.target.value)}
      />
    </FolderDialog>
  );
}
