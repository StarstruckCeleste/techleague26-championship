import { extractProsodyMetrics } from "/prosody.js";

const recordBtn = document.getElementById("recordBtn");
const fileInput = document.getElementById("fileInput");
const recordingStatus = document.getElementById("recordingStatus");
const audioPreviewWrap = document.getElementById("audioPreviewWrap");
const audioPlayer = document.getElementById("audioPlayer");
const audioMeta = document.getElementById("audioMeta");
const contextInput = document.getElementById("contextInput");
const asrSelect = document.getElementById("asrSelect");
const llmSelect = document.getElementById("llmSelect");
const analyzeBtn = document.getElementById("analyzeBtn");
const analyzeStatus = document.getElementById("analyzeStatus");
const errorBanner = document.getElementById("errorBanner");

const resultsSection = document.getElementById("resultsSection");
const modelUsedTag = document.getElementById("modelUsedTag");
const summaryText = document.getElementById("summaryText");
const scoresGrid = document.getElementById("scoresGrid");
const telemetryRow = document.getElementById("telemetryRow");
const strengthsWrap = document.getElementById("strengthsWrap");
const filterBar = document.getElementById("filterBar");
const issuesList = document.getElementById("issuesList");
const transcriptFlow = document.getElementById("transcriptFlow");

let currentAudioFile = null;
let currentProsody = null;
let currentIssues = [];
let activeFilter = "all";
let mediaRecorder = null;
let recordedChunks = [];
let recordTimer = null;
let recordSeconds = 0;
let previewObjectUrl = null;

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

async function setAudioClip(fileOrBlob, fileName) {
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
  audioMeta.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB) — computing acoustic prosody...`;
  currentProsody = await extractProsodyMetrics(file);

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
      await setAudioClip(blob, "recorded-presentation.webm");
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
  recordingStatus.textContent = "File loaded";
  await setAudioClip(file, file.name);
});

analyzeBtn.addEventListener("click", async () => {
  if (!currentAudioFile) return;
  hideError();
  analyzeBtn.disabled = true;
  analyzeStatus.textContent = "Transcribing & analyzing with Workers AI...";

  try {
    const formData = new FormData();
    formData.append("audio", currentAudioFile);
    formData.append("asrModel", asrSelect.value);
    formData.append("llmModel", llmSelect.value);
    if (contextInput.value.trim()) {
      formData.append("context", contextInput.value.trim());
    }
    if (currentProsody) {
      formData.append("prosody", JSON.stringify(currentProsody));
    }

    const res = await fetch("/api/analyze", {
      method: "POST",
      body: formData
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }

    renderResults(data);
    analyzeStatus.textContent = "Analysis complete";
  } catch (err) {
    showError(err instanceof Error ? err.message : "Failed to analyze audio.");
    analyzeStatus.textContent = "";
  } finally {
    analyzeBtn.disabled = false;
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

function renderResults(data) {
  resultsSection.classList.remove("hidden");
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

loadModelCatalog();
