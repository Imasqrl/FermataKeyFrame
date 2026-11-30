const FFT_SIZE = 8192;
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function spectrum(samples, start) {
  const real = new Float64Array(FFT_SIZE);
  const imag = new Float64Array(FFT_SIZE);
  let energy = 0;
  for (let i = 0; i < FFT_SIZE; i++) {
    const sample = samples[start + i] || 0;
    energy += sample * sample;
    real[i] = sample * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FFT_SIZE - 1)));
  }
  for (let i = 1, j = 0; i < FFT_SIZE; i++) {
    let bit = FFT_SIZE >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j ^= bit;
    if (i < j) [real[i], real[j]] = [real[j], real[i]];
  }
  for (let size = 2; size <= FFT_SIZE; size *= 2) {
    const angle = -2 * Math.PI / size;
    const stepR = Math.cos(angle), stepI = Math.sin(angle);
    for (let offset = 0; offset < FFT_SIZE; offset += size) {
      let wr = 1, wi = 0;
      for (let j = 0; j < size / 2; j++) {
        const left = offset + j, right = left + size / 2;
        const tr = wr * real[right] - wi * imag[right];
        const ti = wr * imag[right] + wi * real[right];
        real[right] = real[left] - tr; imag[right] = imag[left] - ti;
        real[left] += tr; imag[left] += ti;
        const nextR = wr * stepR - wi * stepI;
        wi = wr * stepI + wi * stepR; wr = nextR;
      }
    }
  }
  return { real, imag, energy: energy / FFT_SIZE };
}

export function analyzeSegment(samples, sampleRate, startSeconds, durationSeconds) {
  const chroma = new Float64Array(12);
  let energy = 0;
  const segmentEnd = Math.min(samples.length / sampleRate, startSeconds + durationSeconds);
  const segmentLength = segmentEnd - startSeconds;
  if (segmentLength <= 0) return "N.C.";
  for (const fraction of [0.2, 0.5, 0.8]) {
    const midpoint = (startSeconds + segmentLength * fraction) * sampleRate;
    const start = Math.max(0, Math.round(midpoint - FFT_SIZE / 2));
    const frame = spectrum(samples, start);
    energy += frame.energy;
    const first = Math.ceil(65 * FFT_SIZE / sampleRate);
    const last = Math.min(FFT_SIZE / 2 - 1, Math.floor(1200 * FFT_SIZE / sampleRate));
    for (let bin = first; bin <= last; bin++) {
      const frequency = bin * sampleRate / FFT_SIZE;
      const note = Math.round(69 + 12 * Math.log2(frequency / 440));
      const pitchClass = ((note % 12) + 12) % 12;
      chroma[pitchClass] += Math.hypot(frame.real[bin], frame.imag[bin]);
    }
  }
  if (energy / 3 < 0.000001) return "N.C.";
  let best = -Infinity, label = "N.C.";
  for (let root = 0; root < 12; root++) {
    for (const [third, suffix] of [[4, ""], [3, "m"]]) {
      const score = chroma[root] * 1.1 + chroma[(root + third) % 12] + chroma[(root + 7) % 12];
      if (score > best) { best = score; label = NOTES[root] + suffix; }
    }
  }
  return label;
}

export function detectChords(samples, sampleRate, onProgress = () => {}) {
  const seconds = samples.length / sampleRate;
  const cues = [];
  const count = Math.ceil(seconds / 2);
  for (let i = 0; i < count; i++) {
    const time = i * 2;
    const label = analyzeSegment(samples, sampleRate, time, 2);
    if (!cues.length || cues[cues.length - 1].label !== label) cues.push({ time, label });
    if (i % 5 === 0 || i === count - 1) onProgress((i + 1) / count);
  }
  return cues;
}
