/**
 * Battle Armor Structure Tab — Movement & Propulsion Section
 *
 * Exposes controlled inputs for motion type, ground MP, jump/VTOL MP, UMU MP,
 * and Mechanical Jump Boosters bound to existing `useBattleArmorStore` actions.
 *
 * Pinned MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 * - `BAStructureTab.java:335-374,485-517`
 * - `BAEnhancementView.java:70,79,135,161-162`
 */

import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Input, Select } from '@/components/ui/Input';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';

import { EditorCard } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';

const MOTION_TYPE_OPTIONS = [
  SquadMotionType.FOOT,
  SquadMotionType.JUMP,
  SquadMotionType.VTOL,
  SquadMotionType.UMU,
].map((type) => ({ value: type, label: type }));

interface BattleArmorMovementSectionProps {
  readOnly?: boolean;
}

export function BattleArmorMovementSection({
  readOnly = false,
}: BattleArmorMovementSectionProps): React.ReactElement {
  const motionType = useBattleArmorStore((s) => s.motionType);
  const groundMP = useBattleArmorStore((s) => s.groundMP);
  const jumpMP = useBattleArmorStore((s) => s.jumpMP);
  const umuMP = useBattleArmorStore((s) => s.umuMP);
  const hasMechanicalJumpBoosters = useBattleArmorStore(
    (s) => s.hasMechanicalJumpBoosters,
  );

  const setMotionType = useBattleArmorStore((s) => s.setMotionType);
  const setGroundMP = useBattleArmorStore((s) => s.setGroundMP);
  const setJumpMP = useBattleArmorStore((s) => s.setJumpMP);
  const setUmuMP = useBattleArmorStore((s) => s.setUmuMP);
  const setMechanicalJumpBoosters = useBattleArmorStore(
    (s) => s.setMechanicalJumpBoosters,
  );

  return (
    <EditorCard title="Movement">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Select
          id="ba-motion-type"
          variant="compact"
          label="Motion Type"
          value={motionType}
          onChange={(e) =>
            !readOnly && setMotionType(e.target.value as SquadMotionType)
          }
          disabled={readOnly}
          options={MOTION_TYPE_OPTIONS}
        />
        <Input
          id="ba-ground-mp"
          variant="compact"
          label="Ground MP"
          type="number"
          value={groundMP}
          onChange={(e) => !readOnly && setGroundMP(Number(e.target.value))}
          disabled={readOnly}
          min={0}
          max={5}
        />
        <Input
          id="ba-jump-mp"
          variant="compact"
          label="Jump MP"
          type="number"
          value={jumpMP}
          onChange={(e) => !readOnly && setJumpMP(Number(e.target.value))}
          disabled={readOnly}
          min={0}
          max={7}
        />
        <Input
          id="ba-umu-mp"
          variant="compact"
          label="UMU MP"
          type="number"
          value={umuMP}
          onChange={(e) => !readOnly && setUmuMP(Number(e.target.value))}
          disabled={readOnly}
          min={0}
          max={5}
        />
      </div>
      <div className={cs.layout.divider}>
        <Checkbox
          id="ba-mechanical-jump-boosters"
          label="Mechanical Jump Boosters"
          checked={hasMechanicalJumpBoosters}
          onChange={(next) => !readOnly && setMechanicalJumpBoosters(next)}
          disabled={readOnly}
        />
      </div>
    </EditorCard>
  );
}
