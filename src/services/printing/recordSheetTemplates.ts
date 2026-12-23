/**
 * Record Sheet Constants
 *
 * Template paths and configuration constants for record sheet generation.
 */

import {
  getMmDataAssetService,
  MechConfiguration,
  PaperSize as AssetPaperSize,
} from '@/services/assets/MmDataAssetService';

export const SVG_TEMPLATES = {
  biped: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.BIPED,
    AssetPaperSize.LETTER,
  ),
  quad: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.QUAD,
    AssetPaperSize.LETTER,
  ),
  tripod: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.TRIPOD,
    AssetPaperSize.LETTER,
  ),
  lam: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.LAM,
    AssetPaperSize.LETTER,
  ),
  quadvee: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.QUADVEE,
    AssetPaperSize.LETTER,
  ),
} as const;

export const SVG_TEMPLATES_A4 = {
  biped: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.BIPED,
    AssetPaperSize.A4,
  ),
  quad: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.QUAD,
    AssetPaperSize.A4,
  ),
  tripod: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.TRIPOD,
    AssetPaperSize.A4,
  ),
  lam: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.LAM,
    AssetPaperSize.A4,
  ),
  quadvee: getMmDataAssetService().getRecordSheetTemplatePath(
    MechConfiguration.QUADVEE,
    AssetPaperSize.A4,
  ),
} as const;
