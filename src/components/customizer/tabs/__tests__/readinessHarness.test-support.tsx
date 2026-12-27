import type { TabInfo } from '@/stores/useTabManagerStore';

import { TargetedSaveUnitDialog } from '@/components/customizer/tabs/MultiUnitTabs';
import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';

/** A Begin save button beside the save dialog the controller drives. */
export function Harness({ tab }: { tab: TabInfo }) {
  const handlers = useDialogHandlers(jest.fn(), jest.fn(), () => tab);
  return (
    <>
      <button onClick={() => handlers.openSaveDialog(tab.id)}>
        Begin save
      </button>
      <TargetedSaveUnitDialog
        isOpen={handlers.saveDialog.isOpen}
        isSaving={handlers.isSaving}
        currentUnitId={handlers.saveDialog.tabId ?? undefined}
        initialChassis={handlers.saveDialog.chassis}
        initialVariant={handlers.saveDialog.variant}
        onSave={handlers.handleSaveDialogSave}
        onCancel={handlers.handleSaveDialogCancel}
      />
    </>
  );
}
