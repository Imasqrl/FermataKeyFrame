const DB_NAME = "fermata-keyframe-playlist";
const STORE = "recordings";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Playlist storage is blocked by another tab."));
  });
}

async function transaction(mode, run) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let result;
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("Playlist storage was interrupted.")); };
    run(tx.objectStore(STORE), value => { result = value; });
  });
}

export function listRecordings() {
  return transaction("readonly", (store, done) => {
    const request = store.getAll();
    request.onsuccess = () => done(request.result.sort((a, b) => b.order - a.order));
  });
}

export function saveRecording(file) {
  const id = JSON.stringify([file.name, file.size, file.lastModified]);
  return transaction("readwrite", store => {
    const request = store.getAll();
    request.onsuccess = () => {
      const entries = request.result;
      const order = Math.max(Date.now(), ...entries.map(entry => entry.order + 1));
      store.put({ id, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified,
        blob: file.slice(), order });
      const others = entries.filter(entry => entry.id !== id).sort((a, b) => b.order - a.order);
      for (const entry of others.slice(4)) store.delete(entry.id);
    };
  });
}

export function removeRecording(id) {
  return transaction("readwrite", store => { store.delete(id); });
}

export function recordingFile(entry) {
  return new File([entry.blob], entry.name, { type: entry.type, lastModified: entry.lastModified });
}
