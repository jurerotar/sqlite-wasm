import { expect, test, vi } from 'vitest';
import init from '../browser';

test('bundler-friendly loader can reuse Wasm from Cross-Origin Storage', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const originalStorage = Object.getOwnPropertyDescriptor(navigator, 'crossOriginStorage');
  let cachedFile: File | undefined;
  const getFileHandle = vi.fn(
    async (
      _hash: { algorithm: string; value: string },
      options?: { create: boolean; origins: string },
    ) => {
      if (options?.create) {
        const chunks: BlobPart[] = [];
        return {
          createWritable: () =>
            new WritableStream<Uint8Array<ArrayBuffer>>({
              write(chunk) {
                chunks.push(chunk);
              },
              close() {
                cachedFile = new File(chunks, 'sqlite3.wasm');
              },
            }),
        };
      }
      if (!cachedFile) throw new DOMException('Cache miss', 'NotFoundError');
      return { getFile: () => cachedFile };
    },
  );
  Object.defineProperty(navigator, 'crossOriginStorage', {
    configurable: true,
    value: { getFileHandle },
  });

  try {
    const first = await init();
    expect(getFileHandle).toHaveBeenCalled();
    const file = await vi.waitFor(() => {
      if (!cachedFile) throw new Error('Wasm has not been stored');
      return cachedFile;
    });
    const [hash] = getFileHandle.mock.calls[0];
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const hex = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    expect(hash).toEqual({ algorithm: 'SHA-256', value: hex });
    expect(getFileHandle).toHaveBeenNthCalledWith(2, hash, { create: true, origins: '*' });
    const wasmFetches = () =>
      fetch.mock.calls.filter(([url]) => String(url).includes('sqlite3.wasm'));
    expect(wasmFetches()).toHaveLength(1);

    const second = await init();
    expect(second.version.libVersion).toBe(first.version.libVersion);
    expect(wasmFetches()).toHaveLength(1);
    expect(getFileHandle).toHaveBeenCalledTimes(3);

    Object.defineProperty(navigator, 'crossOriginStorage', { value: undefined });
    const third = await init();
    expect(third.version.libVersion).toBe(first.version.libVersion);
    expect(wasmFetches()).toHaveLength(2);
  } finally {
    fetch.mockRestore();
    if (originalStorage) Object.defineProperty(navigator, 'crossOriginStorage', originalStorage);
    else Reflect.deleteProperty(navigator, 'crossOriginStorage');
  }
});
