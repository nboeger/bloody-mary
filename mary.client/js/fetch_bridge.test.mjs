import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeRequest,
  decodeResponse,
  encodeRequest,
  encodeResponse,
  pumpFetchBridge,
} from './fetch_bridge.js';

const hex = bytes => Buffer.from(bytes).toString('hex');

test('request wire format matches the documented fixture', () => {
  const frame = encodeRequest({ id: 1n, method: 'GET', url: '/x', headers: '', body: new Uint8Array(0) });
  assert.equal(
    hex(frame),
    '3159524d01000000000000000100020000002f780000000000000000',
  );
  const decoded = decodeRequest(frame);
  assert.equal(decoded.id, 1n);
  assert.equal(decoded.method, 'GET');
  assert.equal(decoded.url, '/x');
  assert.equal(decoded.headers, '');
  assert.equal(decoded.body.length, 0);
});

test('request round-trips UTF-8 headers and binary body', () => {
  const body = new Uint8Array([0, 1, 2, 255]);
  const frame = encodeRequest({
    id: 42n,
    method: 'POST',
    url: '/api/notes?q=café',
    headers: 'Content-Type: application/json\r\nX-Test: ✓\r\n',
    body,
  });
  const decoded = decodeRequest(frame);
  assert.equal(decoded.id, 42n);
  assert.equal(decoded.method, 'POST');
  assert.equal(decoded.url, '/api/notes?q=café');
  assert.equal(decoded.headers, 'Content-Type: application/json\r\nX-Test: ✓\r\n');
  assert.deepEqual(Array.from(decoded.body), [0, 1, 2, 255]);
});

test('response round-trips status, headers, and binary body', () => {
  const frame = encodeResponse({
    id: 7n,
    status: 201,
    headers: 'Content-Type: application/json\r\nLocation: /api/notes/7\r\n',
    body: new Uint8Array([123, 125]),
  });
  const decoded = decodeResponse(frame);
  assert.equal(decoded.id, 7n);
  assert.equal(decoded.status, 201);
  assert.equal(decoded.headers, 'Content-Type: application/json\r\nLocation: /api/notes/7\r\n');
  assert.deepEqual(Array.from(decoded.body), [123, 125]);
});

test('codec rejects bad magic, truncation, and trailing bytes', () => {
  const frame = encodeResponse({ id: 1n, status: 200, headers: '', body: new Uint8Array(0) });
  const badMagic = frame.slice();
  badMagic[0] ^= 1;
  assert.throws(() => decodeResponse(badMagic), /Invalid response magic/);
  assert.throws(() => decodeResponse(frame.subarray(0, frame.length - 1)), /Truncated|Trailing/);
  const trailing = new Uint8Array(frame.length + 1);
  trailing.set(frame);
  assert.throws(() => decodeResponse(trailing), /Trailing response bytes/);
});

test('pumpFetchBridge performs fetch and delivers response frames to Wasm', async () => {
  const request = encodeRequest({
    id: 9n,
    method: 'POST',
    url: '/api/notes',
    headers: 'Content-Type: application/json\r\n',
    body: new TextEncoder().encode('{"title":"milk"}'),
  });

  let sent = true;
  const completed = [];
  const memory = new WebAssembly.Memory({ initial: 2 });
  let nextPtr = 1024;
  const exports = {
    memory,
    blood_alloc(len) {
      const ptr = nextPtr;
      nextPtr += (len + 15) & ~15;
      return ptr;
    },
    blood_free() {},
    mary_fetch_write_next(handle, ptr, len) {
      assert.equal(handle, 9n);
      if (!sent) return 0n;
      if (len === 0) return BigInt(request.length);
      if (len < request.length) throw new Error('buffer too small');
      new Uint8Array(memory.buffer, ptr, request.length).set(request);
      sent = false;
      return BigInt(request.length);
    },
    mary_fetch_complete(handle, ptr, len) {
      assert.equal(handle, 9n);
      completed.push(decodeResponse(new Uint8Array(memory.buffer, ptr, len).slice()));
      return true;
    },
  };

  let fetchCall;
  const count = await pumpFetchBridge({ exports }, 9n, {
    baseUrl: 'http://local.test',
    fetchImpl: async (url, init) => {
      fetchCall = { url, init };
      return new Response('{"id":9}', {
        status: 201,
        headers: { 'content-type': 'application/json', location: '/api/notes/9' },
      });
    },
  });

  assert.equal(count, 1);
  assert.equal(fetchCall.url, 'http://local.test/api/notes');
  assert.equal(fetchCall.init.method, 'POST');
  assert.equal(fetchCall.init.headers['content-type'], 'application/json');
  assert.deepEqual(Array.from(fetchCall.init.body), Array.from(new TextEncoder().encode('{"title":"milk"}')));
  assert.equal(completed.length, 1);
  assert.equal(completed[0].id, 9n);
  assert.equal(completed[0].status, 201);
  assert.match(completed[0].headers, /location: \/api\/notes\/9/i);
  assert.equal(new TextDecoder().decode(completed[0].body), '{"id":9}');
});

test('pumpFetchBridge maps fetch failures to status zero frames', async () => {
  const request = encodeRequest({ id: 3n, method: 'GET', url: '/api/fail', headers: '', body: new Uint8Array(0) });
  let sent = true;
  const completed = [];
  const memory = new WebAssembly.Memory({ initial: 2 });
  const exports = {
    memory,
    blood_alloc() { return 1024; },
    blood_free() {},
    mary_fetch_write_next(handle, ptr, len) {
      if (!sent) return 0n;
      if (len === 0) return BigInt(request.length);
      new Uint8Array(memory.buffer, ptr, request.length).set(request);
      sent = false;
      return BigInt(request.length);
    },
    mary_fetch_complete(handle, ptr, len) {
      completed.push(decodeResponse(new Uint8Array(memory.buffer, ptr, len).slice()));
      return true;
    },
  };
  await pumpFetchBridge({ exports }, 3n, {
    fetchImpl: async () => { throw new Error('offline'); },
  });
  assert.equal(completed.length, 1);
  assert.equal(completed[0].status, 0);
  assert.equal(new TextDecoder().decode(completed[0].body), 'offline');
});
