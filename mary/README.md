# Mary

Mary is an opinionated, AI-friendly web framework for Blood. It is built on Blood's
first-party [`http`](https://github.com/anomalyco/blood/tree/dev/pkg/http) package and keeps
Blood's core strengths: static types, explicit effects, explicit failures, compile-time code
generation, no reflection, and deterministic tests.

Mary is **not** a Go/Gin port. Gin is used only as a checklist of web-framework components
(router, groups, middleware, context/binding, rendering, errors, static files, testing,
OpenAPI). The surface area below is deliberately small and typed.

## Why it is AI-friendly

1. **One source of truth.** A `service` with `@derive(http.Api)`, its DTO structs, and its typed
   error enum define the routes, request binding, response encoding, status mapping, typed
   client, reverse URL builder, and OpenAPI contract. There is no hidden global router.
2. **Compile-time checked contracts.** The layer implementing the service must match every
   operation signature. Missing parameters, wrong types, or an unhandled error fail to compile.
3. **Explicit middleware layers.** Middleware is a `layer ...: http.App needs { http.App }`
   composed in the `provide` stack, not ambient mutable state.
4. **Structured failures.** Errors are values in `fails { ... }` and map to HTTP through
   `impl http.Status`; `mary.ProblemErrors` turns them into RFC 9457
   `application/problem+json`.
5. **Deterministic tests.** `http.Call.Loopback`, `http.call_req(TestReq, ...)`, and `provide`
   replace storage, clocks, and filesystem (`std.sys.MemFs`) without opening sockets.
6. **Discoverable API.** Small surface, consistent names, and full docs in signatures:
   `blood map --sig 'mary.*'`, `blood show --docs mary.serve_graceful`.

## Quick start

Add Mary itself as a dependency (a workspace `.Path` member or a `.Git` dependency), and add the `http` dependency and grants printed by `blood pkg add http`:

```blood
Package {
    name: "app"
    deps: [
        Dep { name: "mary", source: .Path { path: "../mary" } } // or .Git { url: "...", tag: "..." }
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["http", "tls"], source: .Blood, caps: [.Fs] }
        Grant { via: ["http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

Add Mary as your framework package (path or Git dependency depending on how you consume it),
then define the API:

```blood
namespace app

@derive(std.Json, Eq, Show)
struct Todo { id: u64, title: str }

@derive(std.Json)
struct NewTodo { title: str }

@derive(Copy, Eq, Show)
enum TodoErr { Missing, BadTitle }

impl http.Status for TodoErr {
    fn status(e: Self) -> u16 {
        match e {
            .Missing => 404u16,
            .BadTitle => 422u16,
        }
    }
}

@derive(http.Api)
service Todos {
    @http.get(path: "/todos/{id}")
    fn get(id: u64) -> Todo fails { TodoErr }

    @http.post(path: "/todos", status: 201)
    @http.body(draft)
    fn add(draft: NewTodo) -> Todo fails { TodoErr }

    @http.get(path: "/openapi.json", public: true)
    fn openapi() -> http.Response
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

    fn openapi() -> http.Response {
        mary.openapi_response(Todos.Http.contract())
    }
}

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    let cors: http.CorsConfig = http.CorsConfig {
        allow_origins: ["*"],
        allow_headers: "Content-Type, X-Request-Id",
    }
    provide {
        std.sys.Host,
        Todos.Live,
        Todos.Http.App,
        mary.RequestId,
        mary.SecurityHeaders,
        mary.Cors(cors),
        mary.ProblemErrors(http.ProblemPolicy.production()),
    } {
        mary.serve_graceful(8080)?
    }
}

test "todos over loopback" {
    provide {
        Todos.Live,
        Todos.Http.App,
        mary.ProblemErrors(http.ProblemPolicy.production()),
        http.Call.Loopback,
    } {
        let api: Todos.Http.Client = Todos.Http.Client { base: "http://local" }
        assert api.get(1)?.title == "item-1"
        let made: Todo = api.add(NewTodo { title: "milk" })?
        assert made.title == "milk"
    }
}
```

## Component map (Gin as checklist)

| Need | Mary / Blood answer |
|---|---|
| Route definitions | `@derive(http.Api)` on a `service`; one operation per route with `@http.get/post/put/patch/delete/head/options/query/connect/trace` |
| Route groups / prefixes | `@http.Api(prefix: "/api")` on the service, `@http.mount(path: "/v1/...")` for mounted sub-APIs (with path params) |
| Path params | Function parameter with the same name as `{id}` in the path; typed as `u64`, `bool`, `str`, or a fieldless enum |
| Query params | `@http.query_params(q: "q", tags: "tag")`, `@http.query_struct(page)`, `@http.last_wins(q)` |
| Headers / cookies | `@http.headers(tenant: "X-Tenant")`, `@http.cookies(sid: "sid")` |
| Request body | `@http.body(dto)` (JSON, 422 on decode error), `@http.form(dto)` (urlencoded), `@http.raw_body(bytes)` |
| Raw request access | `@http.request(req)` with `http.Request` or `http.RequestHead` |
| Middleware | `mary.RequestId`, `mary.SecurityHeaders`, `mary.Cors(config)`, `mary.ProblemErrors(policy)`; custom `layer Wrap: http.App needs { http.App }` |
| Context / binding | Typed operation parameters (compile-time binding); `http.Request` for raw access |
| Validation | Blood types + explicit checks; fail a typed error whose `impl http.Status` returns 400/409/422/etc. |
| Responses | `http.Response.json/text/bytes/empty/no_content`, `http.With<T>`, `mary.html`, `mary.redirect`, `mary.created` |
| JSON | `@derive(std.Json)`; response bodies and request DTOs share the same codec |
| Error responses | `fails { MyErr }` + `impl http.Status`; `mary.ProblemErrors` emits RFC 9457 `application/problem+json` |
| Static files | `mary.static_file(root, req, options)` wrapping `http.serve_file` (traversal, dotfiles, ranges, ETags, conditionals) |
| Wasm UI bundle | `mary.web.serve_bundle(root, req, options)`; SPA fallback, `application/wasm`, cache headers |
| Testing | Typed client with `http.Call.Loopback`; `http.call_req(TestReq...)`; `provide { std.sys.MemFs }` / test services |
| OpenAPI | `mary.openapi_response(Service.Http.contract())` |
| Typed client | Generated `Service.Http.Client { base: "http://local" }`; reverse URLs via `Service.Http.Url` |
| Server lifecycle | `mary.serve_graceful(port, options)` with `SIGINT`/`SIGTERM` and `http.ServeOptions` drain/config |
| Database / SQL | Blood packages `sql`, `sql.sqlite`, `sql.pg`, `bsqlite`, `pg`; put handles in layer fields/services |
| Auth | Enforce in the handler or a wrapper layer; return a typed `fails` error mapped to 401/403. `@http.get(public: true)` is contract/OpenAPI metadata only. |

## Exported API

```blood
// lib.blood
pub const mary.VERSION: str
pub fn mary.openapi_response(contract: http.ApiContract) -> http.Response

// middleware.blood (http.App wrapper layers)
pub layer mary.RequestId: http.App needs { http.App }
pub layer mary.SecurityHeaders: http.App needs { http.App }
pub layer mary.Cors(config: http.CorsConfig): http.App needs { http.App }
pub layer mary.ProblemErrors(policy: http.ProblemPolicy): http.App needs { http.App }

// response.blood
pub fn mary.html(status: u16, move body: str) -> http.Response
pub fn mary.redirect(status: u16, location: str) -> http.Response
pub fn mary.created<T: std.Json>(location: str, value: T) -> http.Response

// web.blood (namespace mary.web)
pub struct mary.web.WebOptions { ... }
pub fn mary.web.serve_bundle(
    root: str,
    req: http.Request,
    options: mary.web.WebOptions = mary.web.WebOptions {},
) -> http.Response needs { std.sys.Fs }

// server.blood
pub fn mary.tls_server(
    cert_path: str,
    key_path: str,
    names: [str],
    alpn: [str] = ["http/1.1"],
) -> tls.Server needs { std.sys.Fs, tls.Tls }
  fails { std.sys.IoError, tls.Error, tls.ServerConfigError }

pub fn mary.serve_tls_graceful(
    port: u16,
    move server: tls.Server,
    options: http.ServeOptions = http.ServeOptions {},
) needs {
    http.App, tls.Tls, std.sys.Net, std.sys.Poll, std.sys.Clock,
    std.sys.Random, std.sys.Signals,
} fails { std.sys.IoError, http.RouteConflict }

pub fn mary.serve_graceful(
    port: u16,
    options: http.ServeOptions = http.ServeOptions {},
) needs { http.App, std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Signals }
  fails { std.sys.IoError, http.RouteConflict }

pub fn mary.static_file(
    root: str,
    req: http.Request,
    options: http.FileOptions = http.FileOptions {},
) -> http.Response needs { std.sys.Fs }
```

## Middleware semantics

- **`RequestId`** adds `X-Request-Id`. Valid incoming IDs (1–64 visible ASCII bytes) are echoed;
  otherwise a per-layer `req-<n>` sequence value is generated.
- **`SecurityHeaders`** adds defaults only when absent: `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- **`Cors`** answers preflight `OPTIONS` with `204` even when no route is registered, and applies
  CORS headers to normal, `404`, `405`, and error responses according to `http.CorsConfig`.
- **`ProblemErrors`** rewrites plain-text `4xx`/`5xx` responses into `application/problem+json`,
  preserving headers, and leaves existing JSON / problem responses untouched. Use
  `http.ProblemPolicy.production()` (redact 5xx details) or `.development()` (include details).

Middleware order is resolved by `provide`; same-service wrappers compose left-to-right. All
wrappers are ordinary `http.App` layers and can be mixed with your own layers.

## Testing patterns

```blood
// Typed client through loopback (no sockets)
provide { Todos.Live, Todos.Http.App, http.Call.Loopback } {
    let api: Todos.Http.Client = Todos.Http.Client { base: "http://local" }
    assert api.get(1)?.title == "item-1"
}

// Raw request/response assertions
provide { Todos.Live, Todos.Http.App, mary.ProblemErrors(http.ProblemPolicy.production()) } {
    let res: http.TestRes = http.call_req(http.TestReq.get("/todos/0"))
    assert res.status == 404u16
    assert res.content_type() == .Some("application/problem+json")
}

// In-memory filesystem
provide { std.sys.MemFs(), Files.Live, Files.Http.App } {
    std.sys.Fs.make_dir_all("/www")?
    std.sys.write_text("/www/hello.txt", "hello")?
    let res: http.TestRes = http.call_req(http.TestReq.get("/hello.txt"))
    assert res.body_text()? == "hello"
}
```

## HTTPS

`mary.tls_server` loads a PEM certificate chain and unencrypted private key, and
`mary.serve_tls_graceful` serves the app over TLS 1.3 with graceful shutdown. Provide a TLS
backend explicitly:

```blood
provide { tls.awslc.Sys, tls.awslc.Live } {
    let server: tls.Server = mary.tls_server(
        "/certs/fullchain.pem",
        "/certs/privkey.pem",
        ["example.com", "www.example.com"],
        ["http/1.1"],
    )?
    provide { Notes.Live, Notes.Http.App, mary.ProblemErrors(http.ProblemPolicy.production()) } {
        mary.serve_tls_graceful(8443u16, move server, http.ServeOptions { addr: http.ANY_ADDR })?
    }
}
```

Use `tls.awslc` (audited AWS-LC; requires `Dep { name: "tls.awslc", allow_ffi: true, ... }`)
for real deployments; `tls.Unaudited` is for tests/experiments only. `mary` itself only depends
on the `tls` interfaces (`Dep { name: "tls", caps: [.Fs] }`), so you choose the backend.

Notes:
- TLS is HTTP/1.1 over TLS 1.3 in this helper; HTTP/2 needs `http.accept_tls` + `H2Socket`.
- Automatic Let's Encrypt/ACME is not built in. Mount certificates from certbot/acme.sh/Caddy,
  or terminate ACME at a tiny external proxy.
- Multi-domain certificates: `tls.ServerConfig.identities` accepts multiple `ServerIdentity`
  entries and selects them by SNI (exact or `*.` wildcard), with an optional fallback. Use
  `tls.Tls.open_server(tls.ServerConfig { identities: [...], alpn: ["http/1.1"] })` directly
  for multi-SNI; `mary.tls_server` currently loads one identity.
- Host/path routing and reverse proxying: `http.HostRouter`/`HostRouterBuilder` already provides
  exact/wildcard host matching, SNI agreement, and a default host; `http.Exchange` with
  `Outcome.Pipe` + `http.PipeLane.Live` provides upstream reverse proxying. Mary does not yet
  wrap these into a `mary.Proxy`/virtual-host layer; today you run one Mary app per domain
  behind an external proxy, or implement a small `http.Exchange` using those primitives.

## Serving a Blood Wasm UI

`mary.web.serve_bundle(root, req, options)` serves a prebuilt browser bundle from a
catch-all operation:

```blood
@http.get(path: "/*path", public: true)
@http.request(req)
fn ui(path: str, req: http.Request) -> http.Response

// layer:
fn ui(path: str, req: http.Request) -> http.Response {
    let _ = path
    mary.web.serve_bundle("blood-ui/dist", req, mary.web.WebOptions {})
}
```

The browser side uses the separate `mary.client` package (`mary.client.Bridge` + wire codec +
`js/fetch_bridge.js`) to call `/api/*` via `fetch`, because `pkg/http`'s client is socket-based
and does not run inside browser Wasm. API routes registered in the same service take precedence
over the `/*path` catch-all. See `../examples/notes/` for a complete `shared/` +
`blood-server/` + `blood-ui/` workspace and `../mary.client/README.md` for the bridge ABI.

## Boundaries and traps

- **Runtime traps are fatal.** A division by zero, out-of-bounds index, or violated refined type
  traps the process; it cannot be caught by middleware. Design handlers around recoverable
  `fails` errors (`?`, `.get()`, `checked_add`, explicit validation).
- **TLS/crypto are pre-alpha in Blood.** For real HTTPS, use `tls.awslc`/`crypto.awslc`
  (`allow_ffi: true`) per `pkg/http`; pure-Blood crypto/TLS is unaudited. Do not use unaudited
  crypto in production.
- **No hidden globals.** Put shared state in layer fields (`std.sync.Shared<std.sync.Mutex<T>>`)
  or a service so tests can replace it.
- **`public: true` is metadata.** Hiding/showing routes in OpenAPI is not authentication.
- **Templating:** `mary.html` serves trusted HTML strings; escape untrusted values before
  inserting them into HTML (see `pkg/html`).
- **Logging/tracing:** use `std.Log` and `http.RequestMeta`/`Exchange` hooks for production
  observability; keep request data out of logs where it may be secret.
