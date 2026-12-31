# syntax=docker/dockerfile:1

# Build stage: Blood toolchain, Clang/lld (including wasm-ld), native server, and Wasm UI.
FROM ubuntu:24.04 AS build
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl clang lld git \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://blood-lang.org/install.sh | sh
ENV PATH="/root/.blood/bin:${PATH}"
WORKDIR /src
COPY . .
# Keep lock, UI build, and server build in one layer: Blood's workspace cache
# creates and revisits files under ~/.cache/blood, and overlayfs can return EXDEV
# when a later layer renames/reuses directories from an earlier layer.
RUN blood pkg lock \
    && (cd examples/notes && ./build.sh) \
    && blood build blood_server.main -o /out/blood-server

# Runtime stage: tiny distroless image; only the binary, UI assets, and CA roots.
FROM gcr.io/distroless/cc-debian12:nonroot
WORKDIR /app
COPY --from=build /out/blood-server /app/blood-server
COPY --from=build /src/examples/notes/blood-ui/dist /app/ui
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
ENV BLOOD_UI_DIR=/app/ui
EXPOSE 8080 8443
ENTRYPOINT ["/app/blood-server"]
