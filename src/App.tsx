import { createSignal, onCleanup, Show, For } from 'solid-js';
import './App.css';
import { autoCorrelate, frequencyToNote, NoteInfo, CHROMATIC_SCALE } from './pitchDetection';

interface AudioDevice {
  deviceId: string;
  label: string;
}

function App() {
  const [devices, setDevices] = createSignal<AudioDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = createSignal<string>('');
  const [stream, setStream] = createSignal<MediaStream | null>(null);
  const [error, setError] = createSignal<string>('');
  const [isListening, setIsListening] = createSignal(false);
  const [detectedNote, setDetectedNote] = createSignal<NoteInfo | null>(null);
  const [pitchHistory, setPitchHistory] = createSignal<number[]>([]);

  let canvasRef: HTMLCanvasElement | undefined;
  let pitchCanvasRef: HTMLCanvasElement | undefined;
  let audioContextRef: AudioContext | undefined;
  let analyserRef: AnalyserNode | undefined;
  let animationFrameId: number | undefined;

  const MAX_PITCH_HISTORY = 200;

  const requestMicrophonePermission = async () => {
    try {
      setError('');
      const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const audioDevices = await navigator.mediaDevices.enumerateDevices();
      const microphones = audioDevices
        .filter(device => device.kind === 'audioinput')
        .map(device => ({
          deviceId: device.deviceId,
          label: device.label || `Microphone ${device.deviceId.slice(0, 5)}`
        }));

      setDevices(microphones);
      if (microphones.length > 0) {
        setSelectedDeviceId(microphones[0].deviceId);
      }

      tempStream.getTracks().forEach(track => track.stop());
    } catch (err) {
      setError('Failed to access microphone. Please grant permission.');
      console.error(err);
    }
  };

  const startVisualization = async () => {
    if (!selectedDeviceId()) {
      setError('Please select a microphone first.');
      return;
    }

    try {
      setError('');

      const currentStream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: selectedDeviceId() } }
      });

      setStream(currentStream);
      setIsListening(true);

      audioContextRef = new AudioContext();
      analyserRef = audioContextRef.createAnalyser();
      analyserRef.fftSize = 2048;

      const source = audioContextRef.createMediaStreamSource(currentStream);
      source.connect(analyserRef);

      visualize();
    } catch (err) {
      setError('Failed to start audio stream.');
      console.error(err);
    }
  };

  const stopVisualization = () => {
    const currentStream = stream();
    if (currentStream) {
      currentStream.getTracks().forEach(track => track.stop());
      setStream(null);
    }

    if (audioContextRef) {
      audioContextRef.close();
      audioContextRef = undefined;
    }

    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = undefined;
    }

    if (canvasRef) {
      const ctx = canvasRef.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvasRef.width, canvasRef.height);
      }
    }

    if (pitchCanvasRef) {
      const ctx = pitchCanvasRef.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, pitchCanvasRef.width, pitchCanvasRef.height);
      }
    }

    setPitchHistory([]);
    setIsListening(false);
  };

  const visualize = () => {
    if (!analyserRef || !canvasRef || !audioContextRef) return;

    const canvas = canvasRef;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyserRef.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const floatData = new Float32Array(analyserRef.fftSize);

    const draw = () => {
      animationFrameId = requestAnimationFrame(draw);

      if (!analyserRef || !audioContextRef) return;

      analyserRef.getByteTimeDomainData(dataArray);
      analyserRef.getFloatTimeDomainData(floatData);

      const frequency = autoCorrelate(floatData, audioContextRef.sampleRate);
      const noteInfo = frequencyToNote(frequency);
      setDetectedNote(noteInfo);

      if (frequency > 0) {
        setPitchHistory(prev => {
          const newHistory = [...prev, frequency];
          if (newHistory.length > MAX_PITCH_HISTORY) {
            newHistory.shift();
          }
          return newHistory;
        });
      }

      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.lineWidth = 2;
      ctx.strokeStyle = noteInfo ? CHROMATIC_SCALE.find(n => n.note === noteInfo.note)?.color || '#00ff88' : '#00ff88';
      ctx.beginPath();

      const sliceWidth = canvas.width / bufferLength;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0;
        const y = (v * canvas.height) / 2;

        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }

        x += sliceWidth;
      }

      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();

      drawPitchGraph();
    };

    draw();
  };

  const drawPitchGraph = () => {
    if (!pitchCanvasRef) return;

    const canvas = pitchCanvasRef;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const minFreq = 65;
    const maxFreq = 1050;
    const labelOffset = 80;

    const freqToY = (freq: number) => {
      return canvas.height - ((Math.log(freq) - Math.log(minFreq)) / (Math.log(maxFreq) - Math.log(minFreq))) * canvas.height;
    };

    const currentNote = detectedNote();
    const allNotes: { note: string; octave: number; freq: number; y: number; yNext: number; color: string }[] = [];

    for (let octave = 2; octave <= 6; octave++) {
      for (let i = 0; i < 12; i++) {
        const noteData = CHROMATIC_SCALE[i];
        const semitone = (octave - 4) * 12 + i;
        const freq = 440 * Math.pow(2, (semitone - 9) / 12);

        if (freq < minFreq || freq > maxFreq) continue;

        const nextSemitone = semitone + 1;
        const nextFreq = 440 * Math.pow(2, (nextSemitone - 9) / 12);

        const y = freqToY(freq);
        const yNext = freqToY(nextFreq);

        allNotes.push({
          note: noteData.note,
          octave,
          freq,
          y,
          yNext,
          color: noteData.color
        });
      }
    }

    for (const noteData of allNotes) {
      const isActive = currentNote?.note === noteData.note && currentNote?.octave === noteData.octave;
      const alpha = isActive ? 0.5 : 0.3;

      const color = noteData.color;
      const rgb = color.startsWith('#') ?
        parseInt(color.slice(1, 3), 16) + ',' +
        parseInt(color.slice(3, 5), 16) + ',' +
        parseInt(color.slice(5, 7), 16) : '0,255,136';

      ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
      ctx.fillRect(labelOffset, noteData.yNext, canvas.width - labelOffset, noteData.y - noteData.yNext);
    }

    for (const noteData of allNotes) {
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(labelOffset, noteData.y);
      ctx.lineTo(canvas.width, noteData.y);
      ctx.stroke();

      const isActive = currentNote?.note === noteData.note && currentNote?.octave === noteData.octave;
      ctx.fillStyle = isActive ? noteData.color : '#888';
      ctx.font = isActive ? 'bold 14px monospace' : '12px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${noteData.note}${noteData.octave}`, labelOffset - 10, noteData.y + 4);
    }

    const history = pitchHistory();
    if (history.length < 2) return;

    const sliceWidth = (canvas.width - labelOffset) / MAX_PITCH_HISTORY;

    for (let i = 1; i < history.length; i++) {
      const prevFreq = history[i - 1];
      const currFreq = history[i];

      const currNote = frequencyToNote(currFreq);

      const x1 = labelOffset + (i - 1) * sliceWidth;
      const x2 = labelOffset + i * sliceWidth;

      const y1 = freqToY(prevFreq);
      const y2 = freqToY(currFreq);

      const color = currNote ? CHROMATIC_SCALE.find(n => n.note === currNote.note)?.color || '#00ff88' : '#00ff88';

      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      if (i === history.length - 1 && currNote) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x2, y2, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x2, y2, 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  };

  onCleanup(() => {
    stopVisualization();
  });

  return (
    <div class="app">
      <h1>Audio Visualizer</h1>

      <div class="controls">
        <Show when={devices().length === 0}>
          <button onClick={requestMicrophonePermission} class="btn-primary">
            Request Microphone Permission
          </button>
        </Show>

        <Show when={devices().length > 0}>
          <div class="device-selector">
            <label for="microphone">Select Microphone:</label>
            <select
              id="microphone"
              value={selectedDeviceId()}
              onChange={(e) => setSelectedDeviceId(e.currentTarget.value)}
              disabled={isListening()}
            >
              <For each={devices()}>
                {(device) => (
                  <option value={device.deviceId}>{device.label}</option>
                )}
              </For>
            </select>
          </div>

          <Show when={!isListening()}>
            <button onClick={startVisualization} class="btn-primary">
              Start Visualization
            </button>
          </Show>

          <Show when={isListening()}>
            <button onClick={stopVisualization} class="btn-danger">
              Stop Visualization
            </button>
          </Show>
        </Show>

        <Show when={error()}>
          <div class="error">{error()}</div>
        </Show>
      </div>

      <div class="visualizers">
        <div class="visualizer">
          <h3>Waveform</h3>
          <canvas
            ref={canvasRef}
            width={800}
            height={200}
          />
        </div>

        <div class="visualizer">
          <h3>Pitch Over Time</h3>
          <canvas
            ref={pitchCanvasRef}
            width={800}
            height={300}
          />
        </div>
      </div>

      <Show when={isListening()}>
        <div class="note-display">
          <Show when={detectedNote()} fallback={<div class="no-note">No pitch detected</div>}>
            {(note) => (
              <>
                <div class="current-note">
                  <span class="note-name" style={{ color: CHROMATIC_SCALE.find(n => n.note === note().note)?.color }}>
                    {note().note}{note().octave}
                  </span>
                  <span class="frequency">{note().frequency} Hz</span>
                  <Show when={Math.abs(note().cents) > 5}>
                    <span class="cents" classList={{ flat: note().cents < 0, sharp: note().cents > 0 }}>
                      {note().cents > 0 ? '+' : ''}{note().cents} cents
                    </span>
                  </Show>
                </div>
              </>
            )}
          </Show>
        </div>

        <div class="chromatic-scale">
          <For each={CHROMATIC_SCALE}>
            {(scaleNote) => (
              <div
                class="scale-note"
                classList={{ active: detectedNote()?.note === scaleNote.note }}
                style={{ 'border-color': scaleNote.color }}
              >
                <span style={{ color: scaleNote.color }}>{scaleNote.note}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

export default App;
