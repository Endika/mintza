export const memoryStorage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
};

type StorageMethod = 'getItem' | 'setItem' | 'removeItem';

/** A memory storage whose listed methods throw the given error, as a blocked or full one does. */
export const failingStorage = (failures: Partial<Record<StorageMethod, unknown>>): Storage => {
  const storage = memoryStorage();
  for (const method of Object.keys(failures) as StorageMethod[]) {
    storage[method] = () => {
      throw failures[method];
    };
  }
  return storage;
};

export const quotaExceeded = (): DOMException =>
  new DOMException('The quota has been exceeded.', 'QuotaExceededError');
