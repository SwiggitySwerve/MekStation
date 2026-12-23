/**
 * Folder Manager Components
 *
 * Components for managing vault folders with sharing capabilities.
 * Includes folder list, create/edit dialogs, and sharing/items panels.
 */

export type {
  FolderListProps,
  FolderCreateDialogProps,
  FolderEditDialogProps,
  FolderSharePanelProps,
  FolderItemsPanelProps,
} from './folder-manager/FolderManagerTypes';

export { FolderList } from './folder-manager/FolderList';
export {
  FolderCreateDialog,
  FolderEditDialog,
} from './folder-manager/FolderDialogs';
export {
  FolderSharePanel,
  FolderItemsPanel,
} from './folder-manager/FolderPanels';

import {
  FolderCreateDialog as _FolderCreateDialog,
  FolderEditDialog as _FolderEditDialog,
} from './folder-manager/FolderDialogs';
import { FolderList as _FolderList } from './folder-manager/FolderList';
import {
  FolderSharePanel as _FolderSharePanel,
  FolderItemsPanel as _FolderItemsPanel,
} from './folder-manager/FolderPanels';

export const FolderManager = {
  FolderList: _FolderList,
  FolderCreateDialog: _FolderCreateDialog,
  FolderEditDialog: _FolderEditDialog,
  FolderSharePanel: _FolderSharePanel,
  FolderItemsPanel: _FolderItemsPanel,
};
