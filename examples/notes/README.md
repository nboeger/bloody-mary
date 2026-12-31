# Notes starter (Blood server + Blood Wasm UI)

Three-package Blood workspace showing the full stack:

```text
shared/        pure Blood DTOs compiled into both native server and Wasm UI
blood-server/  native Blood HTTP server (Mary + http.Api) serving /api and UI assets
blood-ui/      Blood UI compiled to wasm32-unknown-unknown, using mary.client fetch bridge
```

From this directory:

```sh
blood pkg lock
blood check
blood test
blood lint
```

Run the server (after staging the UI bundle):

```sh
wasm-ld is required for the Wasm build; install LLVM/lld if needed.
./build.sh
blood run blood_server.main
# open http://127.0.0.1:8080/
```

Environment:

- `BLOOD_UI_DIR` — UI asset directory (default `blood-ui/dist`)
- `BLOOD_TLS_CERT`, `BLOOD_TLS_KEY` — when both are set, serve HTTPS only on `8443`
  (TLS 1.3, `tls.awslc`); otherwise plain HTTP on `8080`
- `BLOOD_TLS_NAMES` — comma-separated DNS names covered by the certificate (default `localhost`)

HTTPS example (real certificate files; local testing can use a self-signed leaf):

```sh
BLOOD_TLS_CERT=/certs/fullchain.pem \
BLOOD_TLS_KEY=/certs/privkey.pem \
BLOOD_TLS_NAMES=example.com,www.example.com \
./blood-server
```

The example uses the audited AWS-LC backend via `tls.awslc` with `allow_ffi: true`
(static archive downloaded/linked at build time).

The server exposes:

- `GET /api/notes`
- `GET /api/notes/{id}`
- `POST /api/notes` (JSON body `{"title": "..."}`)
- `GET /openapi.json` is not enabled in this starter; add a derived operation calling
  `mary.openapi_response(Notes.Http.contract())`
- Catch-all UI assets under `/` with SPA fallback to `index.html`

## Docker

Build from the repository root (the Docker build context needs the `mary` packages too):

```sh
docker build -f examples/notes/Dockerfile -t mary-notes .
docker run --rm -p 8080:8080 -p 8443:8443 -v "$PWD/certs:/certs:ro" \
  -e BLOOD_TLS_CERT=/certs/fullchain.pem \
  -e BLOOD_TLS_KEY=/certs/privkey.pem \
  -e BLOOD_TLS_NAMES=example.com,www.example.com \
  mary-notes
```

The runtime image is distroless (`cc-debian12:nonroot`): one native binary, the UI bundle,
and CA roots (about 11.5 MB). It runs as non-root, so ports `8080`/`8443` are mapped to host
`80`/`443` when needed. When bind-mounting certificates, make them readable by the container's
non-root user (for example `chmod 644`) or mount them as properly owned Docker secrets.) No Hugo or separate static-site tool is involved: `build.sh` compiles `blood-ui` to
Wasm and the server serves it directly with `mary.web.serve_bundle`.

The browser app is plain Blood Wasm + a tiny HTML/JS host. `mary.client` owns the
wire protocol and queue; `blood-ui/web/host.js` drives `pumpFetchBridge` and renders the
HTML fragment returned by Blood. This keeps the starter dependency-free; swap the render
layer for `pkg/ui` + `pkg/ui/web` when you need the full GPU UI toolkit while keeping the
same `mary.client.Bridge` network layer.
