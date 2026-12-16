/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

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
  const hint = React.useId();
  const disabled = readOnly || (linked && checked);
  return (
    <div>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => !disabled && change(e.target.checked)}
          disabled={disabled}
          aria-describedby={linked ? hint : undefined}
          className="border-border-theme bg-surface-raised rounded"
        />
        <span className="text-text-theme-primary text-sm">
          {ap ? 'Anti-Personnel Mount' : 'Modular Mount'}
        </span>
      </label>
      {linked && (
        <p id={hint} className="text-text-theme-secondary text-sm">
          Existing assignments are read-only here. Remove them on the Squad tab
          before turning off the mount.
        </p>
      )}
    </div>
  );
}
