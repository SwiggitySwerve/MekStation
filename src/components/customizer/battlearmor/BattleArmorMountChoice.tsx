import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';

export type MountKind = 'ap' | 'modular';

export function BattleArmorMountChoice({
  kind,
  readOnly,
}: {
  kind: MountKind;
  readOnly: boolean;
}): React.ReactElement {
  const ap = kind === 'ap';
  const checked = useBattleArmorStore((s) =>
    ap ? s.hasAPMount : s.hasModularMount,
  );
  const change = useBattleArmorStore((s) =>
    ap ? s.setAPMount : s.setModularMount,
  );
  const linked = useBattleArmorStore(
    (s) => ap && s.equipment.some((item) => item.isAPMount),
  );
  const disabled = readOnly || (linked && checked);
  return (
    <Checkbox
      label={ap ? 'Anti-Personnel Mount' : 'Modular Mount'}
      description={
        linked
          ? 'Existing assignments are read-only here. Remove them on the Squad tab before turning off the mount.'
          : undefined
      }
      checked={checked}
      onChange={(next) => !disabled && change(next)}
      disabled={disabled}
    />
  );
}
