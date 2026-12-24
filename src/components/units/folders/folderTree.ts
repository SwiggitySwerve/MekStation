/**
 * Folders inside folders: what is in what. A folder view, and its count, takes
 * in everything filed in the folder or in any folder inside it, so that nothing
 * seems to vanish when it is filed a level down. The server keeps only each
 * folder's parent and its own items.
 */
import type { IUnitFolder } from './unitFolderApi';

/** The folder and the folders around it, the outermost first. */
export function folderTrail(
  folder: IUnitFolder,
  folders: readonly IUnitFolder[],
): IUnitFolder[] {
  const trail = [folder];
  let parentId = folder.parentId;
  while (parentId !== null) {
    const parent = folders.find((candidate) => candidate.id === parentId);
    if (!parent || trail.includes(parent)) break;
    trail.unshift(parent);
    parentId = parent.parentId;
  }
  return trail;
}

/**
 * The folders directly inside `parentId`; null gives the top level, which also
 * takes any folder whose parent no longer exists.
 */
export function childFolders(
  parentId: string | null,
  folders: readonly IUnitFolder[],
): IUnitFolder[] {
  return folders.filter((folder) =>
    parentId === null
      ? !folders.some((other) => other.id === folder.parentId)
      : folder.parentId === parentId,
  );
}

/** The folder and every folder inside it, at any depth. */
export function folderSubtree(
  folder: IUnitFolder,
  folders: readonly IUnitFolder[],
): IUnitFolder[] {
  const tree = [folder];
  // The list grows while it is walked, so each level adds the next.
  for (const inside of tree)
    tree.push(
      ...folders.filter(
        (child) => child.parentId === inside.id && !tree.includes(child),
      ),
    );
  return tree;
}
