---
name: mary
description: Build or modify Blood web services and Blood-Wasm browser UIs with the Mary stack (schema-first http.Api routes, App middleware layers, RFC 9457 errors, loopback tests, static/UI bundle serving, mary.client fetch bridge, OpenAPI). Use when a task touches Mary, `mary.*`, `mary.client.*`, `@derive(http.Api)`, `http.App`, or a Blood web/Wasm app.
---

# Mary (Blood web framework)

Mary is a small opinionated layer over Blood's `http` package. Keep it schema-first and
Blood-idiomatic; do not copy Gin's mutable context or global engine. The comprehensive
repository guide is `llms.txt` / `LLM.txt` at the repo root; read it for full API, wire ABI,
Docker, HTTPS, and virtual-host details.

## Shape of a service

```blood
@derive(std.Json, Eq, Show)
struct Todo { id: u64, title: str }

@derive(std.Json)
struct NewTodo { title: str }

@derive(Copy, Eq, Show)
enum TodoErr { Missing, BadTitle }

impl http.Status for TodoErr {
    fn status(e: Self) -> u16 {
        match e { .Missing => 404u16, .BadTitle => 422u16 }
    }
}

@derive(http.Api)
service Todos {
    @http.get(path: "/todos/{id}")
    fn get(id: u64) -> Todo fails { TodoErr }

    @http.post(path: "/todos", status: 201)
    @http.body(draft)
    fn add(draft: NewTodo) -> Todo fails { TodoErr }
}

layer Todos.Live: Todos {
    fn get(id: u64) -> Todo fails { TodoErr } {
        if id == 0u64 { fail TodoErr.Missing }
        Todo { id, title: "item-${id}" }
    }
    fn add(draft: NewTodo) -> Todo fails { TodoErr } {
        if draft.title.len() == 0u64 { fail TodoErr.BadTitle }
        Todo { id: 1u64, title: draft.title.clone() }
    }
}
```

Rules:
- Routes live on the `service` with `@http.get/post/put/patch/delete/head/options/query/...`
  (`path:`, `status:`, `public:`, `description:`, `max_body:`, `body_plan:`, `encoding:`).
- Bind inputs with `@http.body(p)`, `@http.form(p)`, `@http.query_params(k: "q", ...)`,
  `@http.query_struct(s)`, `@http.last_wins(k)`, `@http.headers(h: "X-H")`,
  `@http.cookies(c)`, `@http.raw_body(raw)`, `@http.request(req)`.
- Groups: use `@http.Api(prefix: "/api")` and `@http.mount(path: "/v1/...")`.
- A layer states `needs` once on its header; operation methods do not repeat `needs`.
- Typed client: `Todos.Http.Client { base: "http://local" }`.
- OpenAPI: `mary.openapi_response(Todos.Http.contract())`.

## Middleware stack

```blood
provide {
    Todos.Live,
    Todos.Http.App,
    mary.RequestId,
    mary.SecurityHeaders,
    mary.Cors(cors),
    mary.ProblemErrors(http.ProblemPolicy.production()),
} {
    mary.serve_graceful(8080)?
}
```

- Use `mary.RequestId` instead of ad-hoc request ID code.
- Use `mary.SecurityHeaders` for default nosniff/DENY/no-referrer headers.
- Use `mary.Cors(http.CorsConfig { ... })`; it answers preflight even with no OPTIONS route.
- Use `mary.ProblemErrors(...)` so plain-text 4xx/5xx become RFC 9457
  `application/problem+json`; keep `.production()` defaults unless a dev environment needs detail.
- Custom middleware is `layer Wrap: http.App needs { http.App }`, forwarding `routes` and
  wrapping `handle`.
- `public: true` is OpenAPI metadata only; enforce auth in handlers/layers with typed errors.

## Helpers

- Responses: `http.Response.json/text/bytes/empty/no_content`, `http.With<T>`,
  `mary.html(status, body)`, `mary.redirect(status, location)`,
  `mary.created(location, value)`.
- Static files: `mary.static_file(root, req, options)` (wraps `http.serve_file`).
- Wasm UI bundle: `mary.web.serve_bundle(root, req, options)` from a
  `@http.get(path: "/*path", public: true)` catch-all operation; handles SPA fallback,
  `application/wasm`, and cache headers.
- Browser fetch bridge (`mary.client`, pure `caps: []`): `Bridge` queue + wire codec + JS host
  `mary.client/js/fetch_bridge.js`. Wasm exports `mary_fetch_write_next` and
  `mary_fetch_complete`; fetch failures arrive as `status == 0`. `pkg/http` clients are
  socket-based and do not run in browser Wasm.
- Server: `mary.serve_graceful(port, options)` (signals + drain; `http.Host` bundle includes
  `Net`/`Poll`/`Clock`/`Signals`).
- HTTPS: `mary.tls_server(cert_path, key_path, names, alpn)` + `mary.serve_tls_graceful(port,
  move server, options)` with `provide { tls.awslc.Sys, tls.awslc.Live }` (production; needs
  `allow_ffi: true`). `tls.Unaudited` is tests/experiments only. No built-in ACME; mount certs
  or use an external ACME proxy. HTTP/1.1 over TLS 1.3 in this helper; multi-cert SNI/vhosts use
  `tls.ServerConfig`/`http.HostRouter` (custom) or reverse-proxy upstreams via `http.Outcome.Pipe`.
- Tests: `provide { ..., http.Call.Loopback }` with typed client, or
  `http.call_req(http.TestReq...)`; use `provide { std.sys.MemFs() }` for files.

## Workspace shape

A full-stack app workspace has `shared/` (pure `@derive(std.Json)` DTOs), `blood-server/`
(native Blood with `mary` + `http`), and `blood-ui/` (Blood -> `wasm32-unknown-unknown` with
`mary.client`). See `examples/notes/` and `mary.client/README.md` for the ABI. Building the UI
needs `wasm-ld`.

## Pitfalls

- Runtime traps are **not** catchable by middleware and kill the process. Use recoverable
  `?`/`.get()`/`checked_add`/explicit validation.
- `match` enum payload copies; `.clone()` strings before storing/moving them.
- Confirmed facts only: `blood map --sig 'mary.*'` and `blood map --sig 'http.*'` are the source
  of truth. Run `blood check`, `blood test`, `blood lint` after changes.
