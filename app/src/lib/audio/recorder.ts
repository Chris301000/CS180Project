// Captures what's connected to it, sample for sample, on the audio thread.

/** A stretch of captured sound: one list of samples per speaker (left, right). */
export type Chunk = Float32Array[]

export interface Recorder {
  /** Connect what should be recorded to this. */
  input: AudioNode
  /** Starts capturing at exactly this time, in seconds on the context's clock. */
  start(time: number): void
}

/** How many samples are handed over at a time, about a fifth of a second. */
export const CHUNK_LENGTH = 8192

// The code that runs on the audio thread. As text, because it's loaded there
// separately from the rest of the app.
const PROCESSOR = `
registerProcessor('recorder', class extends AudioWorkletProcessor {
  startFrame = Infinity
  filled = 0
  chunk = [new Float32Array(${CHUNK_LENGTH}), new Float32Array(${CHUNK_LENGTH})]
  constructor() {
    super()
    this.port.onmessage = (e) => { this.startFrame = e.data }
  }
  process([input]) {
    for (let i = Math.max(0, this.startFrame - currentFrame); i < 128; i++) {
      // Nothing connected or playing is silence. A mono input plays on both sides.
      this.chunk[0][this.filled] = input[0] ? input[0][i] : 0
      this.chunk[1][this.filled] = input.length ? (input[1] || input[0])[i] : 0
      if (++this.filled === ${CHUNK_LENGTH}) {
        this.port.postMessage(this.chunk, this.chunk.map((c) => c.buffer))
        this.chunk = [new Float32Array(${CHUNK_LENGTH}), new Float32Array(${CHUNK_LENGTH})]
        this.filled = 0
      }
    }
    return true
  }
})`

export async function createRecorder(context: AudioContext, onChunk: (chunk: Chunk) => void): Promise<Recorder> {
  const url = URL.createObjectURL(new Blob([PROCESSOR], { type: 'text/javascript' }))
  try {
    await context.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
  const node = new AudioWorkletNode(context, 'recorder')
  node.port.onmessage = (e: MessageEvent<Chunk>) => onChunk(e.data)
  // It outputs only silence, but has to lead somewhere for the browser to run it.
  node.connect(context.destination)
  return {
    input: node,
    start: (time) => node.port.postMessage(Math.round(time * context.sampleRate)),
  }
}
