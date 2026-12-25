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

function templatesFor(paper: AssetPaperSize) {
  const path = (configuration: MechConfiguration) =>
    getMmDataAssetService().getRecordSheetTemplatePath(configuration, paper);
  return {
    biped: path(MechConfiguration.BIPED),
    quad: path(MechConfiguration.QUAD),
    tripod: path(MechConfiguration.TRIPOD),
    lam: path(MechConfiguration.LAM),
    quadvee: path(MechConfiguration.QUADVEE),
  } as const;
}

export const SVG_TEMPLATES = templatesFor(AssetPaperSize.LETTER);
export const SVG_TEMPLATES_A4 = templatesFor(AssetPaperSize.A4);
