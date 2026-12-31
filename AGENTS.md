# Mary workspace agent guide

This repo is a Blood workspace with two framework packages and one runnable starter:

- `mary/` — server framework on `pkg/http` (`@derive(http.Api)` + `http.App` middleware layers,
  RFC 9457 errors, static/UI bundle serving, graceful server startup)
- `mary.client/` — pure Blood browser/Wasm HTTP bridge, wire codec, and zero-dependency JS host
- `examples/notes/` — three-package starter: `shared/`, `blood-server/`, `blood-ui/`,
  plus `Dockerfile` (distroless runtime) and optional HTTPS via `tls.awslc`
- `skills/mary/SKILL.md` — reusable agent skill

Read `llms.txt` (or `LLM.txt`), the relevant README, and `skills/mary/SKILL.md` before changing or using the framework. `llms.txt` and `LLM.txt` must stay in sync.

## Ground rules

- **Use the schema-first shape.** Define routes as a `service` with `@derive(http.Api)`, DTOs
  with `@derive(std.Json)`, and typed errors with `impl http.Status`. Never hand-roll route
  strings or parse request JSON manually when an operation attribute does it.
- **Discover before writing.** Run `blood map --sig 'mary.*'`, `blood map --sig 'http.*'`,
  `blood map --sig 'mary.client.*'`, and `blood show --docs <symbol>` before adding helpers.
  Use `blood pkg search <kw>` before writing reusable non-framework helpers.
- **Extend with layers, not globals.** Wrap `http.App` with
  `layer Name(...): http.App needs { http.App }` to forward `routes` and wrap `handle`.
  Keep state in layer fields or a service.
- **No bare failures.** Every `fails` error used by a route needs an `impl http.Status`
  (or explicit `http.Answered` / `http.Response`) so HTTP mapping is explicit.
- **Browser/Wasm stays pure.** `mary.client` has `caps: []` and must not depend on `http`,
  sockets, or native services. The browser host uses `fetch`; server uses `pkg/http`.
- **Blood syntax rules:** no `let mut` (locals are mutable by default), no trailing semicolons,
  params borrow unless `mut`/`move`, `.len()` not `.len`, `f()?` for failing calls, no `as`.

## Layout rules inside packages

- Server helpers: `mary/lib.blood`, `middleware.blood`, `response.blood`, `server.blood`
  (including `tls_server` and `serve_tls_graceful`), `web.blood` (namespace `mary.web`).
- Browser bridge: `mary.client/fetch.blood`, `wire.blood`, `js/fetch_bridge.js`.
- Example app: `shared/` holds only pure DTOs; `blood-server/` depends on `mary`, `http`,
  `shared`; `blood-ui/` depends on `mary.client`, `shared`, and exports the Wasm ABI wrappers
  (`mary_fetch_write_next`, `mary_fetch_complete`, `ui_*`).
- A server catch-all UI operation must remain `@http.get(path: "/*path", public: true)` and call
  `mary.web.serve_bundle`; API routes take precedence via router static > wildcard ordering.

## Verification

Run after every edit:

```sh
blood check
blood test
blood lint
node --test mary.client/js/fetch_bridge.test.mjs
```

`blood check` covers all workspace members, including the example app. Tests must use loopback
(`http.Call.Loopback`) or in-memory requests (`http.call_req(http.TestReq...)`), never real
sockets or wall-clock sleeps. Building the example Wasm module needs `wasm-ld`.

## Changes

- New middleware layer: implement `routes` plus `handle`, preserve existing response headers,
  add a test in `mary/middleware_tests.blood`, and document the layer in `mary/README.md`.
- New server/web helper: add a test in the matching `*_tests.blood` and document it.
- Never weaken `ProblemErrors` redaction defaults, `static_file` path safety,
  `mary.web.serve_bundle` traversal/dotfile defaults, or TLS backend choices: real deployments
  use `tls.awslc`; `tls.Unaudited` is tests/experiments only.
- Docker/HTTPS changes: keep the runtime image minimal and non-root; bind `8080`/`8443` and
  document port mapping/`BLOOD_TLS_*` env vars in `examples/notes/README.md`.
