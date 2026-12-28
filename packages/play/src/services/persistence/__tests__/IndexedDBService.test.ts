import { IDBFactory } from 'fake-indexeddb';

import { StorageError } from '@/services/core/errors';
import {
  IndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';

// jsdom has no structuredClone, which fake-indexeddb copies values with.
if (typeof globalThis.structuredClone === 'undefined') {
  globalThis.structuredClone = <T>(value: T): T =>
    JSON.parse(JSON.stringify(value)) as T;
}

/** A request that reports an error right after its handlers are attached. */
function failingRequest(message: string) {
  const request = {
    error: new Error(message),
    onsuccess: null as ((event: Event) => void) | null,
    onerror: null as ((event: Event) => void) | null,
    onupgradeneeded: null,
  };
  setTimeout(() => request.onerror?.(new Event('error')), 0);
  return request;
}

/** Makes every later store request on the open database fail. */
function failStoreRequests(service: IndexedDBService): void {
  const fail = () => failingRequest('Mock error');
  jest.spyOn(service['db']!, 'transaction').mockReturnValue({
    objectStore: () => ({ put: fail, get: fail, delete: fail, getAll: fail }),
  } as unknown as IDBTransaction);
}

describe('IndexedDBService', () => {
  let service: IndexedDBService;

  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    service = new IndexedDBService();
  });

  afterEach(() => {
    service.close();
  });

  describe('initialize', () => {
    it('should return immediately if already initialized', async () => {
      const open = jest.spyOn(indexedDB, 'open');
      await service.initialize();
      await service.initialize();
      expect(open).toHaveBeenCalledTimes(1);
      open.mockRestore();
    });

    it('should return same promise if initialization in progress', async () => {
      const open = jest.spyOn(indexedDB, 'open');
      const promise1 = service.initialize();
      const promise2 = service.initialize();
      // Both calls should complete without error
      await Promise.all([promise1, promise2]);
      // After both complete, the service should be initialized
      expect(open).toHaveBeenCalledTimes(1);
      expect(service['db']).not.toBeNull();
      open.mockRestore();
    });

    it('should handle database open errors', async () => {
      const open = jest
        .spyOn(indexedDB, 'open')
        .mockImplementation(
          () => failingRequest('Database error') as unknown as IDBOpenDBRequest,
        );

      await expect(service.initialize()).rejects.toThrow(StorageError);

      open.mockRestore();
    });
  });

  describe('put', () => {
    it('should store a value', async () => {
      await service.initialize();
      const value = { id: '1', name: 'Test Unit' };

      await service.put(STORES.CUSTOM_UNITS, 'unit-1', value);

      const retrieved = await service.get(STORES.CUSTOM_UNITS, 'unit-1');
      expect(retrieved).toEqual(value);
    });

    it('should throw if database not initialized', async () => {
      await expect(service.put(STORES.CUSTOM_UNITS, 'key', {})).rejects.toThrow(
        StorageError,
      );
    });
  });

  describe('get', () => {
    it('should return undefined for non-existent key', async () => {
      await service.initialize();

      const retrieved = await service.get(STORES.CUSTOM_UNITS, 'non-existent');

      expect(retrieved).toBeUndefined();
    });

    it('should throw if database not initialized', async () => {
      await expect(service.get(STORES.CUSTOM_UNITS, 'key')).rejects.toThrow(
        StorageError,
      );
    });
  });

  describe('update', () => {
    it('should store what next returns for the current value', async () => {
      await service.initialize();
      await service.put(STORES.CUSTOM_UNITS, 'unit-1', { hits: 1 });

      await service.update<{ hits: number }>(
        STORES.CUSTOM_UNITS,
        'unit-1',
        (current) => ({ hits: (current?.hits ?? 0) + 1 }),
      );

      expect(await service.get(STORES.CUSTOM_UNITS, 'unit-1')).toEqual({
        hits: 2,
      });
    });
  });

  describe('delete', () => {
    it('should delete a stored value', async () => {
      await service.initialize();
      const value = { id: '1', name: 'Test Unit' };

      await service.put(STORES.CUSTOM_UNITS, 'unit-1', value);
      await service.delete(STORES.CUSTOM_UNITS, 'unit-1');

      const retrieved = await service.get(STORES.CUSTOM_UNITS, 'unit-1');
      expect(retrieved).toBeUndefined();
    });

    it('should throw if database not initialized', async () => {
      await expect(service.delete(STORES.CUSTOM_UNITS, 'key')).rejects.toThrow(
        StorageError,
      );
    });
  });

  describe('getAll', () => {
    it('should retrieve all values from store', async () => {
      await service.initialize();
      const unit1 = { id: '1', name: 'Unit 1' };
      const unit2 = { id: '2', name: 'Unit 2' };

      await service.put(STORES.CUSTOM_UNITS, 'unit-1', unit1);
      await service.put(STORES.CUSTOM_UNITS, 'unit-2', unit2);

      const all = await service.getAll(STORES.CUSTOM_UNITS);

      expect(all).toHaveLength(2);
      expect(all).toContainEqual(unit1);
      expect(all).toContainEqual(unit2);
    });

    it('should throw if database not initialized', async () => {
      await expect(service.getAll(STORES.CUSTOM_UNITS)).rejects.toThrow(
        StorageError,
      );
    });
  });

  describe('close', () => {
    it('should reset initialization promise', async () => {
      await service.initialize();
      service.close();

      // Should be able to re-initialize after close
      await service.initialize();
      // After reinitialize, db should be connected again
      expect(service['db']).not.toBeNull();
    });

    it('should handle close when database not initialized', () => {
      expect(() => service.close()).not.toThrow();
    });
  });

  describe('error handling', () => {
    it('should handle transaction errors in put', async () => {
      await service.initialize();

      failStoreRequests(service);

      await expect(
        service.put(STORES.CUSTOM_UNITS, 'test-key', {}),
      ).rejects.toThrow(StorageError);
    });

    it('should handle transaction errors in get', async () => {
      await service.initialize();

      failStoreRequests(service);

      await expect(
        service.get(STORES.CUSTOM_UNITS, 'test-key'),
      ).rejects.toThrow(StorageError);
    });

    it('should handle transaction errors in delete', async () => {
      await service.initialize();

      failStoreRequests(service);

      await expect(
        service.delete(STORES.CUSTOM_UNITS, 'test-key'),
      ).rejects.toThrow(StorageError);
    });

    it('should handle transaction errors in getAll', async () => {
      await service.initialize();

      failStoreRequests(service);

      await expect(service.getAll(STORES.CUSTOM_UNITS)).rejects.toThrow(
        StorageError,
      );
    });
  });

  describe('edge cases', () => {
    it('should handle all store types', async () => {
      await service.initialize();
      const testValue = { id: 'test' };

      await service.put(STORES.CUSTOM_UNITS, 'key1', testValue);
      await service.put(STORES.UNIT_METADATA, 'key2', testValue);
      await service.put(STORES.CUSTOM_FORMULAS, 'key3', testValue);

      expect(await service.get(STORES.CUSTOM_UNITS, 'key1')).toEqual(testValue);
      expect(await service.get(STORES.UNIT_METADATA, 'key2')).toEqual(
        testValue,
      );
      expect(await service.get(STORES.CUSTOM_FORMULAS, 'key3')).toEqual(
        testValue,
      );
    });
  });
});
