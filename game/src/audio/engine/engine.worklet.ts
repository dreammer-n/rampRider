// AudioWorklet processor for the engine (bundled on its own by Vite: `?worker&url`). The DSP is engineDsp.ts; the
// main thread sets rpm / throttle / cut / brightness / gain as k-rate params and posts ENGINE.dsp when it changes.
import { EngineDsp } from './engineDsp';
import { ENGINE } from './engineConfig';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; }

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const k = (name: string, defaultValue: number, maxValue: number) => ({ name, defaultValue, minValue: 0, maxValue, automationRate: 'k-rate' });
    return [k('rpm', 1500, 20000), k('throttle', 0, 1), k('cut', 0, 1), k('bright', 1, 3), k('gain', 1, 4)];
  }

  private dsp = new EngineDsp(sampleRate, ENGINE.dsp);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent) => this.dsp.configure(e.data);
  }

  process(_in: Float32Array[][], outputs: Float32Array[][], p: Record<string, Float32Array>): boolean {
    const out = outputs[0];
    if (!out || !out[0]) return true;
    const d = this.dsp;
    d.rpm = p.rpm[0]; d.throttle = p.throttle[0]; d.cut = p.cut[0]; d.bright = p.bright[0]; d.gain = p.gain[0];
    d.render(out[0]);
    for (let c = 1; c < out.length; c++) out[c].set(out[0]);
    return true;
  }
}

registerProcessor('rr-engine', EngineProcessor);
