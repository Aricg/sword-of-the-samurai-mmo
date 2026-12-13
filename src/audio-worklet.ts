// The game's sound on the audio thread: mono chunks from the page (audio.ts), played on both channels. Like
// OpenSamurai/frontend/main.c's audio(), a chunk is dropped while more than a quarter of a second is waiting.

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare const sampleRate: number;

class GameSound extends AudioWorkletProcessor {
  private chunks: Float32Array[] = [];
  private offset = 0;
  private queued = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Float32Array | "clear">) => {
      if (e.data === "clear") {
        this.chunks = [], this.offset = 0, this.queued = 0;
        return;
      }
      if (this.queued > sampleRate / 4) return;
      this.chunks.push(e.data);
      this.queued += e.data.length;
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    for (let k = 0; k < out[0].length; k++) {
      let v = 0;
      const chunk = this.chunks[0];
      if (chunk) {
        v = chunk[this.offset++];
        this.queued--;
        if (this.offset >= chunk.length) this.chunks.shift(), this.offset = 0;
      }
      for (const channel of out) channel[k] = v;
    }
    return true;
  }
}

registerProcessor("game-sound", GameSound);
