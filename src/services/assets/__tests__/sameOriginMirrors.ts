/** Supply allowed browser mirrors in the first configuration response. */
export function useSameOriginMirrors(request: jest.Mock): void {
  request.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ cdnBase: '/cdn', rawBase: '/raw' }),
  });
}
