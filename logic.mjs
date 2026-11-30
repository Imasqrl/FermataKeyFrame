export const DEFAULT_CROP = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 });

export function updateCrop(crop, edge, value) {
  const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" }[edge];
  if (!opposite || !Number.isFinite(Number(value))) throw new Error("Invalid frame adjustment.");
  return { ...crop, [edge]: Math.max(0, Math.min(90 - crop[opposite], Number(value))) };
}

export function formatTime(seconds) {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value % 3600 / 60);
  const rest = String(value % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

export function activeCueIndex(cues, time) {
  let active = -1;
  for (let i = 0; i < cues.length; i++) {
    if (cues[i].time <= time) active = i;
    else break;
  }
  return active;
}

export function validateProject(project) {
  if (!project || project.version !== 1 || typeof project.videoName !== "string" ||
      !project.videoName || !Number.isSafeInteger(project.videoSize) || project.videoSize < 0 ||
      !project.crop || !Array.isArray(project.cues)) throw new Error("This is not a valid Fermata KeyFrame project.");
  if (project.title !== undefined && (typeof project.title !== "string" || project.title.length > 160)) {
    throw new Error("The project has an invalid song title.");
  }
  const crop = {};
  for (const edge of Object.keys(DEFAULT_CROP)) {
    const value = project.crop[edge];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 90) throw new Error("The project has an invalid frame.");
    crop[edge] = value;
  }
  if (crop.left + crop.right > 90 || crop.top + crop.bottom > 90) throw new Error("The project has an invalid frame.");
  const cues = project.cues.map(cue => {
    if (!cue || typeof cue.time !== "number" || !Number.isFinite(cue.time) || cue.time < 0 ||
        typeof cue.label !== "string" || !cue.label.trim() || cue.label.length > 40) throw new Error("The project has an invalid chord note.");
    return { time: cue.time, label: cue.label.trim() };
  }).sort((a, b) => a.time - b.time);
  const title = project.title === undefined ? project.videoName.replace(/\.[^.]+$/, "").slice(0, 160) : project.title;
  return { version: 1, videoName: project.videoName, videoSize: project.videoSize, title, crop, cues };
}
