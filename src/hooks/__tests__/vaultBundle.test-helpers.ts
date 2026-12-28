import type { IShareableBundle } from '@/types/vault';

export const createMockBundle = (): IShareableBundle => ({
  metadata: {
    version: '1.0.0',
    contentType: 'unit',
    itemCount: 1,
    author: {
      displayName: 'Test Author',
      publicKey: 'abc123',
      friendCode: 'TEST-1234',
    },
    createdAt: '2024-01-01T00:00:00Z',
    appVersion: '0.1.0',
  },
  payload: JSON.stringify([{ id: 'unit-1', name: 'Test Unit' }]),
  signature: 'test-signature',
});
