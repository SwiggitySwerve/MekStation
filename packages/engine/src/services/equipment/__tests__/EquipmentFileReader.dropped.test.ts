import { readJsonFile } from '../EquipmentFileReader';
import { EQUIPMENT_READ_ABORTED } from '../equipmentLoadAbort';

describe('readJsonFile when the browser drops a request', () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });

  it('asks once more and returns the file', async () => {
    const fetchMock = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [1] }) });
    global.fetch = fetchMock;

    await expect(readJsonFile('a.json', '/data')).resolves.toEqual({
      items: [1],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Background data must not go ahead of the code of the page on screen.
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/data/a.json',
      expect.objectContaining({ priority: 'low' }),
    );
  });

  it('does not ask again once the page is going away', async () => {
    const page = new AbortController();
    const fetchMock = jest.fn(() => {
      page.abort();
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(readJsonFile('a.json', '/data', page.signal)).resolves.toBe(
      EQUIPMENT_READ_ABORTED,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
