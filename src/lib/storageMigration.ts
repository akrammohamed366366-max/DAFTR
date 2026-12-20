import { BRAND } from '../config/brand';

/**
 * One-time cleanup migration that removes legacy localStorage, sessionStorage,
 * Cache Storage, and IndexedDB entries (including old Firestore persistence caches)
 * that do not start with the "daftr-" prefix.
 */
export function runLegacyStorageMigration(): void {
  if (typeof window === 'undefined') return;

  try {
    if (localStorage.getItem(BRAND.migrationFlagKey) === '1') {
      return;
    }
  } catch {
    return;
  }

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && !key.startsWith(BRAND.storagePrefix)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted localStorage errors
  }

  try {
    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && !key.startsWith(BRAND.storagePrefix)) {
        sessionKeysToRemove.push(key);
      }
    }
    for (const key of sessionKeysToRemove) {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted sessionStorage errors
  }

  if (typeof caches !== 'undefined') {
    void caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => !name.startsWith(BRAND.storagePrefix))
            .map((name) => caches.delete(name))
        )
      )
      .catch(() => {
        // Ignore Cache Storage errors
      });
  }

  if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
    void indexedDB
      .databases()
      .then((databases) => {
        for (const dbInfo of databases) {
          if (dbInfo.name && !dbInfo.name.startsWith(BRAND.storagePrefix)) {
            indexedDB.deleteDatabase(dbInfo.name);
          }
        }
      })
      .catch(() => {
        // Ignore IndexedDB enumeration errors in unsupported browsers
      });
  }

  try {
    localStorage.setItem(BRAND.migrationFlagKey, '1');
  } catch {
    // Ignore storage quota errors
  }
}
