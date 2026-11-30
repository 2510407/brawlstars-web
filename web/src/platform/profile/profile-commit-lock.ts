const PROFILE_COMMIT_LOCK = { database: 'brawlstars.dev.profile-commit-lock.v1', version: 1, store: 'commit', key: 0 } as const;

export async function withProfileCommitLock(name: string, commit: () => void) {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    const result = await navigator.locks.request(name, () => {
      try { commit(); return { ok: true as const }; }
      catch (error) { return { ok: false as const, error }; }
    });
    if (!result.ok) throw result.error;
    return;
  }
  if (typeof indexedDB === 'undefined') throw new Error('Profile changes require Web Locks or IndexedDB. No profile change was saved.');
  await new Promise<void>((resolve, reject) => {
    let abandoned = false;
    const fail = (error: unknown) => { abandoned = true; reject(error); };
    let opening: IDBOpenDBRequest;
    try { opening = indexedDB.open(PROFILE_COMMIT_LOCK.database, PROFILE_COMMIT_LOCK.version); }
    catch { fail(new Error('Could not acquire the profile storage lock. No profile change was saved.')); return; }
    opening.onupgradeneeded = () => opening.result.createObjectStore(PROFILE_COMMIT_LOCK.store);
    opening.onerror = () => fail(new Error('Could not open the profile storage lock. No profile change was saved.'));
    opening.onblocked = () => fail(new Error('The profile storage lock is blocked by another tab. Reload before collecting.'));
    opening.onsuccess = () => {
      const database = opening.result;
      if (abandoned) { database.close(); return; }
      database.onversionchange = () => database.close();
      let transaction: IDBTransaction;
      try { transaction = database.transaction(PROFILE_COMMIT_LOCK.store, 'readwrite'); }
      catch { database.close(); fail(new Error('Could not start the profile storage lock. No profile change was saved.')); return; }
      let error: unknown, committed = false;
      const finish = () => { database.close(); if (committed) resolve(); else fail(error ?? new Error('Could not acquire the profile storage lock. No profile change was saved.')); };
      transaction.oncomplete = finish; transaction.onabort = finish;
      const request = transaction.objectStore(PROFILE_COMMIT_LOCK.store).get(PROFILE_COMMIT_LOCK.key);
      request.onsuccess = () => {
        try { commit(); committed = true; }
        catch (failure) { error = failure; transaction.abort(); }
      };
    };
  });
}
