import { mintToken } from '../playerToken';

it('names the failure in plain words when the refusal is not JSON', async () => {
  global.fetch = jest.fn(async () => ({
    ok: false,
    status: 502,
    json: async () => {
      throw new SyntaxError('Unexpected token <');
    },
  })) as unknown as typeof fetch;

  await expect(mintToken('secret')).rejects.toThrow(
    'You could not be signed in.',
  );
});
