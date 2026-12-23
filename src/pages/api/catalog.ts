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
 * GET /api/catalog?includeBV=false - Return index entries without computing or including BV
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import {
  parseCatalogQuery,
  readCatalogResponse,
  type CatalogApiResponse,
} from '@/pages-modules/api/catalogRoute';
import {
  rejectNonGetDataRequest as rejectCatalogNonGet,
  sendLoggedSuccessApiError,
} from '@/pages-modules/api/routeHelpers';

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
