/**
 * RoundingOS — on-device language model test worker (labs/llm-bench.html only, not part of the app).
 * Runs a Gemma 4 family model (or a MedGemma 2 ONNX build, once one exists) with transformers.js v4.
 * Started as a module worker: new Worker('llm-worker.js', { type: 'module' }).
 *
 * Messages in:  { type: 'load', model, device: 'webgpu'|'wasm', dtype }
 *               { type: 'generate', id, system, prompt, maxNewTokens }
 *               { type: 'stop' }
 * Messages out: { type: 'progress', file, loaded, total, status }
 *               { type: 'ready', ms }
 *               { type: 'token', id, text }                    (streamed text so far, appended)
 *               { type: 'result', id, text, promptTokens, newTokens, firstTokenMs, totalMs, stopped }
 *               { type: 'error', id?, message }
 *
 * Model files come from Hugging Face the first time and stay in the browser's cache
 * (Cache Storage "transformers-cache"), so later loads work offline. Prompts never leave the device.
 */
import {
  AutoProcessor,
  Gemma4ForConditionalGeneration,
  TextStreamer,
  InterruptableStoppingCriteria,
  env,
} from '../vendor/transformers-v4/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true;
// The ONNX runtime comes from vendor/, never from a CDN. Setting both paths also stops
// transformers.js from filling in its jsDelivr default.
const base = new URL('../vendor/transformers-v4/', import.meta.url).href;
env.backends.onnx.wasm.wasmPaths = {
  mjs: `${base}ort-wasm-simd-threaded.asyncify.mjs`,
  wasm: `${base}ort-wasm-simd-threaded.asyncify.wasm`,
};
// GitHub Pages can't send the headers multi-threaded WebAssembly needs.
env.backends.onnx.wasm.numThreads = 1;

let processor = null;
let model = null;
let loadedKey = '';
const stopper = new InterruptableStoppingCriteria();

async function load({ model: id, device = 'webgpu', dtype = 'q4f16' }) {
  const key = `${id}|${device}|${dtype}`;
  if (model && loadedKey === key) return { ms: 0 };
  if (model && model.dispose) { try { await model.dispose(); } catch (e) { /* ignore */ } }
  model = null; processor = null; loadedKey = '';
  const t0 = performance.now();
  const progress_callback = (p) => {
    if (p.status === 'progress' || p.status === 'done' || p.status === 'initiate') {
      self.postMessage({ type: 'progress', file: p.file, loaded: p.loaded || 0, total: p.total || 0, status: p.status });
    }
  };
  processor = await AutoProcessor.from_pretrained(id, { progress_callback });
  model = await Gemma4ForConditionalGeneration.from_pretrained(id, { dtype, device, progress_callback });
  loadedKey = key;
  return { ms: Math.round(performance.now() - t0) };
}

async function generate({ id, system, prompt, maxNewTokens = 512 }) {
  if (!model) throw new Error('The model is not loaded yet.');
  const messages = [];
  // Plain strings: Gemma 4's chat template applies `| trim` to the system message's content,
  // which fails on a list of parts ("Unknown ArrayValue filter: trim").
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: prompt });
  const text = processor.apply_chat_template(messages, { enable_thinking: false, add_generation_prompt: true });
  // Text only: no image, no audio.
  const inputs = await processor(text, null, null, { add_special_tokens: false });
  const promptTokens = inputs.input_ids.dims.at(-1);

  stopper.reset();
  const t0 = performance.now();
  let firstTokenMs = 0;
  const streamer = new TextStreamer(processor.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (chunk) => {
      if (!firstTokenMs) firstTokenMs = performance.now() - t0;
      self.postMessage({ type: 'token', id, text: chunk });
    },
  });
  const outputs = await model.generate({
    ...inputs,
    max_new_tokens: maxNewTokens,
    do_sample: false,
    streamer,
    stopping_criteria: stopper,
  });
  const totalMs = performance.now() - t0;
  const newIds = outputs.slice(null, [promptTokens, null]);
  const decoded = processor.batch_decode(newIds, { skip_special_tokens: true })[0] || '';
  return {
    text: decoded.trim(),
    promptTokens,
    newTokens: newIds.dims.at(-1),
    firstTokenMs: Math.round(firstTokenMs),
    totalMs: Math.round(totalMs),
    stopped: stopper.interrupted,
  };
}

// Errors that escape a promise (for example a lost GPU device) would otherwise vanish silently.
self.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  self.postMessage({ type: 'error', message: String((r && r.message) || r || 'unknown error') });
});

self.onmessage = async (e) => {
  const msg = e.data || {};
  try {
    if (msg.type === 'load') {
      const r = await load(msg);
      self.postMessage({ type: 'ready', ms: r.ms });
    } else if (msg.type === 'generate') {
      const r = await generate(msg);
      self.postMessage({ type: 'result', id: msg.id, ...r });
    } else if (msg.type === 'stop') {
      stopper.interrupt();
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: String((err && err.message) || err) });
  }
};
