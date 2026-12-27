const DATABASE_NAME = "cuepilot-local-session";
const DATABASE_VERSION = 1;
const SESSION_STORE = "session";
const AUDIO_STORE = "audio";
const SESSION_KEY = "current";

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error("This browser does not support local session storage."));
  }

  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.addEventListener("upgradeneeded", () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SESSION_STORE)) {
        database.createObjectStore(SESSION_STORE);
      }
      if (!database.objectStoreNames.contains(AUDIO_STORE)) {
        database.createObjectStore(AUDIO_STORE);
      }
    });
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => {
      reject(request.error ?? new Error("Could not open local session storage."));
    }, { once: true });
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => {
      reject(request.error ?? new Error("Could not read local session storage."));
    }, { once: true });
  });
}

function transactionResult(transaction) {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", resolve, { once: true });
    transaction.addEventListener("abort", () => {
      reject(transaction.error ?? new Error("Could not update local session storage."));
    }, { once: true });
    transaction.addEventListener("error", () => {
      reject(transaction.error ?? new Error("Could not update local session storage."));
    }, { once: true });
  });
}

export async function loadLocalSession() {
  const database = await openDatabase();
  try {
    const sessionTransaction = database.transaction(SESSION_STORE, "readonly");
    const sessionComplete = transactionResult(sessionTransaction);
    const [session] = await Promise.all([
      requestResult(sessionTransaction.objectStore(SESSION_STORE).get(SESSION_KEY)),
      sessionComplete,
    ]);
    if (session === undefined) {
      return null;
    }

    if (!Array.isArray(session.tracks)) {
      throw new Error("The saved local session has an invalid track list.");
    }

    const audioTransaction = database.transaction(AUDIO_STORE, "readonly");
    const audioComplete = transactionResult(audioTransaction);
    const audioRequests = session.tracks.map((track) =>
      requestResult(audioTransaction.objectStore(AUDIO_STORE).get(track.id)),
    );
    const [audioFiles] = await Promise.all([
      Promise.all(audioRequests),
      audioComplete,
    ]);
    return {
      session,
      audioFiles: new Map(session.tracks.map((track, index) => [track.id, audioFiles[index]])),
    };
  } finally {
    database.close();
  }
}

export async function saveLocalSession(session, audioOperations = []) {
  for (const operation of audioOperations) {
    if (!["clear", "put", "delete"].includes(operation.type)) {
      throw new Error("Unknown local audio storage operation.");
    }
  }

  const database = await openDatabase();
  try {
    const transaction = database.transaction([SESSION_STORE, AUDIO_STORE], "readwrite");
    const completed = transactionResult(transaction);
    transaction.objectStore(SESSION_STORE).put(session, SESSION_KEY);
    const audioStore = transaction.objectStore(AUDIO_STORE);
    for (const operation of audioOperations) {
      if (operation.type === "clear") {
        audioStore.clear();
      } else if (operation.type === "put") {
        audioStore.put(operation.file, operation.id);
      } else if (operation.type === "delete") {
        audioStore.delete(operation.id);
      }
    }
    await completed;
  } finally {
    database.close();
  }
}
