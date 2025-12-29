export interface NoteInfo {
  note: string;
  octave: number;
  frequency: number;
  cents: number;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function autoCorrelate(buffer: Float32Array, sampleRate: number): number {
  const SIZE = buffer.length;
  const MAX_SAMPLES = Math.floor(SIZE / 2);
  let bestOffset = -1;
  let bestCorrelation = 0;
  let rms = 0;
  let foundGoodCorrelation = false;

  for (let i = 0; i < SIZE; i++) {
    const val = buffer[i];
    rms += val * val;
  }
  rms = Math.sqrt(rms / SIZE);

  if (rms < 0.01) return -1;

  let lastCorrelation = 1;
  for (let offset = 1; offset < MAX_SAMPLES; offset++) {
    let correlation = 0;

    for (let i = 0; i < MAX_SAMPLES; i++) {
      correlation += Math.abs(buffer[i] - buffer[i + offset]);
    }
    correlation = 1 - correlation / MAX_SAMPLES;

    if (correlation > 0.9 && correlation > lastCorrelation) {
      foundGoodCorrelation = true;
      if (correlation > bestCorrelation) {
        bestCorrelation = correlation;
        bestOffset = offset;
      }
    } else if (foundGoodCorrelation) {
      const shift = (buffer[bestOffset + 1] - buffer[bestOffset - 1]) / buffer[bestOffset];
      return sampleRate / (bestOffset + 8 * shift);
    }
    lastCorrelation = correlation;
  }

  if (bestCorrelation > 0.01) {
    return sampleRate / bestOffset;
  }
  return -1;
}

export function frequencyToNote(frequency: number): NoteInfo | null {
  if (frequency <= 0) return null;

  const noteNum = 12 * (Math.log(frequency / 440) / Math.log(2));
  const noteIndex = Math.round(noteNum) + 69;
  const noteName = NOTE_NAMES[noteIndex % 12];
  const octave = Math.floor(noteIndex / 12) - 1;
  const exactFrequency = 440 * Math.pow(2, (noteIndex - 69) / 12);
  const cents = Math.floor((1200 * Math.log(frequency / exactFrequency)) / Math.log(2));

  return {
    note: noteName,
    octave,
    frequency: Math.round(frequency * 10) / 10,
    cents
  };
}

export const CHROMATIC_SCALE = [
  { note: 'C', color: '#ff6b6b' },
  { note: 'C#', color: '#ee5a6f' },
  { note: 'D', color: '#f06595' },
  { note: 'D#', color: '#cc5de8' },
  { note: 'E', color: '#845ef7' },
  { note: 'F', color: '#5c7cfa' },
  { note: 'F#', color: '#339af0' },
  { note: 'G', color: '#22b8cf' },
  { note: 'G#', color: '#20c997' },
  { note: 'A', color: '#51cf66' },
  { note: 'A#', color: '#94d82d' },
  { note: 'B', color: '#fcc419' }
];
