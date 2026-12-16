// Cross-Origin Storage is optional. The first request can use COS, while a
// retry by SQLite's loader goes directly to the network.
function sqlite3WasmFetch(uri) {
  const fetchWasm = () => fetch(uri, { credentials: 'same-origin' });
  const storage = globalThis.navigator?.crossOriginStorage;
  const hash = { algorithm: 'SHA-256', value: '__WASM_SHA256__' };
  const fromStream = (stream) =>
    new Response(stream, { headers: { 'Content-Type': 'application/wasm' } });
  let firstRequest = true;

  return async () => {
    if (!firstRequest || !storage?.getFileHandle) return fetchWasm();
    firstRequest = false;

    try {
      const handle = await storage.getFileHandle(hash);
      const file = await handle.getFile();
      return fromStream(file.stream());
    } catch {
      // A cache miss or unavailable storage falls back to the network.
    }

    const response = await fetchWasm();
    if (!response.ok || !response.body) return response;
    const [compileStream, storeStream] = response.body.tee();
    // COS verifies the hash when pipeTo closes the writable stream.
    void (async () => {
      try {
        const handle = await storage.getFileHandle(hash, { create: true, origins: '*' });
        await storeStream.pipeTo(await handle.createWritable());
      } catch {
        void storeStream.cancel().catch(() => {});
      }
    })();
    return fromStream(compileStream);
  };
}
