import React, { useCallback, useLayoutEffect, useRef } from 'react';

import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { useUnitStore, useUnitStoreApi } from '@/stores/useUnitStore';
import {
  captureEquipmentMutationPolicy,
  matchesEquipmentMutationPolicy,
} from '@/utils/construction/equipmentMutationPolicy';

import { useCustomizerConfirmation } from '../dialogs/CustomizerConfirmationProvider';

export function OverviewOmniControls({
  readOnly,
}: {
  readonly readOnly: boolean;
}): React.ReactElement {
  // OmniMech state and actions
  const isOmni = useUnitStore((s) => s.isOmni);
  const setIsOmni = useUnitStore((s) => s.setIsOmni);
  const unitStore = useUnitStoreApi();
  const { requestConfirmation } = useCustomizerConfirmation();
  const committed = useRef<{
    readonly unitStore: typeof unitStore;
    readonly readOnly: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    committed.current = { unitStore, readOnly };
  });

  const handleResetChassis = useCallback(() => {
    const requested = committed.current;
    if (!requested || requested.readOnly) return;
    const snapshot = requested.unitStore.getState();
    if (!snapshot.isOmni) return;
    const policies = captureEquipmentMutationPolicy(snapshot.equipment);
    requestConfirmation({
      title: 'Reset chassis?',
      message:
        'Reset to base chassis configuration? This will remove all pod-mounted equipment.',
      confirmLabel: 'Reset Chassis',
      isCurrent: () => {
        const current = committed.current;
        if (
          !current ||
          current.readOnly ||
          current.unitStore !== requested.unitStore
        )
          return false;
        const state = current.unitStore.getState();
        return (
          state.id === snapshot.id &&
          state.isOmni &&
          matchesEquipmentMutationPolicy(policies, state.equipment)
        );
      },
      onConfirm: () => committed.current?.unitStore.getState().resetChassis(),
    });
  }, [requestConfirmation]);

  return (
    <div
      className="border-border-theme-subtle bg-surface-deep/35 flex flex-wrap items-center gap-x-1 gap-y-2 rounded border px-3 py-1"
      data-testid="omnimech-section"
    >
      <Checkbox
        id="omniMech"
        label="OmniMech"
        checked={isOmni}
        onChange={setIsOmni}
        disabled={readOnly}
        data-testid="omnimech-checkbox"
      />
      {/* One muted hint style, the same as "(Optional)". */}
      <span className="text-text-theme-muted text-sm">
        (Modular equipment pods)
      </span>
      {isOmni && !readOnly && (
        <Button
          type="button"
          size="compact"
          variant="secondary"
          onClick={handleResetChassis}
          className="sm:ml-auto"
          data-testid="reset-chassis-button"
        >
          Reset Chassis
        </Button>
      )}
    </div>
  );
}
