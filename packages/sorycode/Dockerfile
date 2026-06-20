FROM alpine AS base

# Disable the runtime transpiler cache by default inside Docker containers.
# On ephemeral containers, the cache is not useful
ARG BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
ENV BUN_RUNTIME_TRANSPILER_CACHE_PATH=${BUN_RUNTIME_TRANSPILER_CACHE_PATH}
RUN apk add libgcc libstdc++ ripgrep

FROM base AS build-amd64
COPY dist/sorycode-linux-x64-baseline-musl/bin/sorycode /usr/local/bin/sorycode

FROM base AS build-arm64
COPY dist/sorycode-linux-arm64-musl/bin/sorycode /usr/local/bin/sorycode

ARG TARGETARCH
FROM build-${TARGETARCH}
RUN sorycode --version
ENTRYPOINT ["sorycode"]
