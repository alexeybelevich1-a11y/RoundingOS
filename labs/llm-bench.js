/* RoundingOS on-device language model test page (labs/llm-bench.html). Not part of the app.
 * Measures load time, time to first word and generation speed for a Gemma 4 family model on this device,
 * on one made-up patient, and flags numbers in the output that the chart doesn't contain.
 * Nothing is saved, and nothing is sent anywhere. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);

  /* Fictional patient: invented for this test page, not based on anyone. */
  const CHART = [
    'Patient: Testpatient Alpha, 72 F, room 12. Code status: Full. Allergies: NKDA.',
    'Admitted: hospital day 4. Reason: acute on chronic HFrEF exacerbation (EF 30%).',
    'History: HFrEF, CKD stage 3a, type 2 diabetes, paroxysmal AF on apixaban.',
    'Course:',
    '- Day 1: dyspnea, 3+ leg edema, BNP 1850, CXR with pulmonary edema. IV furosemide 40 mg twice daily.',
    '- Day 2: net negative 2.1 L. Creatinine 1.4 (baseline 1.2). Potassium 3.6, repleted.',
    '- Day 3: net negative 1.8 L. Weight 81.2 kg (admission 85.0 kg). On room air.',
    '- Day 4: edema 1+, walking in the hall. Creatinine 1.3. Switched to oral furosemide 40 mg daily.',
    'Consults: cardiology (no new recommendations beyond diuresis and GDMT titration).',
    'Medications on day 4: furosemide 40 mg PO daily, metoprolol succinate 50 mg daily, sacubitril-valsartan 24-26 mg twice daily, apixaban 5 mg twice daily, insulin glargine 14 units nightly.',
    'Plan: likely discharge tomorrow if weight stable; BMP in the morning; cardiology clinic in 1 week.',
  ].join('\n');

  const DICTATION = 'Testpatient Alpha seen this morning, says breathing is much better, slept flat last night, '
    + 'no chest pain. On exam lungs have faint bibasilar crackles, one plus edema at the ankles, irregular rhythm, '
    + 'rate in the 80s. Assessment heart failure exacerbation improving, creatinine one point three. '
    + 'Plan continue oral furosemide forty daily, BMP in the morning, likely home tomorrow.';

  const SYSTEM = 'You are a careful hospitalist assistant writing drafts for a physician to review. '
    + 'Use only facts stated in the input. Never add numbers, doses or results that are not in the input. '
    + 'If something is missing, write *** in its place.';

  const TASKS = {
    course: `Write the "Hospital course" section of a discharge summary for this patient, in 1–2 short paragraphs.\n\nChart:\n${CHART}`,
    ipass: 'Write an I-PASS sign-out for the night team for this patient: Illness severity (stable / watcher / unstable), '
      + `Patient summary (2–3 lines), Action list, Situation awareness and contingency (if/then lines). Keep it short.\n\nChart:\n${CHART}`,
    soap: 'Turn this dictation into progress note fields. Reply with JSON only, no other text, with exactly these keys: '
      + `"subjective", "exam", "assessment_plan". Each value is a string.\n\nDictation:\n${DICTATION}`,
    custom: `Chart:\n${CHART}\n\nQuestion: `,
  };

  const results = { device: {}, model: {}, runs: [] };
  const fmtMs = ms => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
  const fmtGB = b => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : `${(b / 1048576).toFixed(0)} MB`);

  /* ---------- device ---------- */
  async function deviceInfo() {
    const d = results.device;
    d.userAgent = navigator.userAgent;
    d.cores = navigator.hardwareConcurrency || '?';
    d.memory = navigator.deviceMemory ? `${navigator.deviceMemory} GB${navigator.deviceMemory === 8 ? ' (or more: some browsers report at most 8)' : ''}` : '?';
    d.webgpu = 'no';
    if (navigator.gpu) {
      try {
        const a = await navigator.gpu.requestAdapter();
        if (a) {
          const info = a.info || {};
          d.webgpu = 'yes';
          d.gpu = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || '?';
          d.gpuMaxBuffer = fmtGB(a.limits.maxBufferSize);
          d.shaderF16 = a.features.has('shader-f16') ? 'yes' : 'no';
        } else d.webgpu = 'no adapter';
      } catch (e) { d.webgpu = 'error'; }
    }
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      d.storageFree = est.quota ? fmtGB(est.quota - (est.usage || 0)) : '?';
    }
    $('deviceInfo').textContent = Object.entries(d).map(([k, v]) => `${k}: ${v}`).join('\n');
    const phone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    if (phone) $('llmModel').value = 'onnx-community/gemma-4-E2B-it-ONNX';
    if (d.webgpu !== 'yes') { $('llmDevice').value = 'wasm'; $('llmDtype').value = 'q4'; }
    if (d.webgpu === 'yes' && d.shaderF16 === 'no') $('llmDtype').value = 'q4';
    report();
  }

  /* ---------- worker ---------- */
  let worker = null, ready = false, nextId = 1, running = null;
  const fileSizes = new Map();

  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker('llm-worker.js', { type: 'module' });
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m);
      else if (m.type === 'ready') onReady(m);
      else if (m.type === 'token' && running && m.id === running.id) {
        running.streamed += m.text;
        $('output').textContent = running.streamed;
        if (!running.firstAt) running.firstAt = performance.now();
      } else if (m.type === 'result') onResult(m);
      else if (m.type === 'error') onError(m);
    };
    worker.onerror = (e) => onError({ message: `Worker failed: ${e.message || 'see the console'}` });
    return worker;
  }

  function onProgress(m) {
    if (m.total) fileSizes.set(m.file, { loaded: m.loaded, total: m.total, done: m.status === 'done' });
    const all = [...fileSizes.values()];
    const total = all.reduce((a, b) => a + b.total, 0);
    const loaded = all.reduce((a, b) => a + b.loaded, 0);
    if (total) {
      $('llmProgress').classList.remove('hidden');
      $('llmProgress').value = loaded / total;
      downloaded = { loaded, total, file: m.file };
      showLoadStatus();
    }
  }

  /* After the download, the model still has to be set up on the GPU, which can take minutes and
   * gives no progress events. A ticking clock shows it's still working. */
  let downloaded = null, loadTick = null;
  const fmtClock = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function showLoadStatus() {
    const elapsed = performance.now() - loadT0;
    if (downloaded && downloaded.loaded < downloaded.total) {
      $('llmStatus').textContent = `Downloading ${fmtGB(downloaded.loaded)} / ${fmtGB(downloaded.total)} (${downloaded.file})`;
      return;
    }
    let text = `${downloaded ? `Downloaded ${fmtGB(downloaded.total)}. ` : ''}Setting up the model on the ${$('llmDevice').value === 'webgpu' ? 'GPU' : 'CPU'}… ${fmtClock(elapsed)}`;
    if (elapsed > 6 * 60000) {
      text += ' — this is taking long. If it doesn\'t finish, this device may not be able to hold the model: reload the page and try Gemma 4 E2B.';
    }
    $('llmStatus').textContent = text;
  }
  function stopLoadTick() { clearInterval(loadTick); loadTick = null; }

  let loadT0 = 0;
  function modelId() {
    return $('llmModel').value === 'custom' ? $('llmCustom').value.trim().replace(/^https:\/\/huggingface\.co\//, '') : $('llmModel').value;
  }

  function loadModel() {
    const id = modelId();
    if (!id) { $('llmStatus').textContent = 'Enter a repo id first'; return; }
    // Phones give one browser tab far less memory than the model needs; Chrome then kills the tab ("Aw, Snap").
    if (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) && !loadModel.warned) {
      loadModel.warned = true;
      $('llmStatus').textContent = 'Phones usually run out of memory with these models and the page crashes ("Aw, Snap"). '
        + 'If that happened already, the phone can\'t run it. Tap Load model again to try anyway.';
      return;
    }
    ready = false;
    fileSizes.clear();
    $('run').disabled = true;
    $('llmStatus').classList.remove('error');
    $('llmStatus').textContent = 'Loading… (the first time takes a while)';
    $('llmLoad').disabled = true;
    loadT0 = performance.now();
    downloaded = null;
    stopLoadTick();
    loadTick = setInterval(showLoadStatus, 1000);
    ensureWorker().postMessage({ type: 'load', model: id, device: $('llmDevice').value, dtype: $('llmDtype').value });
  }

  function onReady() {
    stopLoadTick();
    const ms = performance.now() - loadT0;
    const bytes = [...fileSizes.values()].reduce((a, b) => a + b.total, 0);
    results.model = { id: modelId(), device: $('llmDevice').value, dtype: $('llmDtype').value, loadMs: Math.round(ms), size: bytes ? fmtGB(bytes) : 'from cache' };
    $('llmStatus').textContent = `Ready in ${fmtMs(ms)}${bytes ? ` (${fmtGB(bytes)} downloaded)` : ' (from cache)'}`;
    $('llmProgress').classList.add('hidden');
    $('llmLoad').disabled = false;
    $('run').disabled = false;
    ready = true;
    report();
  }

  function onError(m) {
    const msg = /401|403|gated|Unauthorized/i.test(m.message)
      ? `${m.message} — this repo is gated or private, so the browser can't download it.`
      : /Failed to fetch|404/i.test(m.message)
        ? `${m.message} — check the connection and the repo id (it needs ONNX files for transformers.js).`
        : /device|out of memory|allocat|buffer|lost/i.test(m.message)
          ? `${m.message} — the GPU ran out of room for this model. Reload the page and try Gemma 4 E2B.`
          : m.message;
    if (running) {
      $('runStatus').textContent = `Failed: ${msg}`;
      $('runStatus').classList.add('error');
      running = null;
      $('run').disabled = false; $('stop').disabled = true;
    } else {
      stopLoadTick();
      $('llmStatus').textContent = `Failed: ${msg}`;
      $('llmStatus').classList.add('error');
      $('llmLoad').disabled = false;
    }
  }

  /* ---------- run ---------- */
  function setTask() {
    $('prompt').value = TASKS[$('task').value];
  }

  function run() {
    if (!ready || running) return;
    const prompt = $('prompt').value;
    running = { id: nextId++, task: $('task').value, prompt, streamed: '', firstAt: 0 };
    $('output').textContent = '';
    $('output').classList.remove('error');
    $('speed').textContent = '…';
    $('checks').textContent = '–';
    $('runStatus').classList.remove('error');
    $('runStatus').textContent = 'Reading the prompt…';
    $('run').disabled = true; $('stop').disabled = false;
    worker.postMessage({ type: 'generate', id: running.id, system: SYSTEM, prompt, maxNewTokens: Number($('maxTokens').value) });
  }

  function onResult(m) {
    if (!running || m.id !== running.id) return;
    const r = running;
    running = null;
    $('run').disabled = false; $('stop').disabled = true;
    $('runStatus').textContent = m.stopped ? 'Stopped' : 'Done';
    const genS = Math.max(0.001, (m.totalMs - m.firstTokenMs) / 1000);
    const tps = m.newTokens > 1 ? (m.newTokens - 1) / genS : 0;
    $('speed').textContent = `${m.promptTokens} prompt tokens read in ${fmtMs(m.firstTokenMs)} (time to first word); `
      + `${m.newTokens} tokens written at ${tps.toFixed(1)} tokens/s; ${fmtMs(m.totalMs)} in all`;

    const extra = unsupportedNumbers(m.text, r.prompt);
    renderFlagged($('output'), m.text, extra);
    const checks = [extra.length ? `${extra.length} number(s) not in the chart: ${extra.join(', ')}` : 'Every number is in the chart'];
    let json = '';
    if (r.task === 'soap') {
      json = checkJson(m.text);
      checks.push(json);
    }
    $('checks').textContent = checks.join('\n');
    results.runs.push({
      task: r.task, promptTokens: m.promptTokens, newTokens: m.newTokens, firstMs: m.firstTokenMs,
      totalMs: m.totalMs, tps: +tps.toFixed(1), extraNumbers: extra.length, json, stopped: m.stopped,
    });
    report();
  }

  /* Numbers in the output that never appear in the prompt. Catches invented labs, doses and dates;
   * a number written as a word ("forty") in the source shows up here too, so read the list, don't trust it blindly. */
  const NUM = /\d+(?:\.\d+)?/g;
  function unsupportedNumbers(out, source) {
    const have = new Set(source.match(NUM) || []);
    const seen = new Set();
    for (const n of out.match(NUM) || []) if (!have.has(n)) seen.add(n);
    return [...seen];
  }

  function renderFlagged(el, text, extra) {
    el.textContent = '';
    if (!extra.length) { el.textContent = text || '(nothing written)'; return; }
    const bad = new Set(extra);
    let last = 0;
    for (const m of text.matchAll(NUM)) {
      if (!bad.has(m[0])) continue;
      el.append(document.createTextNode(text.slice(last, m.index)));
      const span = document.createElement('span');
      span.className = 'flag';
      span.title = 'Not in the chart';
      span.textContent = m[0];
      el.append(span);
      last = m.index + m[0].length;
    }
    el.append(document.createTextNode(text.slice(last)));
  }

  function checkJson(text) {
    const body = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
    try {
      const o = JSON.parse(body);
      const keys = ['subjective', 'exam', 'assessment_plan'];
      const missing = keys.filter(k => typeof o[k] !== 'string');
      return missing.length ? `JSON parsed, missing: ${missing.join(', ')}` : 'JSON valid, all 3 fields';
    } catch (e) {
      return 'Not valid JSON';
    }
  }

  function stop() {
    if (running) worker.postMessage({ type: 'stop' });
  }

  /* ---------- report (timings only, no output text) ---------- */
  function report() {
    const d = results.device;
    const lines = [
      `RoundingOS language model test, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      `Device: ${d.userAgent}`,
      `Cores ${d.cores}, memory ${d.memory}, WebGPU ${d.webgpu}${d.gpu ? ` (${d.gpu}, max buffer ${d.gpuMaxBuffer}, f16 ${d.shaderF16})` : ''}, free storage ${d.storageFree || '?'}`,
    ];
    const mo = results.model;
    if (mo.loadMs) lines.push(`Model: ${mo.id} on ${mo.device} (${mo.dtype}), loaded in ${fmtMs(mo.loadMs)}, ${mo.size}`);
    for (const x of results.runs) {
      lines.push(`Task ${x.task}: ${x.promptTokens} in → first word ${fmtMs(x.firstMs)}, ${x.newTokens} out at ${x.tps} tok/s, `
        + `${fmtMs(x.totalMs)} total, ${x.extraNumbers} unsupported number(s)${x.json ? `, ${x.json}` : ''}${x.stopped ? ', stopped early' : ''}`);
    }
    $('report').textContent = lines.join('\n');
  }

  async function copyReport() {
    try { await navigator.clipboard.writeText($('report').textContent); $('copyStatus').textContent = 'Copied'; }
    catch (e) { $('copyStatus').textContent = 'Select the text above and copy it'; }
  }

  $('chartText').textContent = `${CHART}\n\nDictation used by the JSON task:\n${DICTATION}`;
  $('llmModel').addEventListener('change', () => { $('customWrap').classList.toggle('hidden', $('llmModel').value !== 'custom'); });
  $('llmDevice').addEventListener('change', () => { $('llmDtype').value = $('llmDevice').value === 'webgpu' ? 'q4f16' : 'q4'; });
  $('llmLoad').addEventListener('click', loadModel);
  $('task').addEventListener('change', setTask);
  $('run').addEventListener('click', run);
  $('stop').addEventListener('click', stop);
  $('copyReport').addEventListener('click', copyReport);
  setTask();
  deviceInfo();
})();
