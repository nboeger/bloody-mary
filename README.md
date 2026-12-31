# Mary

A Blood-native web stack: an AI-friendly server framework, a browser/Wasm fetch bridge,
and a runnable three-package starter.

**Live site:** <https://bloody-mary.boeger-it.com/>

```text
mary/            server framework: @derive(http.Api) + reusable http.App middleware layers
mary.client/     pure browser/Wasm HTTP bridge: queue, wire format, JS fetch host
examples/notes/  starter app: shared/ + blood-server/ + blood-ui/
skills/          agent skills (see skills/mary/SKILL.md)
```

## Quick start for AI agents

Paste this prompt into a coding agent:

```text
Set up Blood from https://github.com/anomalyco/blood, then read llms.txt and
skills/mary/SKILL.md from https://github.com/nboeger/bloody-mary. Use the Mary
framework to build a Blood native server with a Blood WebAssembly UI, tests,
and a Docker deployment when asked.
```

For a comprehensive machine-readable guide, see [`llms.txt`](llms.txt) (also mirrored as
[`LLM.txt`](LLM.txt)). The reusable agent skill is in
[`skills/mary/SKILL.md`](skills/mary/SKILL.md).

## Quick verification

```sh
blood check
blood test
blood lint
node --test mary.client/js/fetch_bridge.test.mjs
```

## What is in the box

- **`mary`** (`mary/README.md`)
  - Schema-first routes via `@derive(http.Api)` (typed client, reverse URLs, OpenAPI)
  - Middleware layers: `RequestId`, `SecurityHeaders`, `Cors`, `ProblemErrors` (RFC 9457)
  - Responses: `html`, `redirect`, `created`; graceful HTTP and HTTPS (`serve_graceful`,
    `serve_tls_graceful`, `tls_server`) startup; static files
  - UI bundle serving: `mary.web.serve_bundle` (SPA fallback, `.wasm` MIME, cache headers)
- **`mary.client`** (`mary.client/README.md`)
  - Pure Blood `Request`/`Response`/`Bridge` queue and little-endian wire codec
  - `js/fetch_bridge.js`: zero-dependency browser host that pumps `fetch`
  - Works with any Blood Wasm UI; tested in Blood and Node
- **`examples/notes`** (`examples/notes/README.md`)
  - `shared/` DTOs compiled into both native server and Wasm UI
  - `blood-server/` native Blood server serving `/api/*` and the UI bundle, with optional
    HTTPS via `BLOOD_TLS_CERT`/`BLOOD_TLS_KEY` (`tls.awslc`) and plain HTTP fallback
  - `blood-ui/` Blood compiled to `wasm32-unknown-unknown` with a tiny HTML/JS host
  - `Dockerfile`: multi-stage build to a small distroless runtime image

## Blood server + Blood Wasm UI

A web application workspace has:

```text
my-app/
├── shared/          # @derive(std.Json) DTOs used by server and browser
├── blood-server/    # native Blood: mary + pkg/http, /api + UI assets
└── blood-ui/        # Blood -> wasm32; uses mary.client and a browser host
```

The server serves the UI shell and `ui.wasm`. The Wasm module stays import-free: JS drives
`mary_fetch_write_next` / `mary_fetch_complete` exports through `mary.client`'s wire format
and performs `fetch`. `examples/notes` uses a minimal DOM renderer so it has no dependencies
beyond Blood; for the GPU UI toolkit, replace the render layer with `pkg/ui` + `pkg/ui/web`
while keeping the same `mary.client.Bridge` network layer.

Building the Wasm module needs `wasm-ld` (LLVM/lld) and:

```sh
blood build blood_ui --emit cdylib --target wasm32-unknown-unknown -o blood-ui/dist/ui.wasm
```

See `examples/notes/build.sh` and `examples/notes/README.md`.

## Docs and agent guidance

- `mary/README.md` — server framework guide and API
- `mary.client/README.md` — bridge wire format and Wasm ABI
- `examples/notes/README.md` — starter app and build/run flow
- `AGENTS.md` — repo rules for coding agents
- `skills/mary/SKILL.md` — reusable agent skill

## License

MIT — see [`LICENSE`](LICENSE).
