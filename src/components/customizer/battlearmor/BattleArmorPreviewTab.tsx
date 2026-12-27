/**
 * BattleArmorPreviewTab — Preview tab body for the battle armor customizer
 *
 * Battle armor equivalent of the mech `PreviewTab`: reads ONLY the battle
 * armor store, builds an `IBattleArmorRecordSheetUnitInput` object, and wires
 * the Download-PDF / Print toolbar actions to `RecordSheetService`.
 */

import React, { useMemo, useState } from 'react';

import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { PaperSize } from '@/types/printing';

import { PreviewTabFrame } from '../preview/PreviewTabFrame';
import { useRecordSheetToolbarActions } from '../preview/RecordSheetCanvasPreview';
import { BattleArmorRecordSheetPreview } from './BattleArmorRecordSheetPreview';
import { buildBattleArmorUnitObject } from './buildBattleArmorUnitObject';

interface BattleArmorPreviewTabProps {
  /** Read-only mode (ignored for preview). */
  _readOnly?: boolean;
  /** CSS class name. */
  className?: string;
}

/**
 * Battle Armor Preview tab — toolbar + on-canvas record sheet for the active
 * battle armor squad. Mounted only inside a `BattleArmorStoreContext`.
 */
export function BattleArmorPreviewTab({
  _readOnly = false,
  className = '',
}: BattleArmorPreviewTabProps): React.ReactElement {
  const [paperSize, setPaperSize] = useState<PaperSize>(PaperSize.LETTER);

  const source = useBattleArmorStore((s) => s);

  const unitObject = useMemo(
    () => buildBattleArmorUnitObject({ ...source, source }),
    [source],
  );

  const toolbarActions = useRecordSheetToolbarActions(
    unitObject,
    paperSize,
    setPaperSize,
  );

  return (
    <PreviewTabFrame
      className={className}
      testId="battlearmor-preview-tab"
      toolbarActions={toolbarActions}
    >
      <BattleArmorRecordSheetPreview paperSize={paperSize} scale={0.75} />
    </PreviewTabFrame>
  );
}
