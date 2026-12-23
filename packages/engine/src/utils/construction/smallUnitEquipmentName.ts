/**
 * Display catalog names without changing a saved reference or a custom label.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { getEquipmentEntry } from './equipmentBVResolver';
import { isProtoQuadMeleeKey } from './protomech/systemEquipment';

function token(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/-registry$/, '');
}

export function smallUnitEquipmentName(
  name: string,
  equipmentId?: string,
): string {
  const key = token(name);
  if (!key) return name;
  const source = equipmentId ? token(equipmentId) : undefined;
  // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
  // MiscType.java:9442-9446. This variable-mass system has no fixed catalog entry.
  if (isProtoQuadMeleeKey(key) && (!source || isProtoQuadMeleeKey(source))) {
    return 'ProtoMech Quad Melee System';
  }
  const entry = getEquipmentEntry(equipmentId || name);
  if (!entry) return name;
  // A bare name may already be a display label. Only expand a known token.
  return key === source || key === token(entry.id) ? entry.name : name;
}
