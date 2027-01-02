// Adapted from libreoffice-wasm v0.2.0 (coop.js + engine.html). See LICENSE.
// Cooperative pthreads for an Emscripten build on a page WITHOUT cross-origin isolation
// (loaded by engine.html before soffice.js; built by build/pack.sh).
// Every pthread runs on THIS thread: a "worker" is a hidden same-origin iframe (its own
// globals, same event loop) holding the SAME WebAssembly.Memory object -- nothing is
// posted between agents, so no isolation is needed. The wasm's atomic waits were
// rewritten (coopwait.cjs) into coop.wait32/wait64 imports; under JSPI they park only
// the calling thread's stack until coop.notify wakes it.
(function () {
  'use strict';
  const ORIGIN = 'https://appassets.androidplatform.net';
  if (parent === window || location.href !== ORIGIN + '/engine/engine.html') return;
  const BIN = ORIGIN + '/engine/bin/';
  const CORE = BIN + 'soffice.js';
  // Hide runtime diagnostics, which can contain fragments of the source file.
  const log = () => finish('runtime');
  // The constructor is hidden without isolation, but a shared memory's buffer still is one.
  if (typeof SharedArrayBuffer === 'undefined') {
    globalThis.SharedArrayBuffer = new WebAssembly.Memory({ initial: 0, maximum: 0, shared: true }).buffer.constructor;
  }
  let memory = null;
  const waiters = new Map();          // addr -> [{resolve, timer}]
  const stats = window.__coopStats = { waits: 0, suspends: 0, notifies: 0, woken: 0, timeouts: 0, syncWaits: 0 };
  const view32 = () => new Int32Array(memory.buffer);
  const view64 = () => new BigInt64Array(memory.buffer);
  function park(addr, timeoutNs) {
    stats.suspends++;
    // A pause whose stack has JS frames between the wait and the thread entry cannot
    // suspend (JSPI throws SuspendError). window.__coopDebug records those stacks.
    if (window.__coopDebug) try { const st = new Error().stack.split('\n').slice(2).filter((l) => !/wasm-function|wasm:\/\//.test(l)).map((l) => l.trim().replace(/\(http[^)]*\/([^/:]+):\d+:\d+\)/, '($1)'));
      const key = st.slice(0, 6).join(' < '); (window.__coopStacks = window.__coopStacks || new Map()).set(key, ((window.__coopStacks.get(key)) || 0) + 1); } catch (_) {}
    return new Promise((resolve) => {
      const rec = { resolve, timer: 0 };
      if (timeoutNs >= 0n) {
        const ms = Number(timeoutNs / 1000000n);
        rec.timer = setTimeout(() => { const l = waiters.get(addr); if (l) { const i = l.indexOf(rec); if (i >= 0) l.splice(i, 1); }
          stats.timeouts++; resolve(2); }, ms);
      }
      let l = waiters.get(addr); if (!l) waiters.set(addr, l = []); l.push(rec);
    });
  }
  const wait32 = new WebAssembly.Suspending((addr, expected, timeout) => {
    stats.waits++;
    if (Atomics.load(view32(), addr >> 2) !== expected) return 1;          // "not-equal"
    return park(addr, timeout);
  });
  const wait64 = new WebAssembly.Suspending((addr, expected, timeout) => {
    stats.waits++;
    if (Atomics.load(view64(), addr >> 3) !== expected) return 1;
    return park(addr, timeout);
  });
  function notify(addr, count) {
    stats.notifies++;
    let n = 0; const l = waiters.get(addr);
    if (l) { while (l.length && (count < 0 || n < count)) { const r = l.shift(); clearTimeout(r.timer); r.resolve(0); n++; } if (!l.length) waiters.delete(addr); }
    stats.woken += n;
    // and real waiters (the glue's Atomics.waitAsync on thread mailboxes)
    try { n += Atomics.notify(view32(), addr >> 2, count < 0 ? Infinity : Math.max(0, count - n)); } catch (_) {}
    return n;
  }
  window.__coop = { wait32, wait64, notify, setMemory: (m) => { memory = m; } };

  // ---- fake Worker: an iframe realm on this thread ----
  let nextId = 1;
  class CoopWorker {
    constructor(url, opts) {
      this.id = nextId++;
      // a pthread spawning a thread has no script name (eval-loaded): reuse the main one
      if (url == null || url === 'undefined') url = CoopWorker.url; else CoopWorker.url = CoopWorker.url || url;
      if (url !== CORE) throw new Error('unexpected worker');
      this.onmessage = null; this.onerror = null;
      const name = (opts && opts.name) || ('em-pthread_' + this.id);
      const f = document.createElement('iframe');
      f.style.display = 'none'; f.name = name; document.body.appendChild(f);
      this.frame = f; const w = f.contentWindow; this.win = w;
      (window.__coopRealms = window.__coopRealms || []).push(w);   // every thread realm (editor.html)
      const self = this;
      w.name = name;
      // a worker's global API, inside the iframe realm
      w.importScripts = (...urls) => { for (const u of urls) {
          if (u !== CORE) throw new Error('unexpected script');
          const x = new XMLHttpRequest(); x.open('GET', CORE, false); x.send();
          if (x.status !== 200 || x.responseURL !== CORE) throw new Error('missing script');
          w.eval(x.responseText + '\n//# sourceURL=' + CORE); } };
      w.postMessage = (msg, tr) => { const d = msg, ports = (Array.isArray(tr) ? tr : (tr && tr.transfer) || []).filter((x) => x instanceof MessagePort); setTimeout(() => { try { self.onmessage && self.onmessage({ data: d, ports }); } catch (e) { log('parent onmessage threw', e && e.stack || e); } }, 0); };
      w.close = () => self.terminate();
      w.__coop = window.__coop;
      w.__coopMain = window;   // the runtime's main thread (NOT top: the engine is itself an iframe)
      // Emscripten 4 tells a worker by WorkerGlobalScope: without it the iframe takes
      // itself for the main thread (allocates its own memory, spawns real Workers).
      w.WorkerGlobalScope = function WorkerGlobalScope() {};
      w.Worker = CoopWorker;
      if (typeof w.SharedArrayBuffer === 'undefined') w.SharedArrayBuffer = window.SharedArrayBuffer;
      setTimeout(() => { try { w.importScripts(url); } catch (e) { log('worker load failed', e && e.stack || e); self.onerror && self.onerror(e); } }, 0);
    }
    postMessage(msg, tr) { const w = this.win, ports = (Array.isArray(tr) ? tr : (tr && tr.transfer) || []).filter((x) => x instanceof MessagePort); setTimeout(() => { try { if (msg && msg.wasmMemory) window.__coop.setMemory(msg.wasmMemory); w.onmessage && w.onmessage({ data: msg, ports }); } catch (e) { log('worker onmessage threw', e && e.stack || e); } }, 0); }
    terminate() { const r = window.__coopRealms; if (r) { const i = r.indexOf(this.win); if (i >= 0) r.splice(i, 1); } try { this.frame.remove(); } catch (_) {} }
    addEventListener(t, fn) { if (t === 'message') this.onmessage = fn; else if (t === 'error') this.onerror = fn; }
    unref() {} ref() {}
  }
  window.Worker = CoopWorker;
  window.__coopLogFn = log;

  // One allowlisted office command per fresh runtime. The parent cannot pass
  // a path, a command line, a script URL or any other conversion filter.
  let started = false, done = false, timer, writing = false, stable = 0, moduleName;
  const target = '/tmp/out/input.pdf';
  function finish(error, bytes) {
    if (!started || done) return;
    done = true;
    clearInterval(timer);
    parent.postMessage({type:'lo-done', error, bytes}, ORIGIN, bytes ? [bytes] : []);
  }
  function onLine(line) {
    if (/^Error:/.test(line)) finish('document');
    if (/^convert .* -> \/tmp\/out\/input\.pdf using filter\b/.test(line)) {
      if (!line.includes(moduleName + ' document')) return finish('document');
      writing = true;
    }
  }
  // Headless soffice's event loop stays alive. Wait for the output to be
  // closed twice in a row before handing the bytes back to the caller.
  function checkDone() {
    if (!writing || done || !window.FS) return;
    const fs = window.FS;
    try {
      const open = fs.streams.some(s => s && s.path?.startsWith('/tmp/out'));
      stable = !open && fs.stat(target).size > 0 ? stable + 1 : 0;
    } catch { stable = 0; }
    if (stable >= 2) {
      try {
        const output = fs.readFile(target);
        finish(null, output.buffer);
      } catch { finish('runtime'); }
    }
  }
  function start(e) {
    if (e.origin !== ORIGIN || e.source !== parent || started || e.data?.type !== 'lo-run') return;
    started = true;
    removeEventListener('message', start);
    let {kind, bytes, regular, bold, includeHidden} = e.data;
    if (!['ppt', 'pptx', 'doc', 'docx', 'xls', 'xlsx'].includes(kind) || ![bytes, regular, bold].every(v => v instanceof ArrayBuffer && v.byteLength)) {
      return finish('document');
    }
    const input = '/tmp/in/input.' + kind;
    moduleName = kind.startsWith('ppt') ? 'Impress' : kind.startsWith('doc') ? 'Writer' : 'Calc';
    let filter = 'pdf:' + moduleName.toLowerCase() + '_pdf_Export';
    if (moduleName === 'Impress') filter += ':' + JSON.stringify({
      ExportHiddenSlides: {type: 'boolean', value: includeHidden === true ? 'true' : 'false'}
    });
    addEventListener('error', () => finish('runtime'));
    addEventListener('unhandledrejection', () => finish('runtime'));
    window.Module = {
      arguments: ['--headless', '--norestore', '--convert-to', filter, '--outdir', '/tmp/out', input],
      locateFile: name => {
        if (!['soffice.wasm', 'soffice.js', 'soffice.data', 'soffice.data.js.metadata'].includes(name)) throw new Error('unexpected asset');
        return BIN + name;
      },
      mainScriptUrlOrBlob: CORE,
      print: t => onLine(String(t)),
      printErr: t => onLine(String(t)),
      preRun: [() => {
        const fs = window.FS, fd = '/instdir/share/fonts/truetype/';
        fs.mkdirTree('/tmp/in');
        fs.mkdirTree('/tmp/out');
        fs.mkdirTree(fd);
        fs.writeFile(input, new Uint8Array(bytes));
        fs.writeFile(fd + '400.ttf', new Uint8Array(regular));
        fs.writeFile(fd + '700.ttf', new Uint8Array(bold));
        bytes = regular = bold = null;
        parent.postMessage({type:'lo-rendering'}, ORIGIN);
      }],
      onExit: code => { if (code || !writing) finish('document'); },
      onAbort: () => finish('runtime')
    };
    const script = document.createElement('script');
    script.src = CORE;
    script.onerror = () => finish('runtime');
    document.body.appendChild(script);
    timer = setInterval(checkDone, 250);
  }
  addEventListener('message', start);
  parent.postMessage({type:'lo-ready'}, ORIGIN);
})();
