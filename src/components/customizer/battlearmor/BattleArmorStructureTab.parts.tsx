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

import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';

import { customizerStyles as cs } from '../styles';

const MOTION_TYPE_OPTIONS = [
  SquadMotionType.FOOT,
  SquadMotionType.JUMP,
  SquadMotionType.VTOL,
  SquadMotionType.UMU,
];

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
    <div className={cs.panel.main}>
      <h3 className={cs.text.sectionTitle}>Movement</h3>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div>
          <label htmlFor="ba-motion-type" className={cs.text.label}>
            Motion Type
          </label>
          <select
            id="ba-motion-type"
            value={motionType}
            onChange={(e) =>
              !readOnly && setMotionType(e.target.value as SquadMotionType)
            }
            disabled={readOnly}
            className={cs.select.full}
          >
            {MOTION_TYPE_OPTIONS.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ba-ground-mp" className={cs.text.label}>
            Ground MP
          </label>
          <input
            id="ba-ground-mp"
            type="number"
            value={groundMP}
            onChange={(e) => !readOnly && setGroundMP(Number(e.target.value))}
            disabled={readOnly}
            min={0}
            max={5}
            className={cs.input.full}
          />
        </div>
        <div>
          <label htmlFor="ba-jump-mp" className={cs.text.label}>
            Jump MP
          </label>
          <input
            id="ba-jump-mp"
            type="number"
            value={jumpMP}
            onChange={(e) => !readOnly && setJumpMP(Number(e.target.value))}
            disabled={readOnly}
            min={0}
            max={7}
            className={cs.input.full}
          />
        </div>
        <div>
          <label htmlFor="ba-umu-mp" className={cs.text.label}>
            UMU MP
          </label>
          <input
            id="ba-umu-mp"
            type="number"
            value={umuMP}
            onChange={(e) => !readOnly && setUmuMP(Number(e.target.value))}
            disabled={readOnly}
            min={0}
            max={5}
            className={cs.input.full}
          />
        </div>
      </div>
      <div className={cs.layout.divider}>
        <label
          htmlFor="ba-mechanical-jump-boosters"
          className="flex min-h-11 cursor-pointer items-center gap-2"
        >
          <input
            id="ba-mechanical-jump-boosters"
            type="checkbox"
            checked={hasMechanicalJumpBoosters}
            onChange={(e) =>
              !readOnly && setMechanicalJumpBoosters(e.target.checked)
            }
            disabled={readOnly}
            className="border-border-theme bg-surface-raised focus-visible:ring-accent rounded focus-visible:ring-2 focus-visible:outline-none"
          />
          <span className="text-text-theme-primary text-sm">
            Mechanical Jump Boosters
          </span>
        </label>
      </div>
    </div>
  );
}
