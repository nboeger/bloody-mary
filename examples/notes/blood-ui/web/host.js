import { pumpFetchBridge } from './fetch_bridge.js';

const appEl = document.getElementById('app');
const errorEl = document.getElementById('error');

function showError(err) {
  errorEl.hidden = false;
  errorEl.textContent = err && err.message ? err.message : String(err);
}

async function start() {
  const response = await fetch('ui.wasm');
  if (!response.ok) throw new Error(`ui.wasm: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
  const handle = e.ui_open();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  function alloc(len) {
    const ptr = Number(e.blood_alloc(len, 16)) >>> 0;
    if (!ptr) throw new Error('blood_alloc failed');
    return ptr;
  }

  async function refreshView() {
    await pumpFetchBridge(instance, handle, { baseUrl: location.origin });
    const need = Number(e.ui_render(handle, 0, 0)) >>> 0;
    if (!need) return;
    const ptr = alloc(need);
    try {
      const wrote = Number(e.ui_render(handle, ptr, need)) >>> 0;
      if (wrote !== need) throw new Error(`ui_render size mismatch: ${wrote}/${need}`);
      const html = decoder.decode(new Uint8Array(e.memory.buffer, ptr, need).slice());
      appEl.innerHTML = html;
    } finally {
      e.blood_free(ptr, need);
    }
  }

  document.getElementById('refresh').addEventListener('click', async () => {
    try {
      e.ui_refresh(handle);
      await refreshView();
    } catch (err) {
      showError(err);
    }
  });
  window.addEventListener('pagehide', () => {
    try { e.ui_close(handle); } catch {}
  }, { once: true });

  await refreshView();
}

start().catch(showError);
