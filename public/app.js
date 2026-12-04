import { extractProsodyMetrics } from "/prosody.js";
import {
  addClipToProject,
  createProject,
  deleteClip,
  deleteProject,
  listClipsByProject,
  listProjects,
  updateClip,
  updateProject
} from "/storage.js";

const projectSelect = document.getElementById("projectSelect");
const newProjectBtn = document.getElementById("newProjectBtn");
const deleteProjectBtn = document.getElementById("deleteProjectBtn");
const analyzeProjectBtn = document.getElementById("analyzeProjectBtn");
const projectAnalyzeStatus = document.getElementById("projectAnalyzeStatus");
const projectForm = document.getElementById("projectForm");
const projectNameInput = document.getElementById("projectNameInput");
const projectContextInput = document.getElementById("projectContextInput");
const cancelProjectBtn = document.getElementById("cancelProjectBtn");
const activeProjectPanel = document.getElementById("activeProjectPanel");
const activeProjectTitle = document.getElementById("activeProjectTitle");
const activeProjectContext = document.getElementById("activeProjectContext");
const editProjectContextBtn = document.getElementById("editProjectContextBtn");
const clipCount = document.getElementById("clipCount");
const clipStorageLabel = document.getElementById("clipStorageLabel");
const clipsList = document.getElementById("clipsList");

const recordBtn = document.getElementById("recordBtn");
const fileInput = document.getElementById("fileInput");
const recordingStatus = document.getElementById("recordingStatus");
const audioPreviewWrap = document.getElementById("audioPreviewWrap");
const audioPlayer = document.getElementById("audioPlayer");
const audioMeta = document.getElementById("audioMeta");
const clipTitleInput = document.getElementById("clipTitleInput");
const contextInput = document.getElementById("contextInput");
const asrSelect = document.getElementById("asrSelect");
const llmSelect = document.getElementById("llmSelect");
const saveClipBtn = document.getElementById("saveClipBtn");
const analyzeBtn = document.getElementById("analyzeBtn");
const analyzeStatus = document.getElementById("analyzeStatus");
const errorBanner = document.getElementById("errorBanner");

const projectReportSection = document.getElementById("projectReportSection");
const projectModelTag = document.getElementById("projectModelTag");
const projectSummaryText = document.getElementById("projectSummaryText");
const projectScoresGrid = document.getElementById("projectScoresGrid");
const projectDetailsGrid = document.getElementById("projectDetailsGrid");

const resultsSection = document.getElementById("resultsSection");
const activeClipHeading = document.getElementById("activeClipHeading");
const modelUsedTag = document.getElementById("modelUsedTag");
const summaryText = document.getElementById("summaryText");
const scoresGrid = document.getElementById("scoresGrid");
const telemetryRow = document.getElementById("telemetryRow");
const strengthsWrap = document.getElementById("strengthsWrap");
const filterBar = document.getElementById("filterBar");
const issuesList = document.getElementById("issuesList");
const transcriptFlow = document.getElementById("transcriptFlow");

const accountBadge = document.getElementById("accountBadge");
const openAuthBtn = document.getElementById("openAuthBtn");
const logoutBtn = document.getElementById("logoutBtn");
const authModal = document.getElementById("authModal");
const closeAuthBtn = document.getElementById("closeAuthBtn");
const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");
const authModalTitle = document.getElementById("authModalTitle");
const authForm = document.getElementById("authForm");
const displayNameField = document.getElementById("displayNameField");
const authDisplayName = document.getElementById("authDisplayName");
const authEmail = document.getElementById("authEmail");
const authPassword = document.getElementById("authPassword");
const authError = document.getElementById("authError");
const authSubmitBtn = document.getElementById("authSubmitBtn");

let currentUser = null;
let authMode = "login";

let projects = [];
let activeProjectId = null;
let projectClips = [];
let activeClipId = null;
let editingProjectId = null;

let currentAudioFile = null;
let currentProsody = null;
let currentIssues = [];
let activeFilter = "all";
let mediaRecorder = null;
let recordedChunks = [];
let recordTimer = null;
let recordSeconds = 0;
let previewObjectUrl = null;

async function init() {
  await loadModelCatalog();
  await loadCurrentUser();
  await refreshProjects();
}

async function loadCurrentUser() {
  try {
    const res = await fetch("/api/auth/me");
    if (!res.ok) return;
    const data = await res.json();
    currentUser = data.user || null;
  } catch {
    currentUser = null;
  }
  renderAccountBar();
}

function renderAccountBar() {
  if (currentUser) {
    accountBadge.textContent = `${currentUser.displayName} (Cloud)`;
    openAuthBtn.classList.add("hidden");
    logoutBtn.classList.remove("hidden");
  } else {
    accountBadge.textContent = "Guest (Local)";
    openAuthBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
  }
}

function setAuthMode(mode) {
  authMode = mode;
  authError.classList.add("hidden");
  const isRegister = mode === "register";
  tabLogin.classList.toggle("active", !isRegister);
  tabRegister.classList.toggle("active", isRegister);
  displayNameField.classList.toggle("hidden", !isRegister);
  authModalTitle.textContent = isRegister ? "Create VoiceCritic Account" : "Sign In to VoiceCritic";
  authSubmitBtn.textContent = isRegister ? "Create Account" : "Sign In";
}

openAuthBtn.addEventListener("click", () => {
  setAuthMode("login");
  authModal.classList.remove("hidden");
});

closeAuthBtn.addEventListener("click", () => {
  authModal.classList.add("hidden");
});

tabLogin.addEventListener("click", () => setAuthMode("login"));
tabRegister.addEventListener("click", () => setAuthMode("register"));

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.classList.add("hidden");
  const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
  const payload = {
    email: authEmail.value.trim(),
    password: authPassword.value,
    ...(authMode === "register" ? { displayName: authDisplayName.value.trim() } : {})
  };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Authentication failed.");
    }
    currentUser = data.user;
    authModal.classList.add("hidden");
    authPassword.value = "";
    renderAccountBar();
    activeProjectId = null;
    await refreshProjects();
  } catch (err) {
    authError.textContent = err instanceof Error ? err.message : "Authentication failed.";
    authError.classList.remove("hidden");
  }
});

logoutBtn.addEventListener("click", async () => {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  currentUser = null;
  activeProjectId = null;
  activeClipId = null;
  resultsSection.classList.add("hidden");
  renderAccountBar();
  await refreshProjects();
});

async function loadModelCatalog() {
  try {
    const res = await fetch("/api/models");
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.asr)) {
      asrSelect.innerHTML = data.asr
        .map(
          (m) =>
            `<option value="${escapeHtml(m.id)}" ${
              m.id === data.defaults?.asr ? "selected" : ""
            }>${escapeHtml(m.label)}${m.recommended ? " (Recommended)" : ""}</option>`
        )
        .join("");
    }
    if (Array.isArray(data.llm)) {
      llmSelect.innerHTML = data.llm
        .map(
          (m) =>
            `<option value="${escapeHtml(m.id)}" ${
              m.id === data.defaults?.llm ? "selected" : ""
            }>${escapeHtml(m.label)}${m.recommended ? " (Recommended)" : ""}</option>`
        )
        .join("");
    }
  } catch {
    // Keep built-in fallback options
  }
}

async function refreshProjects(selectId = null) {
  if (currentUser) {
    const res = await fetch("/api/projects");
    if (res.ok) {
      const data = await res.json();
      projects = data.projects || [];
    }
    if (projects.length === 0) {
      const createdRes = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "My Presentation",
          context: "General spoken presentation",
          asrModel: asrSelect.value,
          llmModel: llmSelect.value
        })
      });
      if (createdRes.ok) {
        const createdData = await createdRes.json();
        projects = [createdData.project];
      }
    }
  } else {
    projects = await listProjects();
    if (projects.length === 0) {
      const starter = await createProject({
        name: "My Presentation",
        context: "General spoken presentation",
        asrModel: asrSelect.value,
        llmModel: llmSelect.value
      });
      projects = [starter];
    }
  }

  activeProjectId = selectId && projects.some((p) => p.id === selectId)
    ? selectId
    : activeProjectId && projects.some((p) => p.id === activeProjectId)
      ? activeProjectId
      : projects[0].id;

  projectSelect.innerHTML = projects
    .map(
      (p) =>
        `<option value="${escapeHtml(p.id)}" ${
          p.id === activeProjectId ? "selected" : ""
        }>${escapeHtml(p.name)}</option>`
    )
    .join("");

  deleteProjectBtn.classList.toggle("hidden", projects.length <= 1);
  await loadActiveProject();
}

async function loadActiveProject() {
  const project = getActiveProject();
  if (!project) {
    activeProjectPanel.classList.add("hidden");
    analyzeProjectBtn.disabled = true;
    return;
  }

  activeProjectPanel.classList.remove("hidden");
  activeProjectTitle.textContent = project.name;
  activeProjectContext.textContent =
    project.context || "No shared context set yet — click Edit Context to describe your audience and goal.";

  if (project.asrModel) asrSelect.value = project.asrModel;
  if (project.llmModel) llmSelect.value = project.llmModel;

  projectClips = currentUser
    ? project.clips || []
    : await listClipsByProject(project.id);
  clipStorageLabel.textContent = currentUser
    ? "Audio and project data stored in your cloud account"
    : "Stored locally in your browser (IndexedDB)";
  clipCount.textContent = String(projectClips.length);
  analyzeProjectBtn.disabled = projectClips.length === 0;

  renderClipsList();
  renderProjectReport(project.projectAnalysis);
}

function getActiveProject() {
  return projects.find((p) => p.id === activeProjectId) || null;
}

function renderClipsList() {
  if (projectClips.length === 0) {
    clipsList.innerHTML = `<p class="muted small">No clips in this project yet. Record or upload a clip below and click "Add Clip to Project".</p>`;
    return;
  }

  clipsList.innerHTML = projectClips
    .map((clip, idx) => {
      const analyzedBadge = clip.analysis
        ? `<span class="badge">Score ${clip.analysis.scores.overall}/100</span>`
        : `<span class="badge subtle">Not analyzed</span>`;
      const dur = clip.prosody?.durationSec ? `${clip.prosody.durationSec}s · ` : "";
      const notes = clip.notes ? ` · ${escapeHtml(clip.notes)}` : "";
      return `
      <div class="clip-row ${clip.id === activeClipId ? "active" : ""}" data-clip-id="${escapeHtml(clip.id)}">
        <div class="clip-info">
          <div class="clip-title">${idx + 1}. ${escapeHtml(clip.title)}</div>
          <div class="clip-meta">${dur}${(clip.size / 1024).toFixed(1)} KB${notes}</div>
        </div>
        <div class="clip-actions">
          ${analyzedBadge}
          <button type="button" class="btn btn-secondary btn-sm" data-action="inspect" data-id="${escapeHtml(clip.id)}">
            ${clip.analysis ? "View" : "Load"}
          </button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-action="remove" data-id="${escapeHtml(clip.id)}">
            Remove
          </button>
        </div>
      </div>`;
    })
    .join("");
}

projectSelect.addEventListener("change", async () => {
  activeProjectId = projectSelect.value;
  activeClipId = null;
  resultsSection.classList.add("hidden");
  await loadActiveProject();
});

newProjectBtn.addEventListener("click", () => {
  editingProjectId = null;
  projectNameInput.value = "";
  projectContextInput.value = "";
  projectForm.classList.remove("hidden");
  projectNameInput.focus();
});

editProjectContextBtn.addEventListener("click", () => {
  const project = getActiveProject();
  if (!project) return;
  editingProjectId = project.id;
  projectNameInput.value = project.name;
  projectContextInput.value = project.context || "";
  projectForm.classList.remove("hidden");
  projectNameInput.focus();
});

cancelProjectBtn.addEventListener("click", () => {
  projectForm.classList.add("hidden");
  editingProjectId = null;
});

projectForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = projectNameInput.value.trim();
  if (!name) return;
  const context = projectContextInput.value.trim();

  if (editingProjectId) {
    const existing = projects.find((p) => p.id === editingProjectId);
    if (existing) {
      if (currentUser) {
        await fetch(`/api/projects/${encodeURIComponent(existing.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            context,
            asrModel: asrSelect.value,
            llmModel: llmSelect.value
          })
        });
      } else {
        await updateProject({
          ...existing,
          name,
          context,
          asrModel: asrSelect.value,
          llmModel: llmSelect.value
        });
      }
      projectForm.classList.add("hidden");
      editingProjectId = null;
      await refreshProjects(existing.id);
      return;
    }
  }

  let createdId = null;
  if (currentUser) {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        context,
        asrModel: asrSelect.value,
        llmModel: llmSelect.value
      })
    });
    if (res.ok) {
      const data = await res.json();
      createdId = data.project.id;
    }
  } else {
    const created = await createProject({
      name,
      context,
      asrModel: asrSelect.value,
      llmModel: llmSelect.value
    });
    createdId = created.id;
  }
  projectForm.classList.add("hidden");
  editingProjectId = null;
  resultsSection.classList.add("hidden");
  await refreshProjects(createdId);
});

deleteProjectBtn.addEventListener("click", async () => {
  const project = getActiveProject();
  if (!project || projects.length <= 1) return;
  if (currentUser) {
    await fetch(`/api/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" });
  } else {
    await deleteProject(project.id);
  }
  activeProjectId = null;
  activeClipId = null;
  resultsSection.classList.add("hidden");
  await refreshProjects();
});

clipsList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const clipId = btn.dataset.id;
  const clip = projectClips.find((c) => c.id === clipId);
  if (!clip) return;

  if (btn.dataset.action === "remove") {
    if (currentUser) {
      await fetch(`/api/clips/${encodeURIComponent(clip.id)}`, { method: "DELETE" });
      await refreshProjects(activeProjectId);
    } else {
      await deleteClip(clip.id);
      await loadActiveProject();
    }
    if (activeClipId === clip.id) {
      activeClipId = null;
      resultsSection.classList.add("hidden");
    }
    return;
  }

  if (btn.dataset.action === "inspect") {
    try {
      let audioBlob;
      if (currentUser) {
        const res = await fetch(`/api/clips/${encodeURIComponent(clip.id)}/audio`);
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || `Audio download failed (${res.status})`);
        }
        audioBlob = await res.blob();
      } else {
        audioBlob = clip.blob;
      }
      if (!audioBlob) throw new Error("Audio file is unavailable for this clip.");
      activeClipId = clip.id;
      clipTitleInput.value = clip.title;
      contextInput.value = clip.notes || "";
      const file = new File([audioBlob], clip.fileName, { type: clip.mimeType });
      await setAudioClip(file, clip.fileName, clip.prosody);
      renderClipsList();
      if (clip.analysis) {
        renderResults(clip.analysis, clip.title);
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : "Could not load this clip.");
    }
  }
});

async function setAudioClip(fileOrBlob, fileName, cachedProsody = undefined) {
  hideError();
  const file =
    fileOrBlob instanceof File
      ? fileOrBlob
      : new File([fileOrBlob], fileName || "presentation.webm", {
          type: fileOrBlob.type || "audio/webm"
        });

  currentAudioFile = file;
  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
  previewObjectUrl = URL.createObjectURL(file);
  audioPlayer.src = previewObjectUrl;
  audioPreviewWrap.classList.remove("hidden");

  analyzeBtn.disabled = false;
  saveClipBtn.disabled = !activeProjectId;
  audioMeta.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB) — computing acoustic prosody...`;
  currentProsody =
    cachedProsody !== undefined ? cachedProsody : await extractProsodyMetrics(file);

  if (currentProsody) {
    const pitchInfo =
      currentProsody.pitchMeanHz !== null
        ? `Pitch ${currentProsody.pitchMeanHz} Hz (±${currentProsody.pitchStdHz ?? 0} Hz)`
        : "Pitch unavailable";
    audioMeta.textContent = `${file.name} · ${currentProsody.durationSec}s · ${pitchInfo} · Speaking ratio ${Math.round(
      (currentProsody.speakingRatio ?? 0) * 100
    )}%`;
  } else {
    audioMeta.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
  }
}

recordBtn.addEventListener("click", async () => {
  hideError();
  if (mediaRecorder && mediaRecorder.state === "recording") {
    mediaRecorder.stop();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    recordSeconds = 0;

    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorder.onstop = async () => {
      clearInterval(recordTimer);
      stream.getTracks().forEach((t) => t.stop());
      recordBtn.textContent = "Start Recording";
      recordBtn.classList.remove("recording");
      recordingStatus.textContent = "Clip ready";

      const blob = new Blob(recordedChunks, {
        type: mediaRecorder.mimeType || "audio/webm"
      });
      activeClipId = null;
      await setAudioClip(blob, `clip-${projectClips.length + 1}.webm`);
    };

    mediaRecorder.start(250);
    recordBtn.textContent = "Stop Recording";
    recordBtn.classList.add("recording");
    recordingStatus.textContent = "Recording 0s...";
    recordTimer = setInterval(() => {
      recordSeconds++;
      recordingStatus.textContent = `Recording ${recordSeconds}s...`;
    }, 1000);
  } catch (err) {
    showError(
      err instanceof Error
        ? `Microphone access failed: ${err.message}`
        : "Microphone access denied."
    );
  }
});

fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  activeClipId = null;
  recordingStatus.textContent = "File loaded";
  if (!clipTitleInput.value.trim()) {
    clipTitleInput.value = file.name.replace(/\.[^.]+$/, "");
  }
  await setAudioClip(file, file.name);
});

saveClipBtn.addEventListener("click", async () => {
  if (!currentAudioFile || !activeProjectId) return;
  hideError();
  const title =
    clipTitleInput.value.trim() ||
    currentAudioFile.name.replace(/\.[^.]+$/, "") ||
    `Clip ${projectClips.length + 1}`;
  try {
    const saved = await saveClipToProject({
      title,
      notes: contextInput.value.trim()
    });
    activeClipId = saved.id;
    await loadActiveProject();
    renderClipsList();
    clipTitleInput.value = "";
    contextInput.value = "";
    analyzeStatus.textContent = `Saved "${saved.title}" to project.`;
  } catch (err) {
    showError(err instanceof Error ? err.message : "Could not save this clip.");
  }
});

async function saveClipToProject({ title, notes, analysis = null }) {
  const projectId = activeProjectId;
  if (!projectId || !currentAudioFile) throw new Error("Select a project and audio clip first.");

  if (!currentUser) {
    return addClipToProject({
      projectId,
      title,
      notes,
      fileName: currentAudioFile.name,
      mimeType: currentAudioFile.type,
      blob: currentAudioFile,
      prosody: currentProsody,
      analysis
    });
  }

  const formData = new FormData();
  formData.append("audio", currentAudioFile, currentAudioFile.name);
  formData.append("title", title);
  formData.append("notes", notes);
  formData.append("fileName", currentAudioFile.name);
  formData.append("mimeType", currentAudioFile.type || "audio/webm");
  if (currentProsody) formData.append("prosody", JSON.stringify(currentProsody));
  if (analysis) formData.append("analysis", JSON.stringify(analysis));

  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/clips`, {
    method: "POST",
    body: formData
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Clip upload failed (${res.status})`);
  return data.clip;
}

async function updateSavedClip(clip) {
  if (!currentUser) return updateClip(clip);
  const res = await fetch(`/api/clips/${encodeURIComponent(clip.id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: clip.title,
      notes: clip.notes,
      prosody: clip.prosody,
      analysis: clip.analysis
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Clip update failed (${res.status})`);
  return clip;
}

async function getClipAudioFile(clip) {
  if (!currentUser) {
    if (!clip.blob) throw new Error(`Audio file for "${clip.title}" is unavailable.`);
    return new File([clip.blob], clip.fileName, { type: clip.mimeType });
  }
  const res = await fetch(`/api/clips/${encodeURIComponent(clip.id)}/audio`);
  const data = res.ok ? null : await res.json();
  if (!res.ok) throw new Error(data.error || `Audio download failed (${res.status})`);
  return new File([await res.blob()], clip.fileName, { type: clip.mimeType });
}

async function analyzeClipRequest(file, prosody, combinedContext) {
  const formData = new FormData();
  formData.append("audio", file);
  formData.append("asrModel", asrSelect.value);
  formData.append("llmModel", llmSelect.value);
  if (combinedContext) {
    formData.append("context", combinedContext);
  }
  if (prosody) {
    formData.append("prosody", JSON.stringify(prosody));
  }

  const res = await fetch("/api/analyze", {
    method: "POST",
    body: formData
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function buildCombinedContext(project, clipNotes) {
  const parts = [];
  if (project?.name) parts.push(`Project: ${project.name}`);
  if (project?.context) parts.push(`Project Context: ${project.context}`);
  if (clipNotes) parts.push(`Clip Context: ${clipNotes}`);
  return parts.join(" | ");
}

analyzeBtn.addEventListener("click", async () => {
  if (!currentAudioFile) return;
  hideError();
  analyzeBtn.disabled = true;
  analyzeStatus.textContent = "Transcribing & analyzing clip with Workers AI...";

  try {
    const project = getActiveProject();
    const clipNotes = contextInput.value.trim();
    const data = await analyzeClipRequest(
      currentAudioFile,
      currentProsody,
      buildCombinedContext(project, clipNotes)
    );

    if (project) {
      if (activeClipId) {
        const existing = projectClips.find((c) => c.id === activeClipId);
        if (existing) {
          await updateSavedClip({
            ...existing,
            title: clipTitleInput.value.trim() || existing.title,
            notes: clipNotes,
            analysis: data
          });
        }
      } else {
        const title =
          clipTitleInput.value.trim() ||
          currentAudioFile.name.replace(/\.[^.]+$/, "") ||
          `Clip ${projectClips.length + 1}`;
        const saved = await saveClipToProject({
          title,
          notes: clipNotes,
          analysis: data
        });
        activeClipId = saved.id;
      }
      if (currentUser) await refreshProjects(project.id);
      else await loadActiveProject();
    }

    renderResults(data, clipTitleInput.value.trim() || currentAudioFile.name);
    analyzeStatus.textContent = "Clip analysis complete";
  } catch (err) {
    showError(err instanceof Error ? err.message : "Failed to analyze audio.");
    analyzeStatus.textContent = "";
  } finally {
    analyzeBtn.disabled = false;
  }
});

analyzeProjectBtn.addEventListener("click", async () => {
  const project = getActiveProject();
  if (!project || projectClips.length === 0) return;

  hideError();
  analyzeProjectBtn.disabled = true;
  analyzeBtn.disabled = true;

  try {
    const analyzedClips = [];
    for (let i = 0; i < projectClips.length; i++) {
      const clip = projectClips[i];
      if (!clip.analysis) {
        projectAnalyzeStatus.textContent = `Transcribing & analyzing clip ${i + 1} of ${projectClips.length}: "${clip.title}"...`;
        const file = await getClipAudioFile(clip);
        const analysis = await analyzeClipRequest(
          file,
          clip.prosody,
          buildCombinedContext(project, clip.notes)
        );
        const updated = await updateSavedClip({ ...clip, analysis });
        analyzedClips.push(updated);
      } else {
        analyzedClips.push(clip);
      }
    }

    projectAnalyzeStatus.textContent = `Synthesizing project-wide coaching across ${analyzedClips.length} clips...`;
    const res = await fetch("/api/analyze-project", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectName: project.name,
        projectContext: project.context,
        llmModel: llmSelect.value,
        clips: analyzedClips.map((c) => ({
          title: c.title,
          notes: c.notes,
          transcript: c.analysis.transcript,
          metrics: c.analysis.metrics,
          prosody: c.analysis.prosody,
          scores: c.analysis.scores,
          issues: c.analysis.issues
        }))
      })
    });

    const report = await res.json();
    if (!res.ok) {
      throw new Error(report.error || `Project analysis failed (${res.status})`);
    }

    if (currentUser) {
      await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asrModel: asrSelect.value,
          llmModel: llmSelect.value,
          projectAnalysis: report
        })
      });
    } else {
      await updateProject({
        ...project,
        asrModel: asrSelect.value,
        llmModel: llmSelect.value,
        projectAnalysis: report
      });
    }
    const updatedProject = {
      ...project,
      asrModel: asrSelect.value,
      llmModel: llmSelect.value,
      projectAnalysis: report
    };

    projects = projects.map((p) => (p.id === updatedProject.id ? updatedProject : p));
    projectClips = analyzedClips;
    renderClipsList();
    renderProjectReport(report);
    projectAnalyzeStatus.textContent = "Project analysis complete";
  } catch (err) {
    showError(err instanceof Error ? err.message : "Project analysis failed.");
    projectAnalyzeStatus.textContent = "";
  } finally {
    analyzeProjectBtn.disabled = projectClips.length === 0;
    analyzeBtn.disabled = !currentAudioFile;
  }
});

filterBar.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-filter]");
  if (!btn) return;
  activeFilter = btn.dataset.filter;
  filterBar.querySelectorAll(".chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.filter === activeFilter);
  });
  renderIssues();
});

function renderProjectReport(report) {
  if (!report) {
    projectReportSection.classList.add("hidden");
    return;
  }

  projectReportSection.classList.remove("hidden");
  projectModelTag.textContent = report.models?.llm || llmSelect.value;
  projectSummaryText.textContent = report.summary;

  const scoreItems = [
    ["Overall", report.scores.overall],
    ["Fluency", report.scores.fluency],
    ["Intonation", report.scores.intonation],
    ["Word Choice", report.scores.wordChoice],
    ["Pacing", report.scores.pacing]
  ];

  projectScoresGrid.innerHTML = scoreItems
    .map(
      ([label, val]) => `
      <div class="score-tile">
        <div class="label">${escapeHtml(label)}</div>
        <div class="value">${val}<span class="muted small">/100</span></div>
      </div>`
    )
    .join("");

  const listHtml = (items) =>
    items && items.length
      ? `<ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>`
      : `<p class="muted small">None noted.</p>`;

  const highlightsHtml =
    report.clipHighlights && report.clipHighlights.length
      ? `<ul>${report.clipHighlights
          .map(
            (h) =>
              `<li><strong>${escapeHtml(h.clipTitle)}:</strong> ${escapeHtml(h.topFix)}</li>`
          )
          .join("")}</ul>`
      : `<p class="muted small">No clip-specific highlights.</p>`;

  projectDetailsGrid.innerHTML = `
    <div class="detail-box">
      <h3>Recurring Patterns</h3>
      ${listHtml(report.recurringPatterns)}
    </div>
    <div class="detail-box">
      <h3>Transitions & Narrative Flow</h3>
      <p>${escapeHtml(report.transitionsFeedback)}</p>
    </div>
    <div class="detail-box">
      <h3>Clip-by-Clip Top Fixes</h3>
      ${highlightsHtml}
    </div>
    <div class="detail-box">
      <h3>Prioritized Next Steps</h3>
      ${listHtml(report.prioritizedActions)}
    </div>
  `;
}

function renderResults(data, titleLabel = "") {
  resultsSection.classList.remove("hidden");
  activeClipHeading.textContent = titleLabel ? `— ${titleLabel}` : "";
  modelUsedTag.textContent = `${data.models.asr} + ${data.models.llm}`;
  summaryText.textContent = data.summary;

  const scoreItems = [
    ["Overall", data.scores.overall],
    ["Fluency", data.scores.fluency],
    ["Intonation", data.scores.intonation],
    ["Word Choice", data.scores.wordChoice],
    ["Pacing", data.scores.pacing]
  ];

  scoresGrid.innerHTML = scoreItems
    .map(
      ([label, val]) => `
      <div class="score-tile">
        <div class="label">${escapeHtml(label)}</div>
        <div class="value">${val}<span class="muted small">/100</span></div>
      </div>`
    )
    .join("");

  const pills = [
    `Duration: ${data.metrics.durationSec}s`,
    `Pace: ${data.metrics.wordsPerMinute} WPM`,
    `Words: ${data.metrics.wordCount}`,
    `Fillers: ${data.metrics.fillerCount}`,
    `Stutters: ${data.metrics.repetitionCount}`,
    `Long Pauses: ${data.metrics.longPauseCount}`
  ];
  if (data.prosody?.pitchStdHz !== null && data.prosody?.pitchStdHz !== undefined) {
    pills.push(`Pitch Variation: ±${data.prosody.pitchStdHz} Hz`);
  }

  telemetryRow.innerHTML = pills
    .map((text) => `<span class="metric-pill">${escapeHtml(text)}</span>`)
    .join("");

  if (Array.isArray(data.strengths) && data.strengths.length > 0) {
    strengthsWrap.innerHTML = `
      <strong>Strengths:</strong>
      <ul>${data.strengths.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul>
    `;
  } else {
    strengthsWrap.innerHTML = "";
  }

  currentIssues = Array.isArray(data.issues) ? data.issues : [];
  renderIssues();

  transcriptFlow.innerHTML = (data.words || [])
    .map((w) => {
      const lowConf = w.confidence < 0.72 ? "low-conf" : "";
      return `<button type="button" class="word-btn ${lowConf}" data-seek="${w.start}" title="${formatTime(
        w.start
      )} (conf ${Math.round(w.confidence * 100)}%)">${escapeHtml(
        w.punctuatedWord
      )}</button>`;
    })
    .join("");

  transcriptFlow.querySelectorAll("[data-seek]").forEach((btn) => {
    btn.addEventListener("click", () => {
      seekAudio(Number(btn.dataset.seek));
    });
  });
}

function renderIssues() {
  const filtered =
    activeFilter === "all"
      ? currentIssues
      : currentIssues.filter((i) => i.category === activeFilter);

  if (filtered.length === 0) {
    issuesList.innerHTML = `<p class="muted">No issues found in this category.</p>`;
    return;
  }

  issuesList.innerHTML = filtered
    .map(
      (issue) => `
      <article class="issue-item sev-${escapeHtml(issue.severity)}">
        <div class="issue-meta">
          <button type="button" class="time-jump" data-seek="${issue.startSec}">
            ▶ ${formatTime(issue.startSec)} – ${formatTime(issue.endSec)}
          </button>
          <span class="cat-tag">${escapeHtml(issue.category.replace("_", " "))}</span>
          <span class="sev-tag">${escapeHtml(issue.severity)}</span>
        </div>
        ${issue.excerpt ? `<p class="issue-excerpt">“${escapeHtml(issue.excerpt)}”</p>` : ""}
        <p>${escapeHtml(issue.explanation)}</p>
        <p class="issue-suggestion"><strong>Fix:</strong> ${escapeHtml(issue.suggestion)}</p>
      </article>`
    )
    .join("");

  issuesList.querySelectorAll("[data-seek]").forEach((btn) => {
    btn.addEventListener("click", () => {
      seekAudio(Number(btn.dataset.seek));
    });
  });
}

function seekAudio(seconds) {
  if (!Number.isFinite(seconds)) return;
  audioPlayer.currentTime = Math.max(0, seconds);
  audioPlayer.play().catch(() => {});
}

function formatTime(sec) {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, "0");
  return `${String(mins).padStart(2, "0")}:${rem}`;
}

function showError(msg) {
  errorBanner.textContent = msg;
  errorBanner.classList.remove("hidden");
}

function hideError() {
  errorBanner.textContent = "";
  errorBanner.classList.add("hidden");
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

init();
