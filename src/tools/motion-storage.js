'use strict';

window.PingpongMotionStorage = (function () {
  const storeName = 'actions';
  let database;

  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('pingpong-motion-history', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName, {keyPath: 'id'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return database;
  }

  async function transaction(mode, start) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let result;
      const tx = db.transaction(storeName, mode);
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('记录事务已中断'));
      start(tx.objectStore(storeName), value => { result = value; });
    });
  }

  function save(records) {
    return transaction('readwrite', store => records.forEach(record => store.add(record)));
  }

  function importRecords(records) {
    return transaction('readwrite', (store, result) => {
      let added = 0;
      for (const record of new Map(records.map(record => [record.id, record])).values()) {
        const find = store.getKey(record.id);
        find.onsuccess = () => {
          if (find.result === undefined) {
            store.add(record);
            result(++added);
          }
        };
      }
      result(0);
    });
  }

  function recent(before, limit) {
    return transaction('readonly', (store, result) => {
      const records = [];
      result(records);
      const query = before ? IDBKeyRange.upperBound(before, true) : null;
      const request = store.openCursor(query, 'prev');
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        records.push(cursor.value);
        if (records.length < limit) cursor.continue();
      };
    });
  }

  function all() {
    return transaction('readonly', (store, result) => {
      const request = store.getAll();
      request.onsuccess = () => result(request.result);
    });
  }

  function confirm(id, actual) {
    return transaction('readwrite', (store, result) => {
      const request = store.get(id);
      request.onsuccess = () => {
        const record = request.result;
        if (!record) return;
        record.actual = actual;
        store.put(record);
        result(record);
      };
    });
  }

  function createRecorder(source) {
    const error = () => {
      const message = document.getElementById('motion-storage-error');
      if (message) message.hidden = false;
    };
    open().catch(error);
    return PingpongMotionRecords.createRecorder({source, save, onError: error});
  }

  return {createRecorder, recent, all, confirm, importRecords};
})();
