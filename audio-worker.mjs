import { detectChords } from "./audio-analysis.mjs";

self.onmessage = event => {
  try {
    const { samples, sampleRate } = event.data;
    const cues = detectChords(samples, sampleRate, progress => self.postMessage({ progress }));
    self.postMessage({ cues });
  } catch (error) {
    self.postMessage({ error: error.message || "Audio analysis failed." });
  }
};
