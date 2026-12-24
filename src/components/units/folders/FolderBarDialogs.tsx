/**
 * The folder bar's dialogs and what each one does: new, rename, move, delete
 * and "Add To Folder".
 */
import {
  countedItems,
  heldKindWords,
  type FolderItemKind,
} from './folderItemKinds';
import { childFolders, folderSubtree } from './folderTree';
import {
  addUnitsToFolder,
  createUnitFolder,
  deleteUnitFolder,
  moveUnitFolder,
  renameUnitFolder,
  type IUnitFolder,
} from './unitFolderApi';
import {
  DeleteFolderDialog,
  FolderChoiceDialog,
  FolderNameDialog,
} from './UnitFolderDialogs';
import { folderNameProblem, folderPath } from './unitFolderNames';

/**
 * The open dialog, with the folder that was open and the folders as they were
 * when it was asked for, so that it does not change under the player while its
 * own change is being loaded.
 */
export interface IOpenDialog {
  readonly kind: 'create' | 'add' | 'rename' | 'move' | 'delete';
  readonly folder: IUnitFolder | null;
  readonly folders: readonly IUnitFolder[];
}

/** What the bar says after a change. */
export interface IFolderNotice {
  readonly tone: 'success' | 'error';
  readonly text: string;
}

/** "Top Level" and every folder except `folder` and those inside it. */
function moveTargets(
  folder: IUnitFolder,
  folders: readonly IUnitFolder[],
): Array<{ value: string; label: string }> {
  const excluded = folderSubtree(folder, folders);
  const targets = folders
    .filter((candidate) => !excluded.includes(candidate))
    .map((candidate) => ({
      value: candidate.id,
      label: folderPath(candidate, folders),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [{ value: '', label: 'Top Level' }, ...targets];
}

export function FolderBarDialogs({
  kind,
  dialog,
  folders,
  ticked,
  change,
  onDeleted,
  onClose,
}: {
  readonly kind: FolderItemKind;
  readonly dialog: IOpenDialog;
  /** The folders as they are now. */
  readonly folders: readonly IUnitFolder[];
  /** What the player has ticked on the page. */
  readonly ticked: readonly string[];
  /** Runs one change and reloads; resolves to why it failed, or null. */
  readonly change: (
    request: () => Promise<IFolderNotice>,
  ) => Promise<string | null>;
  /** Told the deleted folder's parent, which is the view to open next. */
  readonly onDeleted: (parentId: string | null) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const labelled = folders
    .map((folder) => ({ folder, label: folderPath(folder, folders) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  async function create(
    parent: IUnitFolder | null,
    name: string,
  ): Promise<string | null> {
    const problem = folderNameProblem(name, folders);
    if (problem) return problem;
    return change(async () => {
      await createUnitFolder(name.trim(), parent?.id ?? null);
      return { tone: 'success', text: `Folder "${name.trim()}" created.` };
    });
  }

  async function rename(
    folder: IUnitFolder,
    name: string,
  ): Promise<string | null> {
    const problem = folderNameProblem(name, folders, folder.id);
    if (problem) return problem;
    return change(async () => {
      await renameUnitFolder(folder.id, name.trim());
      return { tone: 'success', text: `Folder renamed to "${name.trim()}".` };
    });
  }

  /** `parentId` is '' for the top level. */
  async function move(
    folder: IUnitFolder,
    parentId: string,
  ): Promise<string | null> {
    const parent = folders.find((candidate) => candidate.id === parentId);
    if (parentId === (folder.parentId ?? '')) {
      return parent
        ? `"${folder.name}" is already in "${folderPath(parent, folders)}".`
        : `"${folder.name}" is already at the top level.`;
    }
    return change(async () => {
      await moveUnitFolder(folder.id, parentId || null);
      const where = parent
        ? `into "${folderPath(parent, folders)}"`
        : 'to the top level';
      return {
        tone: 'success',
        text: `Folder "${folder.name}" moved ${where}.`,
      };
    });
  }

  /** What the folder and the folders inside it hold, in words. */
  function heldWords(folder: IUnitFolder, all: readonly IUnitFolder[]): string {
    const tree = folderSubtree(folder, all);
    return heldKindWords(
      new Set(tree.flatMap((inside) => Array.from(inside.held))),
      kind,
    );
  }

  async function remove(folder: IUnitFolder): Promise<string | null> {
    const held = heldWords(folder, folders);
    return change(async () => {
      await deleteUnitFolder(folder.id);
      onDeleted(folder.parentId);
      return {
        tone: 'success',
        text: `Folder "${folder.name}" deleted. Its ${held} stay saved.`,
      };
    });
  }

  async function addTicked(folderId: string): Promise<string | null> {
    const target = labelled.find((entry) => entry.folder.id === folderId);
    if (!target) return 'Choose a folder.';
    const fresh = ticked.filter((id) => !target.folder.itemIds.has(id));
    const present = ticked.length - fresh.length;
    return change(async () => {
      const { added, failed } = fresh.length
        ? await addUnitsToFolder(folderId, fresh, kind)
        : { added: 0, failed: 0 };
      const parts = [
        `Added ${countedItems(added, kind)} to "${target.label}".`,
      ];
      if (present) parts.push(`${countedItems(present, kind)} already there.`);
      if (failed)
        parts.push(`${countedItems(failed, kind)} could not be added.`);
      return { tone: failed ? 'error' : 'success', text: parts.join(' ') };
    });
  }

  return (
    <>
      {dialog.kind === 'create' && (
        <FolderNameDialog
          title="New Folder"
          submitLabel="Create Folder"
          onSubmit={(name) => create(dialog.folder, name)}
          onClose={onClose}
        />
      )}
      {dialog.kind === 'add' && (
        <FolderChoiceDialog
          title="Add To Folder"
          submitLabel="Add"
          fieldLabel="Folder"
          options={labelled.map(({ folder, label }) => ({
            value: folder.id,
            label,
          }))}
          onSubmit={addTicked}
          onClose={onClose}
        />
      )}
      {dialog.folder && dialog.kind === 'rename' && (
        <FolderNameDialog
          title="Rename Folder"
          submitLabel="Save Name"
          initialName={dialog.folder.name}
          onSubmit={(name) => rename(dialog.folder!, name)}
          onClose={onClose}
        />
      )}
      {dialog.folder && dialog.kind === 'move' && (
        <FolderChoiceDialog
          title="Move Folder"
          submitLabel="Move"
          fieldLabel="Move To"
          options={moveTargets(dialog.folder, dialog.folders)}
          initialValue={dialog.folder.parentId ?? ''}
          onSubmit={(parentId) => move(dialog.folder!, parentId)}
          onClose={onClose}
        />
      )}
      {dialog.folder && dialog.kind === 'delete' && (
        <DeleteFolderDialog
          folderName={folderPath(dialog.folder, dialog.folders)}
          heldWords={heldWords(dialog.folder, dialog.folders)}
          hasSubfolders={
            childFolders(dialog.folder.id, dialog.folders).length > 0
          }
          onSubmit={() => remove(dialog.folder!)}
          onClose={onClose}
        />
      )}
    </>
  );
}
