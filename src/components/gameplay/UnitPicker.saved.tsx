import { useRef, useState } from 'react';

import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { LoadingState, Notice } from '@/components/ui';
import { SavedDesignPicker } from '@/components/units/SavedDesignPicker';
import {
  listQuickGameSavedDesigns,
  loadQuickGameSavedDesign,
} from '@/services/units/quickGameSavedDesigns';

/** The player's own designs that can fight, ready to join one skirmish side. */
export function SkirmishSavedDesigns({
  selectedUnits,
  onAdd,
}: {
  readonly selectedUnits: readonly ISkirmishUnitSelection[];
  readonly onAdd: (selection: ISkirmishUnitSelection) => void;
}): React.ReactElement {
  const loading = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addDesign(id: string): Promise<void> {
    if (loading.current) return;
    loading.current = true;
    setPending(true);
    setError(null);
    try {
      const design = await loadQuickGameSavedDesign(id);
      onAdd({
        unitId: id,
        designation: design.name,
        tonnage: design.tonnage,
        bv: design.bv,
        pilot: null,
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The saved design could not be loaded.',
      );
    } finally {
      loading.current = false;
      setPending(false);
    }
  }

  return (
    <div className="border-border-theme-subtle mt-4 border-t pt-4">
      <SavedDesignPicker
        loadSavedDesignIndex={listQuickGameSavedDesigns}
        excluded={selectedUnits.map((unit) => unit.unitId)}
        onAdd={(_name, _tonnage, id) => void addDesign(id)}
      />
      {pending && <LoadingState message="Loading saved design…" />}
      <Notice>{error}</Notice>
    </div>
  );
}
