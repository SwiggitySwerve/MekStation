import { Badge, Card, CardSection } from '@/components/ui';
import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { enumWords } from '@/pages-modules/units/unitWords';
import { formatEquipmentName } from '@/services/conversion/MTFExportHelpers';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { type IUnitDetails } from '@/types/pages';

/** Weapon families written in capitals, where only the id gives a name. */
const ACRONYMS =
  /\b(?:ac|ams|ap|atm|ba|ecm|er|hag|lb|lrm|lrt|mml|mrm|ppc|srm|srt|tag)\b/gi;

/** The catalog's name, else the unit file's own, else words from the id. */
function equipmentName(mount: {
  readonly id: string;
  readonly name?: string;
}): string {
  return (
    getEquipmentLookupService().getById(mount.id)?.name ??
    mount.name ??
    formatEquipmentName(mount.id).replace(ACRONYMS, (word) =>
      word.toUpperCase(),
    )
  );
}

export function UnitEquipmentCard({
  unit,
}: {
  readonly unit: IUnitDetails;
}): React.ReactElement | null {
  // Loads the equipment catalog and renders again once it is ready.
  useEquipmentRegistry();
  if (!unit.equipment || unit.equipment.length === 0) return null;

  return (
    <Card variant="dark" className="mb-6 overflow-hidden">
      <CardSection title="Equipment" />
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-surface-base/50">
            <tr className="text-text-theme-secondary text-left text-xs">
              <th className="px-4 py-2 font-medium">Equipment</th>
              <th className="px-4 py-2 font-medium">Location</th>
              <th className="px-4 py-2 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-border-theme/50 divide-y">
            {unit.equipment.map((eq, index) => (
              <tr key={index} className="hover:bg-surface-raised/20">
                <td className="text-text-theme-primary px-4 py-3">
                  {equipmentName(eq)}
                </td>
                <td className="text-text-theme-primary px-4 py-3">
                  {enumWords(eq.location)}
                </td>
                <td className="text-text-theme-secondary px-4 py-3 text-sm">
                  {eq.isRearMounted && (
                    <Badge variant="warning" size="sm">
                      Rear
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
