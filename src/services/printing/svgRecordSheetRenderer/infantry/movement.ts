/** @spec openspec/specs/record-sheet-export/spec.md */
import type { IInfantryRecordSheetData } from '@/types/printing';

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { lookupDeclaredInfantryMotion } from '@/utils/construction/infantry/infantryEffectiveFacts';
import { parseInfantryMount } from '@/utils/construction/infantry/infantryMounts';

interface IMovementLine {
  readonly mode: string;
  readonly mp: string;
}

/**
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878,
 * PrintInfantry.java:130-202,516-523. Conventional infantry with zero
 * walk MP has minimal ground movement (ConvInfantry.java:2823-2832,
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 */
export function infantryMovementLines(
  data: IInfantryRecordSheetData,
): readonly [IMovementLine, IMovementLine?] {
  const { movement } = data;
  if (!movement) return [{ mode: data.motiveType, mp: '-' }];
  const { declaration, groundMP, jumpMP, umuMP } = movement;
  const mount = declaration.startsWith('Beast:')
    ? parseInfantryMount(declaration)
    : undefined;
  const motion = lookupDeclaredInfantryMotion(
    mount?.movementMode ?? declaration,
  );
  if (!motion) return [{ mode: 'Unavailable', mp: '-' }];

  const ground = {
    mode: 'Ground',
    mp: groundMP === 0 ? '0*' : String(groundMP),
  };
  const primary = (mode: string, mp: string): IMovementLine => ({
    mode: mount ? `${mode} [beast: ${mount.name}]` : mode,
    mp,
  });
  switch (motion.motionType) {
    case SquadMotionType.JUMP:
      return [primary('Jump', String(jumpMP)), ground];
    case SquadMotionType.VTOL:
      return [
        primary(
          declaration.toLowerCase() === 'microlite'
            ? 'VTOL (Microlite)'
            : 'VTOL (Micro-copter)',
          String(jumpMP),
        ),
      ];
    case SquadMotionType.UMU: {
      const mp = String(umuMP ?? '-');
      if (motion.contractMotionType === 'SUBMARINE') {
        const line = primary('Mechanized SCUBA', mp);
        return groundMP > 0 ? [line, ground] : [line];
      }
      return [
        primary(
          declaration.toLowerCase() === 'motorized scuba'
            ? 'SCUBA (Motorized)'
            : 'SCUBA',
          mp,
        ),
      ];
    }
    case SquadMotionType.HOVER:
    case SquadMotionType.TRACKED:
    case SquadMotionType.WHEELED:
      return [primary(`Mechanized ${motion.motionType}`, ground.mp)];
    case SquadMotionType.MOTORIZED:
      return [primary('Motorized', String(groundMP))];
    default:
      return [primary(ground.mode, ground.mp)];
  }
}
