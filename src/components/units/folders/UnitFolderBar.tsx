/**
 * Folders for saved designs: choose which designs the page lists, make, rename
 * and delete folders, and file the ticked designs.
 */
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui';

import {
  addUnitsToFolder,
  createUnitFolder,
  deleteUnitFolder,
  removeUnitsFromFolder,
  renameUnitFolder,
  type IUnitFolder,
} from './unitFolderApi';
import {
  AddToFolderDialog,
  DeleteFolderDialog,
  FolderNameDialog,
} from './UnitFolderDialogs';
import { folderNameProblem, folderPath } from './unitFolderNames';
import { useUnitFolders } from './useUnitFolders';

interface UnitFolderBarProps {
  /** Ids of all saved designs that exist now. */
  readonly unitIds: readonly string[];
  /** Designs the player has ticked on the page. */
  readonly selectedIds: ReadonlySet<string>;
  /** null = all designs; otherwise only these ids are shown. */
  readonly onFilterChange: (ids: ReadonlySet<string> | null) => void;
}

/** Folder ids are "folder-<uuid>", so these two cannot collide with one. */
const ALL = 'all';
const UNFILED = 'unfiled';

type OpenDialog = 'create' | 'rename' | 'delete' | 'add' | null;

interface Notice {
  readonly tone: 'success' | 'error';
  readonly text: string;
}

function designs(count: number): string {
  return `${count} ${count === 1 ? 'design' : 'designs'}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed.';
}

function ViewButton({
  label,
  count,
  active,
  onClick,
}: {
  readonly label: string;
  readonly count?: number;
  readonly active: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <Button
      variant={active ? 'primary' : 'secondary'}
      size="sm"
      aria-pressed={active}
      onClick={onClick}
      className="max-w-full"
    >
      <span className="min-w-0 text-left [overflow-wrap:anywhere]">
        {label}
      </span>
      {count !== undefined && (
        <span className="bg-surface-deep text-text-theme-primary rounded-full px-2 py-0.5 text-xs font-semibold">
          {count}
        </span>
      )}
    </Button>
  );
}

export function UnitFolderBar({
  unitIds,
  selectedIds,
  onFilterChange,
}: UnitFolderBarProps): React.ReactElement {
  const { state, reload } = useUnitFolders();
  const [view, setView] = useState(ALL);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [removing, setRemoving] = useState(false);

  const ready = state.status === 'ready';
  const folders: readonly IUnitFolder[] = ready ? state.folders : [];
  const labelled = folders
    .map((folder) => ({ folder, label: folderPath(folder, folders) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const open = labelled.find((entry) => entry.folder.id === view);
  const activeView = ready && (view === UNFILED || open) ? view : ALL;

  const unfiled = unitIds.filter(
    (id) => !folders.some((folder) => folder.unitIds.has(id)),
  );
  const membersOf = (folder: IUnitFolder): string[] =>
    unitIds.filter((id) => folder.unitIds.has(id));
  const ticked = unitIds.filter((id) => selectedIds.has(id));
  const tickedInOpen = open
    ? ticked.filter((id) => open.folder.unitIds.has(id))
    : [];

  const shown =
    activeView === ALL
      ? null
      : activeView === UNFILED || !open
        ? unfiled
        : membersOf(open.folder);

  // The page may pass a new callback on every render, so it is called only when
  // the listed ids change, never because the callback did.
  const filterKey = JSON.stringify(shown);
  const report = useRef(onFilterChange);
  useEffect(() => {
    report.current = onFilterChange;
  });
  useEffect(() => {
    const ids = JSON.parse(filterKey) as string[] | null;
    report.current(ids === null ? null : new Set(ids));
  }, [filterKey]);

  function choose(next: string): void {
    setView(next);
    setNotice(null);
  }

  function openDialog(next: OpenDialog): void {
    setNotice(null);
    setDialog(next);
  }

  /** Runs one folder change for a dialog, then reloads what the server holds. */
  async function change(
    request: () => Promise<Notice>,
  ): Promise<string | null> {
    try {
      const result = await request();
      await reload();
      setNotice(result);
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  }

  async function create(name: string): Promise<string | null> {
    const problem = folderNameProblem(name, folders);
    if (problem) return problem;
    return change(async () => {
      await createUnitFolder(name.trim());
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

  async function remove(folder: IUnitFolder): Promise<string | null> {
    return change(async () => {
      await deleteUnitFolder(folder.id);
      setView(ALL);
      return {
        tone: 'success',
        text: `Folder "${folder.name}" deleted. Its designs stay saved.`,
      };
    });
  }

  async function addTicked(folderId: string): Promise<string | null> {
    const target = labelled.find((entry) => entry.folder.id === folderId);
    if (!target) return 'Choose a folder.';
    const fresh = ticked.filter((id) => !target.folder.unitIds.has(id));
    const present = ticked.length - fresh.length;
    return change(async () => {
      const { added, failed } = fresh.length
        ? await addUnitsToFolder(folderId, fresh)
        : { added: 0, failed: 0 };
      const parts = [`Added ${designs(added)} to "${target.label}".`];
      if (present) parts.push(`${designs(present)} already there.`);
      if (failed) parts.push(`${designs(failed)} could not be added.`);
      return { tone: failed ? 'error' : 'success', text: parts.join(' ') };
    });
  }

  async function removeTicked(folder: IUnitFolder): Promise<void> {
    setRemoving(true);
    setNotice(null);
    const failed = await removeUnitsFromFolder(folder.id, tickedInOpen);
    const removed = tickedInOpen.length - failed;
    await reload();
    setRemoving(false);
    const parts = [`Removed ${designs(removed)} from "${folder.name}".`];
    if (failed) parts.push(`${designs(failed)} could not be removed.`);
    setNotice({ tone: failed ? 'error' : 'success', text: parts.join(' ') });
  }

  return (
    <section aria-label="Design Folders" className="mb-6 min-w-0 space-y-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <ViewButton
          label="All Designs"
          count={unitIds.length}
          active={activeView === ALL}
          onClick={() => choose(ALL)}
        />
        {ready && (
          <>
            <ViewButton
              label="Not In A Folder"
              count={unfiled.length}
              active={activeView === UNFILED}
              onClick={() => choose(UNFILED)}
            />
            {labelled.map(({ folder, label }) => (
              <ViewButton
                key={folder.id}
                label={label}
                count={membersOf(folder).length}
                active={activeView === folder.id}
                onClick={() => choose(folder.id)}
              />
            ))}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openDialog('create')}
            >
              New Folder
            </Button>
          </>
        )}
      </div>

      {state.status === 'loading' && (
        <p role="status" className="text-text-theme-secondary text-sm">
          Loading folders
        </p>
      )}
      {state.status === 'error' && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="min-w-0 text-sm text-red-400">
            Folders could not be loaded, so all designs are shown.{' '}
            {state.message}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      )}

      {ready && (open || ticked.length > 0) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {ticked.length > 0 && (
            <>
              {folders.length > 0 ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openDialog('add')}
                >
                  Add To Folder
                </Button>
              ) : (
                <span className="text-text-theme-secondary text-sm">
                  Make a folder to group the selected designs.
                </span>
              )}
              {open && tickedInOpen.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  isLoading={removing}
                  onClick={() => void removeTicked(open.folder)}
                >
                  Remove From Folder
                </Button>
              )}
            </>
          )}
          {open && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openDialog('rename')}
              >
                Rename Folder
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => openDialog('delete')}
              >
                Delete Folder
              </Button>
            </>
          )}
        </div>
      )}

      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`text-sm [overflow-wrap:anywhere] ${
            notice.tone === 'error' ? 'text-red-400' : 'text-emerald-400'
          }`}
        >
          {notice.text}
        </p>
      )}

      {dialog === 'create' && (
        <FolderNameDialog
          title="New Folder"
          submitLabel="Create Folder"
          onSubmit={create}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'rename' && open && (
        <FolderNameDialog
          title="Rename Folder"
          submitLabel="Save Name"
          initialName={open.folder.name}
          onSubmit={(name) => rename(open.folder, name)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && open && (
        <DeleteFolderDialog
          folderName={open.label}
          hasSubfolders={folders.some(
            (folder) => folder.parentId === open.folder.id,
          )}
          onSubmit={() => remove(open.folder)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'add' && (
        <AddToFolderDialog
          options={labelled.map(({ folder, label }) => ({
            value: folder.id,
            label,
          }))}
          onSubmit={addTicked}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}
