const DB_NAME = "speech-analyzer-db";
const DB_VERSION = 1;
const PROJECTS_STORE = "projects";
const CLIPS_STORE = "clips";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(CLIPS_STORE)) {
        const clips = db.createObjectStore(CLIPS_STORE, { keyPath: "id" });
        clips.createIndex("byProject", "projectId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listProjects() {
  const db = await openDb();
  const tx = db.transaction(PROJECTS_STORE, "readonly");
  const all = await reqPromise(tx.objectStore(PROJECTS_STORE).getAll());
  await txPromise(tx);
  return all.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
}

export async function createProject({
  name,
  context,
  scriptPdf,
  asrModel,
  llmModel
}) {
  const db = await openDb();
  const now = Date.now();
  const project = {
    id: crypto.randomUUID(),
    name: name.trim(),
    context: (context || "").trim(),
    scriptPdf: scriptPdf || null,
    scriptPdfName: scriptPdf?.name || "",
    asrModel: asrModel || "@cf/deepgram/nova-3",
    llmModel: llmModel || "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    projectAnalysis: null,
    createdAt: now,
    updatedAt: now
  };
  const tx = db.transaction(PROJECTS_STORE, "readwrite");
  tx.objectStore(PROJECTS_STORE).put(project);
  await txPromise(tx);
  return project;
}

export async function updateProject(project) {
  const db = await openDb();
  const updated = { ...project, updatedAt: Date.now() };
  const tx = db.transaction(PROJECTS_STORE, "readwrite");
  tx.objectStore(PROJECTS_STORE).put(updated);
  await txPromise(tx);
  return updated;
}

export async function deleteProject(projectId) {
  const db = await openDb();
  const tx = db.transaction([PROJECTS_STORE, CLIPS_STORE], "readwrite");
  tx.objectStore(PROJECTS_STORE).delete(projectId);
  const index = tx.objectStore(CLIPS_STORE).index("byProject");
  const keys = await reqPromise(index.getAllKeys(projectId));
  for (const key of keys) {
    tx.objectStore(CLIPS_STORE).delete(key);
  }
  await txPromise(tx);
}

export async function listClipsByProject(projectId) {
  const db = await openDb();
  const tx = db.transaction(CLIPS_STORE, "readonly");
  const index = tx.objectStore(CLIPS_STORE).index("byProject");
  const clips = await reqPromise(index.getAll(projectId));
  await txPromise(tx);
  return clips.sort((a, b) => a.createdAt - b.createdAt);
}

export async function addClipToProject({
  projectId,
  title,
  notes,
  fileName,
  mimeType,
  blob,
  scriptPdf,
  prosody,
  analysis = null
}) {
  const db = await openDb();
  const clip = {
    id: crypto.randomUUID(),
    projectId,
    title: title.trim() || fileName || "Untitled Clip",
    notes: (notes || "").trim(),
    scriptPdf: scriptPdf || null,
    scriptPdfName: scriptPdf?.name || "",
    fileName: fileName || "clip.webm",
    mimeType: mimeType || blob.type || "audio/webm",
    blob,
    size: blob.size,
    prosody: prosody || null,
    analysis,
    createdAt: Date.now()
  };
  const tx = db.transaction(CLIPS_STORE, "readwrite");
  tx.objectStore(CLIPS_STORE).put(clip);
  await txPromise(tx);
  return clip;
}

export async function updateClip(clip) {
  const db = await openDb();
  const tx = db.transaction(CLIPS_STORE, "readwrite");
  tx.objectStore(CLIPS_STORE).put(clip);
  await txPromise(tx);
  return clip;
}

export async function deleteClip(clipId) {
  const db = await openDb();
  const tx = db.transaction(CLIPS_STORE, "readwrite");
  tx.objectStore(CLIPS_STORE).delete(clipId);
  await txPromise(tx);
}
