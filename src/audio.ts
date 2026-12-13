// The game's sound (GameHost.audio: 44100 samples a second, mono, 16-bit) to Web Audio, through audio-worklet.ts.
import workletUrl from "./audio-worklet.ts?worker&url";

export interface GameAudio {
  push(samples: Int16Array): void;
  setVolume(v: number): void;
}

/** Best called from a user gesture (a click); without one the browser holds the sound until the first key or click. */
export async function startAudio(): Promise<GameAudio> {
  const context = new AudioContext({ sampleRate: 44100, latencyHint: "interactive" });
  await context.audioWorklet.addModule(workletUrl);
  const node = new AudioWorkletNode(context, "game-sound", { numberOfInputs: 0, outputChannelCount: [2] });
  const gain = context.createGain();
  node.connect(gain).connect(context.destination);
  // (resume() waits for a gesture when there was none: not awaited, and tried again at the next one)
  void context.resume();
  const resume = () => void context.resume();
  addEventListener("keydown", resume);
  addEventListener("pointerdown", resume);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) node.port.postMessage("clear");
  });
  return {
    push(samples) {
      const f = new Float32Array(samples.length);
      for (let k = 0; k < samples.length; k++) f[k] = samples[k] / 32768;
      node.port.postMessage(f, [f.buffer]);
    },
    setVolume(v) {
      gain.gain.value = v;
    },
  };
}
