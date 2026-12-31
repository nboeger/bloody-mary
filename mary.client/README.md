# mary.client

Pure Blood (`caps: []`) browser-side HTTP bridge for Blood compiled to WebAssembly.
No sockets and no native dependencies. `js/fetch_bridge.js` is a zero-dependency host shim.

## Blood API

```blood
let bridge: mary.client.Bridge = mary.client.Bridge.new()
let id: u64 = bridge.send(.Get, "/api/notes")
// Later, on an update tick:
match bridge.take_response_for(id) {
    .Some(res) => {
        assert res.status == 200u16
        let body: str = res.body_text()
        let _ = body
    },
    .None => {},
}
```

- `Method`: `Get`, `Post`, `Put`, `Patch`, `Delete`, `Head`
- `Request { method, url, headers, body }`; `headers` is CRLF-separated lines
- `Response { status, headers, body }`; `status == 0` means transport error
- `Bridge.new()`, `send`, `write_next`, `complete`, `take_response`,
  `take_response_for`, `outgoing_count`, `incoming_count`
- `wire.encode_request`, `decode_request`, `encode_response`, `decode_response`
- `encode_request` / `encode_response` return the required byte length; encoding into a
  too-small buffer does not write and leaves the queue untouched in `Bridge.write_next`.

## Wire format (little endian)

Request:
`magic:u32 (0x4D525931)`, `id:u64`, `method:u16`, `url_len:u32`, `url`,
`headers_len:u32`, `headers`, `body_len:u32`, `body`.

Response:
`magic:u32 (0x4D525932)`, `id:u64`, `status:u16`, `headers_len:u32`, `headers`,
`body_len:u32`, `body`.

Method tags: GET=1, POST=2, PUT=3, PATCH=4, DELETE=5, HEAD=6.

## Wasm ABI

The app package exports two functions (see `examples/notes/blood-ui/app.blood`):

```blood
@export("mary_fetch_write_next")
pub fn fetch_write_next(handle: u64, mut out: [u8]) -> u64
// returns 0 when queue empty; otherwise required byte length (and writes when it fits)

@export("mary_fetch_complete")
pub fn fetch_complete(handle: u64, bytes: [u8]) -> bool
// decodes one response frame and queues it; false on malformed frame
```

The module also needs the runtime's `memory`, `blood_alloc`, and `blood_free` exports.
The app typically stores `mary.client.Bridge` inside its `std.hot` boxed state and implements
the two exports with `try_box_take` + `defer box_put`.

## JavaScript host

```js
import { pumpFetchBridge } from './fetch_bridge.js';

const { instance } = await WebAssembly.instantiate(bytes, {});
const handle = instance.exports.ui_open();
await pumpFetchBridge(instance, handle, {
  baseUrl: location.origin,      // optional
  fetchImpl: globalThis.fetch,   // optional override for tests
  headers: { 'X-Extra': '1' },   // optional extra headers
  init: {},                      // optional extra fetch RequestInit fields
});
```

`pumpFetchBridge` drains every queued request, calls `fetch`, encodes each response, and
posts it back to Wasm. `options.onComplete(completedCount)` fires after one pump if any
responses were delivered. Fetch failures are delivered as `status: 0` with the error text
in the body. Same-origin browser apps need no CORS; separate origins should enable
`mary.Cors` on the server.

## Tests

```sh
blood test
node --test mary.client/js/fetch_bridge.test.mjs
```

`fetch_tests.blood` and `fetch_bridge.test.mjs` both assert the same fixed request-frame
fixture so the two codecs stay byte-compatible.
