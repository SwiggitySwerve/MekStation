/**
 * Equipment Catalog API
 *
 * Get all equipment organized by category.
 *
 * GET /api/equipment/catalog - Get all equipment
 * GET /api/equipment/catalog?type=weapons - Get only weapons
 * GET /api/equipment/catalog?type=ammunition - Get only ammunition
 * GET /api/equipment/catalog?countOnly=true - Get only the count
 *
 * Response includes metadata about the data source:
 * - dataSource: 'json' | 'fallback' - indicates whether JSON files or hardcoded constants were used
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { catalogFlag } from '@/api-routes/catalogRoute';
import {
  rejectNonGetDataRequest as rejectEquipmentCatalogNonGet,
  sendLoggedSuccessApiError,
  type ApiDataResponse,
} from '@/api-routes/routeHelpers';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';

type EquipmentCatalogApiResponse = ApiDataResponse & {
  /** Data source used: 'json' for runtime-loaded JSON, 'fallback' for hardcoded constants */
  dataSource?: 'json' | 'fallback';
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<EquipmentCatalogApiResponse>,
): Promise<void> {
  if (rejectEquipmentCatalogNonGet(req, res)) return;

  const countOnly = catalogFlag(req.query.countOnly, false);
  if (countOnly === undefined) {
    res
      .status(400)
      .json({ success: false, error: 'Invalid countOnly parameter' });
    return;
  }

  try {
    // Initialize equipment loader (loads from JSON with fallback to hardcoded)
    // This is idempotent - subsequent calls return immediately
    await getEquipmentLookupService().initialize();

    const { type, search } = req.query;

    let data: readonly { readonly name: string }[];

    // Filter by type if specified
    if (type === 'weapons') {
      data = getEquipmentLookupService().getAllWeapons();
    } else if (type === 'ammunition') {
      data = getEquipmentLookupService().getAllAmmunition();
    } else {
      data = getEquipmentLookupService().getAllEquipment();
    }

    // Apply search filter if provided
    if (search && typeof search === 'string') {
      const searchLower = search.toLowerCase();
      data = data.filter((item) =>
        item.name.toLowerCase().includes(searchLower),
      );
    }

    return res.status(200).json({
      success: true,
      ...(!countOnly && { data }),
      count: data.length,
      dataSource: getEquipmentLookupService().getDataSource(),
    });
  } catch (error) {
    sendLoggedSuccessApiError(res, 'Equipment Catalog API error:', error);
    return;
  }
}
