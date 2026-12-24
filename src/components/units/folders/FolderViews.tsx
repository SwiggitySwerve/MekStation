/**
 * The row of views of the folder bar, one folder level at a time. At the top:
 * everything, what is in no folder, and the top-level folders. Inside a folder:
 * a trail back to each level above, then the folders in the open one.
 */
import { Button } from '@/components/ui';

import type { IUnitFolder } from './unitFolderApi';

/** A button that opens one view; the open one is pressed. */
export function ViewButton({
  label,
  count,
  active,
  quiet,
  onClick,
}: {
  readonly label: string;
  readonly count?: number;
  readonly active: boolean;
  /** Marks the open view by its outline, where the page has its own primary. */
  readonly quiet: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <Button
      variant={active && !quiet ? 'primary' : 'secondary'}
      size="sm"
      aria-pressed={active}
      onClick={onClick}
      className={`max-w-full ${active && quiet ? '!border-accent !bg-accent/10' : ''}`}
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

export function FolderViews({
  all,
  unfiled,
  trail,
  openPath,
  inside,
  renderFolder,
  newFolder,
}: {
  /** The button that lists everything. */
  readonly all: React.ReactNode;
  /** The button that lists what is in no folder, shown at the top only. */
  readonly unfiled: React.ReactNode;
  /** The open folder and those around it, outermost first; empty at the top. */
  readonly trail: readonly IUnitFolder[];
  /** Full path of the open folder, or null at the top. */
  readonly openPath: string | null;
  /** The folders in the open one, or the top-level folders. */
  readonly inside: readonly IUnitFolder[];
  readonly renderFolder: (folder: IUnitFolder) => React.ReactElement;
  readonly newFolder: React.ReactNode;
}): React.ReactElement {
  const folderButtons = inside.map((folder) => (
    <span key={folder.id} className="contents">
      {renderFolder(folder)}
    </span>
  ));

  if (openPath === null) {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {all}
        {unfiled}
        {folderButtons}
        {newFolder}
      </div>
    );
  }

  return (
    <>
      <nav aria-label="Folder Trail">
        <ol className="m-0 flex min-w-0 list-none flex-wrap items-center gap-2 p-0">
          <li className="flex max-w-full min-w-0">{all}</li>
          {trail.map((folder) => (
            <li
              key={folder.id}
              className="flex max-w-full min-w-0 items-center gap-2"
            >
              <span aria-hidden="true" className="text-text-theme-muted">
                /
              </span>
              {renderFolder(folder)}
            </li>
          ))}
        </ol>
      </nav>
      <div
        role="group"
        aria-label={`Folders In "${openPath}"`}
        className="flex min-w-0 flex-wrap items-center gap-2"
      >
        {folderButtons}
        {newFolder}
      </div>
    </>
  );
}
