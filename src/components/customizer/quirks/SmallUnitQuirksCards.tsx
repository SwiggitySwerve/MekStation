import React from 'react';

import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { useInfantryStore } from '@/stores/useInfantryStore';
import { useProtoMechStore } from '@/stores/useProtoMechStore';
import {
  offeredBattleArmorQuirks,
  offeredProtoMechQuirks,
} from '@/utils/serialization/designQuirkRules';
import { smallUnitQuirks } from '@/utils/serialization/smallUnitQuirks';

import { QuirkEditorCard } from './QuirkEditorCard';

interface ISmallUnitQuirksCardProps {
  readonly readOnly: boolean;
}

export function BattleArmorQuirksCard({
  readOnly,
}: ISmallUnitQuirksCardProps): React.ReactElement | null {
  const { quirks = [], weaponQuirks } = smallUnitQuirks({
    quirks: useBattleArmorStore((s) => s.quirks),
    weaponQuirks: useBattleArmorStore((s) => s.weaponQuirks),
    librarySource: useBattleArmorStore((s) => s.librarySource),
  });
  const addQuirk = useBattleArmorStore((s) => s.addQuirk);
  const removeQuirk = useBattleArmorStore((s) => s.removeQuirk);
  const removeWeaponQuirk = useBattleArmorStore((s) => s.removeWeaponQuirk);
  return (
    <QuirkEditorCard
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      offered={offeredBattleArmorQuirks(quirks)}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      onRemoveWeapon={removeWeaponQuirk}
    />
  );
}

/** MegaMek allows conventional infantry no quirk: carried ones can only go. */
export function InfantryQuirksCard({
  readOnly,
}: ISmallUnitQuirksCardProps): React.ReactElement | null {
  const { quirks = [], weaponQuirks } = smallUnitQuirks({
    quirks: useInfantryStore((s) => s.quirks),
    weaponQuirks: useInfantryStore((s) => s.weaponQuirks),
    librarySource: useInfantryStore((s) => s.librarySource),
  });
  const addQuirk = useInfantryStore((s) => s.addQuirk);
  const removeQuirk = useInfantryStore((s) => s.removeQuirk);
  const removeWeaponQuirk = useInfantryStore((s) => s.removeWeaponQuirk);
  return (
    <QuirkEditorCard
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      onRemoveWeapon={removeWeaponQuirk}
    />
  );
}

export function ProtoMechQuirksCard({
  readOnly,
}: ISmallUnitQuirksCardProps): React.ReactElement | null {
  const { quirks = [], weaponQuirks } = smallUnitQuirks({
    quirks: useProtoMechStore((s) => s.quirks),
    weaponQuirks: useProtoMechStore((s) => s.weaponQuirks),
    librarySource: useProtoMechStore((s) => s.librarySource),
  });
  const addQuirk = useProtoMechStore((s) => s.addQuirk);
  const removeQuirk = useProtoMechStore((s) => s.removeQuirk);
  const removeWeaponQuirk = useProtoMechStore((s) => s.removeWeaponQuirk);
  return (
    <QuirkEditorCard
      readOnly={readOnly}
      quirks={quirks}
      weaponQuirks={weaponQuirks}
      offered={offeredProtoMechQuirks(quirks)}
      onAdd={addQuirk}
      onRemove={removeQuirk}
      onRemoveWeapon={removeWeaponQuirk}
    />
  );
}
