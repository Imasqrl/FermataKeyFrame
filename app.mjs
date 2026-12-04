import { DEFAULT_CROP, activeCueIndex, formatTime, updateCrop, validateProject } from "./logic.mjs";
import { listRecordings, saveRecording, removeRecording, recordingFile } from "./playlist.mjs";

const $ = id => document.getElementById(id);
const video = $("video"), canvas = $("scoreCanvas"), context = canvas.getContext("2d");
const edges = ["left", "right", "top", "bottom"];
let crop = { ...DEFAULT_CROP }, cues = [], currentFile = null, objectUrl = null;
let pendingProject = null, selectedProject = null, frameRequest = null, dirty = false;
let currentKind = null, analysisWorker = null, generation = 0;
let playlistQueue = Promise.resolve();

function message(text = "") { $("status").textContent = text; }
function analysisStatus(text) {
  $("audioHint").textContent = text;
  $("analysisStatus").textContent = text;
}
function setEnabled(enabled) {
  for (const id of ["seek", "rewind", "play", "speed", "chord", "addCue", "exportProject", "songTitle"]) $(id).disabled = !enabled;
  for (const id of ["saveFrame", "resetCrop", ...edges]) $(id).disabled = !enabled || currentKind !== "video";
}
function updateCropControls() {
  for (const edge of edges) {
    $(edge).value = crop[edge];
    $(`${edge}Output`).textContent = `${crop[edge]}%`;
  }
}
function drawFrame() {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
  const x = Math.round(video.videoWidth * crop.left / 100);
  const y = Math.round(video.videoHeight * crop.top / 100);
  const width = Math.max(1, Math.round(video.videoWidth * (100 - crop.left - crop.right) / 100));
  const height = Math.max(1, Math.round(video.videoHeight * (100 - crop.top - crop.bottom) / 100));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  context.drawImage(video, x, y, width, height, 0, 0, width, height);
}
function animate() {
  drawFrame();
  if (!video.paused && !video.ended) frameRequest = requestAnimationFrame(animate);
  else frameRequest = null;
}
function updateTime() {
  const time = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  $("currentTime").textContent = formatTime(time);
  $("cueTime").textContent = formatTime(time);
  $("seek").value = time;
  const active = activeCueIndex(cues, time);
  document.querySelectorAll(".cue-row").forEach((row, index) => row.classList.toggle("active", index === active));
  if (currentKind === "audio") {
    $("previousChord").textContent = active > 0 ? cues[active - 1].label : "—";
    $("currentChord").textContent = active >= 0 ? cues[active].label : "—";
    $("nextChord").textContent = cues[active + 1]?.label ?? "—";
  }
}
function renderCues() {
  const list = $("cueList");
  const breakdown = $("chordBreakdown");
  list.replaceChildren();
  breakdown.replaceChildren();
  if (!cues.length) {
    const empty = document.createElement("div");
    empty.className = "cue-empty"; empty.textContent = "Your chord notes will appear here."; list.append(empty);
    const breakdownEmpty = document.createElement("div");
    breakdownEmpty.className = "cue-empty"; breakdownEmpty.textContent = "Recognized or added chords will appear here.";
    breakdown.append(breakdownEmpty);
    updateTime();
    return;
  }
  const ordered = document.createElement("ol"); ordered.className = "breakdown-list";
  cues.forEach((cue, index) => {
    const row = document.createElement("div"); row.className = "cue-row";
    const jump = document.createElement("button"); jump.className = "cue-seek"; jump.type = "button";
    const time = document.createElement("span"); time.textContent = formatTime(cue.time);
    const label = document.createElement("strong"); label.textContent = cue.label;
    jump.append(time, label);
    jump.addEventListener("click", () => { video.currentTime = Math.min(cue.time, video.duration); });
    const remove = document.createElement("button"); remove.className = "cue-delete"; remove.type = "button";
    remove.textContent = "×"; remove.setAttribute("aria-label", `Delete ${cue.label} at ${formatTime(cue.time)}`);
    remove.addEventListener("click", () => { cues.splice(index, 1); dirty = true; renderCues(); });
    row.append(jump, remove); list.append(row);
    const item = document.createElement("li");
    const timestamp = document.createElement("time");
    timestamp.dateTime = `PT${cue.time}S`; timestamp.textContent = formatTime(cue.time);
    const chord = document.createElement("strong");
    chord.textContent = cue.label === "N.C." ? "Not recognized (N.C.)" : cue.label;
    item.append(timestamp, document.createTextNode(" — "), chord); ordered.append(item);
  });
  breakdown.append(ordered);
  updateTime();
}
function applyProject(project) {
  crop = { ...project.crop }; cues = project.cues.map(cue => ({ ...cue }));
  $("songTitle").value = project.title;
  dirty = false;
  updateCropControls(); renderCues(); drawFrame();
}
function matches(file, project) { return file.name === project.videoName && file.size === project.videoSize; }
function confirmDiscard() { return !dirty || window.confirm("Discard your unsaved title, frame and chord notes? Save the project first to keep them."); }
function projectStatus(text = "") {
  $("projectStatus").textContent = text;
  $("clearProject").hidden = !selectedProject;
}
function updatePlaylist(operation) {
  playlistQueue = playlistQueue.then(async () => {
    try {
      if (operation) await operation();
      const entries = await listRecordings();
      const list = $("playlist");
      list.replaceChildren();
      if (!entries.length) {
        const empty = document.createElement("div");
        empty.className = "cue-empty"; empty.textContent = "Recently opened recordings will appear here.";
        list.append(empty);
      }
      for (const entry of entries) {
        const row = document.createElement("div"); row.className = "playlist-row";
        const open = document.createElement("button"); open.type = "button"; open.className = "playlist-open";
        open.textContent = entry.name;
        open.addEventListener("click", () => selectRecording(recordingFile(entry)));
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "playlist-delete";
        remove.textContent = "Remove"; remove.setAttribute("aria-label", `Remove ${entry.name} from playlist`);
        remove.addEventListener("click", () => updatePlaylist(() => removeRecording(entry.id)));
        row.append(open, remove); list.append(row);
      }
      $("playlistStatus").textContent = "";
    } catch (error) {
      $("playlistStatus").textContent = "Could not access playlist storage. Your recording can still be opened with the file chooser. Check device storage or browser settings.";
      console.error("Playlist storage error:", error);
    }
  });
}
function stopAnalysis() {
  generation++;
  if (analysisWorker) analysisWorker.terminate();
  analysisWorker = null;
}
async function analyzeAudio(file, token) {
  const maxMB = currentKind === "video" ? 100 : 30;
  const maxBytes = maxMB * 1024 * 1024;
  if (file.size > maxBytes || video.duration > 600) {
    analysisStatus(`Automatic analysis is limited to ${maxMB} MB and 10 minutes. Add chord notes manually.`);
    return;
  }
  $("chord").disabled = true; $("addCue").disabled = true; $("exportProject").disabled = true;
  let audioContext;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Audio decoding is not supported in this browser.");
    analysisStatus("Decoding audio…");
    audioContext = new AudioContextClass();
    const bytes = await file.arrayBuffer();
    const decoded = await audioContext.decodeAudioData(bytes);
    if (token !== generation) return;
    analysisStatus("Preparing chord analysis…");
    await new Promise(resolve => setTimeout(resolve, 0));
    if (token !== generation) return;
    const samples = new Float32Array(decoded.length);
    const channels = Math.min(2, decoded.numberOfChannels);
    for (let channel = 0; channel < channels; channel++) {
      const source = decoded.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) samples[i] += source[i] / channels;
    }
    const worker = new Worker(new URL("./audio-worker.mjs", import.meta.url), { type: "module" });
    analysisWorker = worker;
    worker.onmessage = event => {
      if (token !== generation) return;
      if (event.data.error) {
        message(`Could not analyze audio: ${event.data.error} Add chord notes manually.`);
        analysisStatus("Analysis failed. Add chord notes manually.");
        $("chord").disabled = false; $("addCue").disabled = false; $("exportProject").disabled = false;
        worker.terminate(); analysisWorker = null;
      } else if (event.data.cues) {
        cues = event.data.cues; dirty = dirty || cues.length > 0;
        analysisStatus(cues.every(cue => cue.label === "N.C.")
          ? "No pitched chords detected. Add chord notes manually."
          : "Basic major and minor chord estimates, sampled every two seconds.");
        $("chord").disabled = false; $("addCue").disabled = false; $("exportProject").disabled = false;
        renderCues(); worker.terminate(); analysisWorker = null;
      } else {
        analysisStatus(`Analyzing chords… ${Math.round(event.data.progress * 100)}%`);
      }
    };
    worker.onerror = event => {
      if (token !== generation) return;
      message(`Could not analyze audio: ${event.message || "worker error"}. Add chord notes manually.`);
      analysisStatus("Analysis failed. Add chord notes manually.");
      $("chord").disabled = false; $("addCue").disabled = false; $("exportProject").disabled = false;
      worker.terminate(); analysisWorker = null;
    };
    worker.postMessage({ samples, sampleRate: decoded.sampleRate }, [samples.buffer]);
  } catch (error) {
    if (token !== generation) return;
    if (analysisWorker) analysisWorker.terminate();
    analysisWorker = null;
    $("chord").disabled = false; $("addCue").disabled = false; $("exportProject").disabled = false;
    analysisStatus("Could not decode audio for analysis. The file may have no audio or this browser may not support its format. Add chord notes manually.");
    message(`Could not analyze audio: ${error.message}. Add chord notes manually.`);
  } finally {
    if (audioContext) await audioContext.close();
  }
}
function resetVideoState() {
  setEnabled(false); $("scoreCanvas").hidden = true; $("audioStage").hidden = true; $("emptyState").hidden = false;
  $("cropCard").hidden = false;
  video.classList.remove("loaded"); $("fileName").textContent = "No file selected";
  $("songTitle").value = "";
  $("duration").textContent = "0:00"; $("currentTime").textContent = "0:00";
  $("seek").value = 0; $("seek").max = 0; $("cueTime").textContent = "0:00";
}

function selectRecording(file) {
  if (!file) return;
  message();
  if (pendingProject && !matches(file, pendingProject)) {
    message("That file does not match the project. Choose the original file (same name and size), or clear the selected project.");
    return;
  }
  if (!confirmDiscard()) return;
  const audio = file.type === "audio/mpeg" || file.type === "audio/mp3" || /\.mp3$/i.test(file.name);
  const supportedVideo = file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
  if (!audio && !supportedVideo) { message("Choose an MP3 or a supported video file."); return; }
  if (!pendingProject) { selectedProject = null; projectStatus(); }
  stopAnalysis();
  video.pause();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  resetVideoState(); currentFile = file; currentKind = audio ? "audio" : "video";
  crop = { ...DEFAULT_CROP }; cues = []; dirty = false; updateCropControls(); renderCues();
  analysisStatus("Waiting for the recording…");
  objectUrl = URL.createObjectURL(file);
  video.src = objectUrl; video.load();
  $("fileName").textContent = file.name;
  $("songTitle").value = file.name.replace(/\.[^.]+$/, "").slice(0, 160);
}
$("videoFile").addEventListener("change", event => {
  const file = event.target.files[0];
  event.target.value = "";
  selectRecording(file);
});
video.addEventListener("loadedmetadata", () => {
  if (!Number.isFinite(video.duration) || video.duration <= 0) { message("This file has no usable duration. Try another file."); return; }
  const openedFile = currentFile;
  updatePlaylist(() => saveRecording(openedFile));
  $("duration").textContent = formatTime(video.duration);
  $("seek").max = video.duration;
  video.playbackRate = Number($("speed").value);
  video.classList.toggle("loaded", currentKind === "video");
  $("emptyState").hidden = true; canvas.hidden = currentKind !== "video";
  $("audioStage").hidden = currentKind !== "audio"; $("cropCard").hidden = currentKind === "audio";
  setEnabled(true);
  if (pendingProject) {
    applyProject(pendingProject); pendingProject = null;
    projectStatus(`Project restored for ${selectedProject.videoName}.`);
    analysisStatus("Restored chord notes from your project.");
  } else {
    void analyzeAudio(currentFile, generation);
  }
  updateTime(); drawFrame();
});
video.addEventListener("loadeddata", drawFrame);
video.addEventListener("seeked", () => { drawFrame(); updateTime(); });
video.addEventListener("timeupdate", updateTime);
video.addEventListener("play", () => {
  $("play").setAttribute("aria-label", "Pause"); $("play").firstElementChild.textContent = "❚❚";
  if (frameRequest === null) animate();
});
video.addEventListener("pause", () => {
  $("play").setAttribute("aria-label", "Play"); $("play").firstElementChild.textContent = "▶";
  if (frameRequest !== null) cancelAnimationFrame(frameRequest);
  frameRequest = null; drawFrame(); updateTime();
});
video.addEventListener("error", () => {
  stopAnalysis();
  resetVideoState(); currentFile = null;
  analysisStatus("Choose a recording to analyze its audio.");
  message("This file could not be opened. Try an MP3 or video format supported by your browser.");
});
$("play").addEventListener("click", async () => {
  try { if (video.paused) await video.play(); else video.pause(); }
  catch { message("Playback could not start. Try another browser-supported file."); }
});
$("rewind").addEventListener("click", () => { video.currentTime = Math.max(0, video.currentTime - 10); });
$("seek").addEventListener("input", event => { video.currentTime = Number(event.target.value); updateTime(); });
$("speed").addEventListener("change", event => { video.playbackRate = Number(event.target.value); });
$("songTitle").addEventListener("input", () => { dirty = true; });
for (const edge of edges) $(edge).addEventListener("input", event => {
  crop = updateCrop(crop, edge, event.target.value); dirty = true; updateCropControls(); drawFrame();
});
$("resetCrop").addEventListener("click", () => { crop = { ...DEFAULT_CROP }; dirty = true; updateCropControls(); drawFrame(); });
$("cueForm").addEventListener("submit", event => {
  event.preventDefault();
  const label = $("chord").value.trim();
  if (!label) { message("Enter a chord label first."); return; }
  cues.push({ time: video.currentTime, label }); cues.sort((a, b) => a.time - b.time); dirty = true;
  $("chord").value = ""; message(); renderCues();
});
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("saveFrame").addEventListener("click", () => {
  drawFrame();
  canvas.toBlob(blob => {
    if (!blob) { message("Could not save this frame."); return; }
    download(blob, `score-frame-${Math.floor(video.currentTime)}s.png`);
  }, "image/png");
});
$("exportProject").addEventListener("click", () => {
  const project = { version: 1, videoName: currentFile.name, videoSize: currentFile.size, title: $("songTitle").value, crop, cues };
  download(new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }), "score-window-project.json");
  dirty = false;
});
$("projectFile").addEventListener("change", async event => {
  const file = event.target.files[0]; event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 1_000_000) throw new Error("Project file is too large.");
    const project = validateProject(JSON.parse(await file.text()));
    if (!confirmDiscard()) return;
    stopAnalysis();
    selectedProject = project;
    if (currentFile && matches(currentFile, project) && !video.error && Number.isFinite(video.duration)) {
      applyProject(project); pendingProject = null; setEnabled(true);
      projectStatus(`Project restored for ${project.videoName}.`);
      analysisStatus("Restored chord notes from your project.");
      message("Project loaded.");
    } else {
      pendingProject = project;
      video.pause(); video.removeAttribute("src"); video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null; currentFile = null;
      crop = { ...DEFAULT_CROP }; cues = []; dirty = false; updateCropControls(); renderCues(); resetVideoState();
      analysisStatus("Choose the matching recording to restore chord notes.");
      projectStatus(`Waiting for ${project.videoName} (${project.videoSize} bytes). Choose it from the playlist or your files, or clear this project.`);
      message(`Project loaded. Choose the matching file: ${project.videoName}`);
    }
  } catch (error) { message(`Could not open project: ${error.message}`); }
});
$("clearProject").addEventListener("click", () => {
  if (!confirmDiscard()) return;
  const wasPending = Boolean(pendingProject);
  pendingProject = null; selectedProject = null; projectStatus();
  if (!wasPending && currentFile) {
    crop = { ...DEFAULT_CROP }; cues = []; dirty = false;
    $("songTitle").value = currentFile.name.replace(/\.[^.]+$/, "").slice(0, 160);
    updateCropControls(); renderCues(); drawFrame();
    analysisStatus("Project cleared. Add chord notes manually.");
  }
  message("Project cleared. The saved project file was not deleted.");
});
updatePlaylist();
for (const label of document.querySelectorAll('label[role="button"]')) {
  label.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $(label.htmlFor).click();
    }
  });
}
window.addEventListener("beforeunload", event => {
  if (dirty) event.preventDefault();
});
