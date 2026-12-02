// Node 25+ exposes an experimental global `localStorage` getter that throws/returns
// undefined without `--localstorage-file` (and shares one file across workers when
// set). Provide a clean, per-worker in-memory Storage implementation so jsdom and
// node tests never collide or fail on `localStorage.clear()`.
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      const k = String(key);
      return store.has(k) ? store.get(k)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(String(key));
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

const memLocal = createMemoryStorage();
const memSession = createMemoryStorage();

Object.defineProperty(globalThis, "localStorage", {
  value: memLocal,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, "sessionStorage", {
  value: memSession,
  configurable: true,
  writable: true,
});

if (typeof window !== "undefined") {
  Object.defineProperty(window, "localStorage", {
    value: memLocal,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, "sessionStorage", {
    value: memSession,
    configurable: true,
    writable: true,
  });
}
