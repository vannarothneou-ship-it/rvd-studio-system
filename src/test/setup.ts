import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import * as rothvanSeed from "@/lib/rothvan-seed";
import { registerSeedModule } from "@/lib/store";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  const proto =
    typeof Storage !== "undefined" ? Storage.prototype : Object.prototype;
  const storage = Object.create(proto) as Storage & {
    __store: Map<string, string>;
  };
  storage.__store = store;

  if (typeof Storage !== "undefined") {
    Object.defineProperty(Storage.prototype, "length", {
      configurable: true,
      get(this: { __store?: Map<string, string> }) {
        return this.__store?.size ?? 0;
      },
    });
    Storage.prototype.clear = function clear(
      this: { __store?: Map<string, string> },
    ) {
      this.__store?.clear();
    };
    Storage.prototype.getItem = function getItem(
      this: { __store?: Map<string, string> },
      key: string,
    ) {
      return this.__store?.has(key) ? (this.__store.get(key) ?? null) : null;
    };
    Storage.prototype.key = function key(
      this: { __store?: Map<string, string> },
      index: number,
    ) {
      return this.__store ? (Array.from(this.__store.keys())[index] ?? null) : null;
    };
    Storage.prototype.removeItem = function removeItem(
      this: { __store?: Map<string, string> },
      key: string,
    ) {
      this.__store?.delete(key);
    };
    Storage.prototype.setItem = function setItem(
      this: { __store?: Map<string, string> },
      key: string,
      value: string,
    ) {
      this.__store?.set(key, String(value));
    };
  }
  return storage;
}

if (
  typeof globalThis.localStorage === "undefined" ||
  typeof globalThis.localStorage.clear !== "function"
) {
  const mem = createMemoryStorage();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: mem,
  });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: mem,
    });
  }
}

registerSeedModule(rothvanSeed);

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
