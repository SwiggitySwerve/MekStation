/** A pair has two independent contacts on the same original print.
 * Shell indices in the upper and lower motion groups are separate.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool } from './heldTool';

type Tool = Omit<IHeldTool, 'tool' | 'body' | 'originalTool'>;

const shellId = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export function pairedWristKind(kind: string): kind is 'claw' | 'lance' {
  return kind === 'claw' || kind === 'lance';
}

/** Same rule at selection and at the worker boundary. A broken pair
 * cannot satisfy either stock line, even when one half looks valid. */
export function complementaryTools(a: Tool, b: Tool): boolean {
  if (
    !pairedWristKind(a.equipmentId) ||
    a.equipmentId !== b.equipmentId ||
    a.owner !== S.LEFT_FOREARM ||
    a.location !== L.LEFT_ARM ||
    b.owner !== S.RIGHT_FOREARM ||
    b.location !== L.RIGHT_ARM ||
    !a.instanceId ||
    !b.instanceId ||
    a.instanceId === b.instanceId ||
    a.modelId !== b.modelId ||
    a.level !== b.level ||
    a.sourceHash !== b.sourceHash ||
    a.inputHash !== b.inputHash
  )
    return false;
  const shells = new Set<number>();
  const lance = a.equipmentId === 'lance';
  for (const tool of [a, b]) {
    if (
      tool.fastener !== undefined ||
      tool.adjustment !== undefined ||
      tool.sourceToFit !== undefined ||
      !Array.isArray(tool.shells) ||
      tool.shells.length !== (lance ? 1 : 7) ||
      tool.shell !== tool.shells[0] ||
      (lance ? !shellId(tool.shaft) : tool.shaft !== undefined)
    )
      return false;
    for (const shell of tool.shells) {
      if (!shellId(shell) || shells.has(shell)) return false;
      shells.add(shell);
    }
  }
  return !lance || a.shaft !== b.shaft;
}
