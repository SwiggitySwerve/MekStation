import { mintToken } from '../playerToken';

it('reports the status of a refusal whose body is not JSON', async () => {
  global.fetch = jest.fn(async () => ({
    ok: false,
    status: 502,
    json: async () => {
      throw new SyntaxError('Unexpected token <');
    },
  })) as unknown as typeof fetch;

  await expect(mintToken('secret')).rejects.toThrow('HTTP 502');
});
