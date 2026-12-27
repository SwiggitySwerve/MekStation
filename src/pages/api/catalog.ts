/**
 * Catalog API
 *
 * Main unit catalog endpoint for browsing and searching.
 * Returns the full unit index for client-side filtering, or an exact count-only
 * summary when `countOnly=true` (skipping BV enrichment and data serialization).
 *
 * GET /api/catalog - Get full unit index
 * GET /api/catalog?search=<query> - Search units by name
 * GET /api/catalog?countOnly=true - Get exact unit count without BV enrichment
 * GET /api/catalog?family=<family> - One unit family (default battlemechs), or all
 * GET /api/catalog?family=all&bvOnly=true - Battle Values alone, by unit reference
 * GET /api/catalog?includeBV=false - Return index entries without computing or including BV
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import {
  parseCatalogQuery,
  readCatalogResponse,
  type CatalogApiResponse,
} from '@/api-routes/catalogRoute';
import {
  rejectNonGetDataRequest as rejectCatalogNonGet,
  sendLoggedSuccessApiError,
} from '@/api-routes/routeHelpers.http';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<CatalogApiResponse>,
): Promise<void> {
  if (rejectCatalogNonGet(req, res)) return;
  const parsed = parseCatalogQuery(req.query);
  if (!parsed.ok) {
    return res.status(400).json({ success: false, error: parsed.error });
  }

  try {
    const payload = await readCatalogResponse(parsed.selection);
    return res.status(200).json(payload);
  } catch (error) {
    sendLoggedSuccessApiError(res, 'Catalog API error:', error);
    return;
  }
}
