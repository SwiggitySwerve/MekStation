/**
 * Run from desktop/ after miniatures:fetch. The release asset credits the
 * models, and the licence lives in the model repository at that same tag.
 * Keep both together so the relative links work offline.
 */
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { IPackPin } from './fetch/types';

import pack from '../../config/miniature-packs.json';
import { parsePin } from './fetch/contract';
import { httpSource, type IHttpOptions } from './fetch/source';

export async function desktopNotices(
  pin: IPackPin,
  directory: string,
  options?: IHttpOptions,
): Promise<void> {
  const models = join(directory, 'miniatures');
  const repository = `https://raw.githubusercontent.com/${pin.repository}/refs/tags/${pin.tag}`;
  const credits = await httpSource(pin.baseUrl, options).read('CREDITS.md');
  const licence = await httpSource(repository, options).read('LICENSE.md');
  if (
    !credits.toString().includes('`' + pin.tag + '`') ||
    !licence.toString().trim()
  )
    throw new Error(`Missing or mismatched miniature notices for ${pin.tag}`);
  await mkdir(models, { recursive: true });
  await writeFile(join(models, 'CREDITS.md'), credits);
  await writeFile(join(models, 'LICENSE.md'), licence);
  for (const name of ['LICENSE', 'LICENSE.assets', 'LICENSE.code'])
    await copyFile(join(__dirname, '..', '..', name), join(directory, name));
}

if (require.main === module)
  void desktopNotices(parsePin(pack), '.tmp/licenses');
