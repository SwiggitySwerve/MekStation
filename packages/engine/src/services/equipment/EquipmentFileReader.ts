import { getBrowserPage } from '@/utils/browserPage';
import { OFFICIAL_EQUIPMENT_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { logger } from '@/utils/logger';

const isServer = getBrowserPage() === undefined;

export async function readJsonFile<T>(
  filePath: string,
  basePath: string,
): Promise<T | null> {
  if (isServer) {
    try {
      const fs = await import('fs').then((m) => m.promises);
      const path = await import('path');

      const publicDir = path.resolve(process.cwd(), 'public');
      const cleanBasePath = basePath.replace(/^\/+/, '');
      const cleanFilePath = filePath.replace(/^\/+/, '');
      const pathSegments = [publicDir, cleanBasePath, cleanFilePath].filter(
        Boolean,
      );
      const fullPath = path.resolve(...pathSegments);

      const content = await fs.readFile(fullPath, 'utf-8');
      return JSON.parse(content) as T;
    } catch (error) {
      logger.warn(
        `[EquipmentLoaderService] Server-side read failed for ${filePath}:`,
        error,
      );
      return null;
    }
  }

  // Compiled into the code that calls this, so there is nothing to fetch.
  return (OFFICIAL_EQUIPMENT_FILES[filePath] as T | undefined) ?? null;
}
