/** @spec openspec/specs/record-sheet-export/spec.md */
import type { IProtoMechRecordSheetData } from '@/types/printing';

/**
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878,
 * PrintProtoMek.java:91-102,181-188 and PrintEntity.java:907-928.
 */
export function protoMechMovementText(data: IProtoMechRecordSheetData): {
  run?: string;
  ground?: string;
  secondaryLabel: string;
  secondaryMP: string;
} {
  const { runMP, boostedRunMP } = data;
  return {
    run:
      runMP === undefined
        ? undefined
        : boostedRunMP !== undefined && boostedRunMP > runMP
          ? `${runMP} [${boostedRunMP}]`
          : String(runMP),
    ground: data.isGlider ? '1' : undefined,
    secondaryLabel: data.hasUMU ? 'Underwater:' : 'Jump:',
    secondaryMP: data.hasUMU ? String(data.umuMP ?? '-') : String(data.jumpMP),
  };
}
