/** @spec openspec/specs/record-sheet-export/spec.md */
import fs from 'node:fs';
import path from 'node:path';

import type { IMechRecordSheetData } from '@/types/printing';

import { getMmDataAssetService } from '@/services/assets/MmDataAssetService';

import assetConfig from '../../../../config/mm-data-assets.json';

/** Tests never download artwork. An explicit override also supports a read-only reference checkout. */
export function installedArtwork(directory: string): string | undefined {
  const stamp = path.join(directory, 'mm-data-version.json');
  if (!fs.existsSync(stamp)) return undefined;
  const manifest: unknown = JSON.parse(fs.readFileSync(stamp, 'utf8'));
  if (
    manifest &&
    typeof manifest === 'object' &&
    'version' in manifest &&
    manifest.version === assetConfig.version &&
    // Git tracks the stamp alone. A partial install must still expose missing files.
    assetConfig.directories.some((dir) =>
      fs.existsSync(path.join(directory, dir)),
    )
  )
    return directory;
  return undefined;
}

export const recordSheetAssets =
  process.env.RECORD_SHEET_PINNED_ASSETS ??
  installedArtwork(path.resolve('public/record-sheets'));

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
): jest.SpiedFunction<
  ReturnType<typeof getMmDataAssetService>['loadParsedSVG']
> {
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
