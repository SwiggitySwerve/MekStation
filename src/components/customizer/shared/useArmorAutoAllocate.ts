import type { StoreApi } from 'zustand';

import { useCallback, useLayoutEffect, useRef } from 'react';
import { shallow } from 'zustand/vanilla/shallow';

import { useCustomizerConfirmation } from '../dialogs/CustomizerConfirmationProvider';

const always = () => true;

interface ArmorAutoAllocateState {
  readonly armorAllocation: object;
  readonly autoAllocateArmor: () => void;
}

/**
 * Spreads the paid armor over the locations. Points placed by hand are only
 * overwritten after a yes, and only while every fact in `designFacts` is still
 * the one the question was about. `designFacts` and `canAutoAllocate` must be
 * stable functions.
 */
export function useArmorAutoAllocate<TState extends ArmorAutoAllocateState>(
  storeApi: StoreApi<TState>,
  designFacts: (state: TState) => Readonly<Record<string, unknown>>,
  canAutoAllocate: (state: TState) => boolean = always,
): () => void {
  const committedStore = useRef(storeApi);
  useLayoutEffect(() => {
    committedStore.current = storeApi;
  }, [storeApi]);
  const { requestConfirmation } = useCustomizerConfirmation();
  return useCallback(() => {
    const state = storeApi.getState();
    if (!canAutoAllocate(state)) return;
    if (
      !Object.values(state.armorAllocation).some((value) => (value ?? 0) > 0)
    ) {
      state.autoAllocateArmor();
      return;
    }
    const requested = {
      ...designFacts(state),
      armorAllocation: state.armorAllocation,
    };
    requestConfirmation({
      title: 'Auto-allocate armor?',
      message:
        'Auto-allocate will overwrite your current armor distribution. Continue?',
      confirmLabel: 'Auto-Allocate',
      isCurrent: () => {
        if (committedStore.current !== storeApi) return false;
        const current = storeApi.getState();
        const facts: Readonly<Record<string, unknown>> = {
          ...designFacts(current),
          armorAllocation: current.armorAllocation,
        };
        return (
          Object.entries(requested).every(([key, value]) =>
            shallow(value, facts[key]),
          ) && canAutoAllocate(current)
        );
      },
      onConfirm: () => storeApi.getState().autoAllocateArmor(),
    });
  }, [requestConfirmation, storeApi, designFacts, canAutoAllocate]);
}
