const PROCESSOR_NAME = 'source-studio-mix-quantum';
class StudioMixQuantum extends AudioWorkletProcessor {
  process(_inputs, outputs) {
    this.port.postMessage({ frames: outputs[0][0].length, sampleRate });
    return false;
  }
}
registerProcessor(PROCESSOR_NAME, StudioMixQuantum);
