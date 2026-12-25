import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import { failureText, PageDataFile } from '../pageDataFile';

describe('PageDataFile', () => {
  let root: string;
  let data: PageDataFile;
  const left = async () =>
    fs.readdir(path.join(root, 'page-data')).catch(() => []);
  const textOf = (page: number) =>
    data.use(page, async (file) => file && fs.readFile(file, 'utf8'));

  beforeEach(async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-page-'));
    data = new PageDataFile(root);
  });

  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  it('joins the parts and leaves nothing behind once they were used', async () => {
    await data.begin(1);
    for (const part of ['{"größe":', '"😀"', '}']) {
      expect(await data.add(1, part)).toEqual({ success: true });
    }
    expect(await textOf(1)).toBe('{"größe":"😀"}');
    expect(await left()).toEqual([]);
    expect(await textOf(1)).toBeNull();
  });

  it('removes the file also when its use fails', async () => {
    await data.begin(1);
    await expect(
      data.use(1, async () => {
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    expect(await left()).toEqual([]);
  });

  it('never offers parts after one was lost', async () => {
    await data.begin(1);
    await data.add(1, 'first');
    expect(await data.add(1, { not: 'text' })).toEqual({
      success: false,
      error: 'The page data could not be read.',
    });
    expect(await data.add(1, 'third')).toMatchObject({ success: false });
    expect(await textOf(1)).toBeNull();
    expect(await left()).toEqual([]);
  });

  it('starts anew for the page that begins last', async () => {
    await data.begin(1);
    await data.add(1, 'one');
    await data.begin(2);
    await data.add(2, 'two');
    expect(await data.add(1, 'more')).toEqual({
      success: false,
      error: 'Another MekStation window started an export.',
    });
    await data.drop(1);
    expect(await textOf(1)).toBeNull();
    expect(await textOf(2)).toBe('two');
  });

  it('drops an export given up, and clears what a crash left', async () => {
    await data.begin(1);
    await data.drop(1);
    expect(await left()).toEqual([]);
    await data.begin(1);
    expect(await left()).toHaveLength(1);
    await new PageDataFile(root).clear();
    expect(await left()).toEqual([]);
  });

  it('names a full disk in words', () => {
    const full = Object.assign(new Error('ENOSPC: no space left'), {
      code: 'ENOSPC',
    });
    expect(failureText(full)).toBe('The disk is full.');
    expect(failureText(new Error('other'))).toBe('other');
  });

  it('says what to do about a folder it cannot write to, and never the raw text', async () => {
    const target = path.join(root, 'gone', 'mine.zip');
    const error = await fs.writeFile(`${target}.part`, '').catch((e) => e);
    expect(failureText(error, target)).toBe(
      'MekStation cannot write there. Choose another folder.',
    );
    expect(failureText(error)).toBe(
      'MekStation could not use one of its files. Restart MekStation and try again.',
    );
    const sqlite = { code: 'ERR_SQLITE_ERROR', message: 'disk I/O error' };
    expect(failureText(sqlite)).toBe(
      'MekStation could not use one of its files. Restart MekStation and try again.',
    );
    expect(failureText({ ...sqlite, errcode: 13 })).toBe('The disk is full.');
  });
});
