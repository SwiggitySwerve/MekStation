import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

/**
 * Loads the official equipment catalog, the lookup service and the registry. The
 * suite supplies the `EquipmentFileReader` mock that reads the files from disk.
 */
export async function loadOfficialCatalogs(): Promise<void> {
  const loader = getEquipmentLoader();
  if (!loader.getIsLoaded()) {
    await loader.loadOfficialEquipment();
  }
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
}
