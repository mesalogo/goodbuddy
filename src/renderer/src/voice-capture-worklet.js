/* global AudioWorkletProcessor, registerProcessor */

// Loaded as a separate file: the CSP refuses data: and blob: scripts.
const batchSamples = 640 // 40 ms at 16 kHz

/** Turns microphone input into batches of mono PCM16. */
class VoiceCapture extends AudioWorkletProcessor {
  batch = new Int16Array(batchSamples)
  length = 0

  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (const sample of channel) {
      this.batch[this.length++] = Math.max(-1, Math.min(1, sample)) * 32767
      if (this.length === batchSamples) {
        this.port.postMessage(this.batch.buffer, [this.batch.buffer])
        this.batch = new Int16Array(batchSamples)
        this.length = 0
      }
    }
    return true
  }
}

registerProcessor('voice-capture', VoiceCapture)
