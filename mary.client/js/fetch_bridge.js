// Minimal browser fetch bridge for Blood Wasm (mary.client wire format).
// The Blood side exposes two exports:
//   mary_fetch_write_next(handle: u64, outPtr: i32, outLen: i32) -> u64
//   mary_fetch_complete(handle: u64, bytesPtr: i32, bytesLen: i32) -> bool
// See README.md for the full ABI contract.

const MAGIC_REQUEST = 0x4d525931;
const MAGIC_RESPONSE = 0x4d525932;
const METHOD_TAGS = new Map([
  ['GET', 1],
  ['POST', 2],
  ['PUT', 3],
  ['PATCH', 4],
  ['DELETE', 5],
  ['HEAD', 6],
]);
const TAG_METHODS = new Map([...METHOD_TAGS].map(([name, tag]) => [tag, name]));
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesOf(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (typeof value === 'string') return encoder.encode(value);
  return new Uint8Array(0);
}

function strBytes(value) {
  return encoder.encode(value ?? '');
}

export function encodeRequest({ id, method, url = '', headers = '', body = new Uint8Array(0) }) {
  const tag = METHOD_TAGS.get(String(method).toUpperCase());
  if (!tag) throw new Error(`Unknown method: ${method}`);
  const urlBytes = strBytes(url);
  const headerBytes = strBytes(headers);
  const bodyBytes = bytesOf(body);
  const size = 4 + 8 + 2 + 4 + urlBytes.length + 4 + headerBytes.length + 4 + bodyBytes.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  view.setUint32(at, MAGIC_REQUEST, true); at += 4;
  view.setBigUint64(at, BigInt(id), true); at += 8;
  view.setUint16(at, tag, true); at += 2;
  view.setUint32(at, urlBytes.length, true); at += 4;
  out.set(urlBytes, at); at += urlBytes.length;
  view.setUint32(at, headerBytes.length, true); at += 4;
  out.set(headerBytes, at); at += headerBytes.length;
  view.setUint32(at, bodyBytes.length, true); at += 4;
  out.set(bodyBytes, at);
  return out;
}

export function decodeRequest(bytes) {
  const data = bytesOf(bytes);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 0;
  const need = n => {
    if (at + n > data.length) throw new Error('Truncated request frame');
  };
  need(4); const magic = view.getUint32(at, true); at += 4;
  if (magic !== MAGIC_REQUEST) throw new Error('Invalid request magic');
  need(8); const id = view.getBigUint64(at, true); at += 8;
  need(2); const tag = view.getUint16(at, true); at += 2;
  const method = TAG_METHODS.get(tag);
  if (!method) throw new Error(`Unknown method tag: ${tag}`);
  const readStr = () => {
    need(4); const len = view.getUint32(at, true); at += 4;
    need(len); const value = decoder.decode(data.subarray(at, at + len)); at += len;
    return value;
  };
  const url = readStr();
  const headers = readStr();
  need(4); const bodyLen = view.getUint32(at, true); at += 4;
  need(bodyLen); const body = data.slice(at, at + bodyLen); at += bodyLen;
  if (at !== data.length) throw new Error('Trailing request bytes');
  return { id, method, url, headers, body };
}

export function encodeResponse({ id, status, headers = '', body = new Uint8Array(0) }) {
  const headerBytes = strBytes(headers);
  const bodyBytes = bytesOf(body);
  const size = 4 + 8 + 2 + 4 + headerBytes.length + 4 + bodyBytes.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  view.setUint32(at, MAGIC_RESPONSE, true); at += 4;
  view.setBigUint64(at, BigInt(id), true); at += 8;
  view.setUint16(at, status, true); at += 2;
  view.setUint32(at, headerBytes.length, true); at += 4;
  out.set(headerBytes, at); at += headerBytes.length;
  view.setUint32(at, bodyBytes.length, true); at += 4;
  out.set(bodyBytes, at);
  return out;
}

export function decodeResponse(bytes) {
  const data = bytesOf(bytes);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 0;
  const need = n => {
    if (at + n > data.length) throw new Error('Truncated response frame');
  };
  need(4); const magic = view.getUint32(at, true); at += 4;
  if (magic !== MAGIC_RESPONSE) throw new Error('Invalid response magic');
  need(8); const id = view.getBigUint64(at, true); at += 8;
  need(2); const status = view.getUint16(at, true); at += 2;
  need(4); const headerLen = view.getUint32(at, true); at += 4;
  need(headerLen); const headers = decoder.decode(data.subarray(at, at + headerLen)); at += headerLen;
  need(4); const bodyLen = view.getUint32(at, true); at += 4;
  need(bodyLen); const body = data.slice(at, at + bodyLen); at += bodyLen;
  if (at !== data.length) throw new Error('Trailing response bytes');
  return { id, status, headers, body };
}

export function parseHeaderLines(lines) {
  const headers = {};
  for (const rawLine of String(lines ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!name) continue;
    const key = name.toLowerCase();
    headers[key] = headers[key] ? `${headers[key]}, ${value}` : value;
  }
  return headers;
}

function formatHeaderLines(headers) {
  const out = [];
  headers.forEach((value, name) => out.push(`${name}: ${value}\r\n`));
  return out.join('');
}

function resolveUrl(url, baseUrl) {
  if (!baseUrl) return url;
  try {
    return new URL(url, baseUrl).toString();
  } catch {
    return url;
  }
}

async function performFetch(request, options) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available');
  }
  const init = {
    ...(options.init ?? {}),
    method: request.method,
    headers: { ...parseHeaderLines(request.headers), ...(options.headers ?? {}) },
  };
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body.length > 0) {
    init.body = request.body;
  }
  const url = resolveUrl(request.url, options.baseUrl);
  const response = await fetchImpl(url, init);
  const body = new Uint8Array(await response.arrayBuffer());
  return {
    id: request.id,
    status: response.status,
    headers: formatHeaderLines(response.headers),
    body,
  };
}

async function pumpOne(instance, handle, request, options) {
  let response;
  try {
    response = await performFetch(request, options);
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    response = {
      id: request.id,
      status: 0,
      headers: '',
      body: encoder.encode(message),
    };
  }
  const exports = instance.exports;
  const frame = encodeResponse(response);
  const ptr = Number(exports.blood_alloc(frame.length, 16)) >>> 0;
  if (!ptr) throw new Error('blood_alloc failed for response');
  try {
    new Uint8Array(exports.memory.buffer, ptr, frame.length).set(frame);
    if (!exports.mary_fetch_complete(handle, ptr, frame.length)) {
      throw new Error('Wasm rejected response frame');
    }
  } finally {
    exports.blood_free(ptr, frame.length);
  }
  return response;
}

/**
 * Drains all queued requests from the Blood bridge, performs fetch for each, and delivers
 * the response frames back to Wasm.
 *
 * Required Wasm exports: memory, blood_alloc, blood_free, mary_fetch_write_next,
 * mary_fetch_complete. Returns the number of completed requests.
 */
export async function pumpFetchBridge(instance, handle, options = {}) {
  const exports = instance.exports;
  const h = typeof handle === 'bigint' ? handle : BigInt(handle);
  let completed = 0;
  while (true) {
    const need = Number(exports.mary_fetch_write_next(h, 0, 0));
    if (!need) break;
    const ptr = Number(exports.blood_alloc(need, 16)) >>> 0;
    if (!ptr) throw new Error('blood_alloc failed for request');
    let request;
    try {
      const wrote = Number(exports.mary_fetch_write_next(h, ptr, need));
      if (wrote !== need) {
        throw new Error(`Bridge buffer mismatch: needed ${need}, wrote ${wrote}`);
      }
      const frame = new Uint8Array(exports.memory.buffer, ptr, need).slice();
      request = decodeRequest(frame);
    } finally {
      exports.blood_free(ptr, need);
    }
    await pumpOne(instance, h, request, options);
    completed++;
  }
  if (completed > 0 && typeof options.onComplete === 'function') {
    options.onComplete(completed);
  }
  return completed;
}
