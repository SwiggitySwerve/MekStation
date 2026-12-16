/** @spec openspec/specs/record-sheet-export/spec.md */
import fs from 'node:fs';
import path from 'node:path';

import type { IMechRecordSheetData } from '@/types/printing';

import { getMmDataAssetService } from '@/services/assets/MmDataAssetService';

import assetConfig from '../../../../config/mm-data-assets.json';

/** Tests never download artwork. An explicit override also supports a read-only reference checkout. */
function installedArtwork(): string | undefined {
  const directory = path.resolve('public/record-sheets');
  const stamp = path.join(directory, 'mm-data-version.json');
  if (!fs.existsSync(stamp)) return undefined;
  const manifest: unknown = JSON.parse(fs.readFileSync(stamp, 'utf8'));
  if (
    manifest &&
    typeof manifest === 'object' &&
    'version' in manifest &&
    manifest.version === assetConfig.version
  )
    return directory;
  return undefined;
}

export const recordSheetAssets =
  process.env.RECORD_SHEET_PINNED_ASSETS ?? installedArtwork();

/** Minimal count-correct listed artwork for tests that do not need real contours. */
export function mockBipedPipSVG(
  url: string,
  structure?: IMechRecordSheetData['structure'],
): string {
  const match = url.match(/_(\d+)_Humanoid\.svg$/);
  const count = match
    ? Number(match[1])
    : structure?.locations.find(({ abbreviation }) =>
        url.endsWith(`_${abbreviation}.svg`),
      )?.points;
  if (!count) throw new Error(`Unexpected pip request: ${url}`);
  return `<svg xmlns="http://www.w3.org/2000/svg">${'<path d="M1,1h1"/>'.repeat(count)}</svg>`;
}

/**
 * Serve record-sheet SVG text through `MmDataAssetService.loadParsedSVG`.
 * The caller's production parser still validates the text. A path that
 * `read` declines (returns `undefined`) takes the real fetch path.
 */
export function serveRecordSheetSVG(
  read: (assetPath: string) => string | Promise<string> | undefined,
) {
  const service = getMmDataAssetService();
  const real = service.loadParsedSVG.bind(service);
  return jest
    .spyOn(service, 'loadParsedSVG')
    .mockImplementation(
      async <T>(assetPath: string, parse: (text: string) => T): Promise<T> => {
        const text = await read(assetPath);
        return text === undefined ? real(assetPath, parse) : parse(text);
      },
    );
}
