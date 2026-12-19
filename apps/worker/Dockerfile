# The hosted worker image, built from the repository root: `docker build -f apps/worker/Dockerfile .`.
# The worker runs a JavaScript bundle (`dist/main.mjs`) built here, so a cold start compiles no
# TypeScript. One-off jobs (migrations, checks) still run their TypeScript sources with tsx.
# Cloud project identifiers, credentials and bucket names come from the runtime, never from here.

# Model stage: the pinned default embedding model (about 350 MB), downloaded from only the manifest
# so a code change does not download it again. The install step below verifies every file.
FROM node:24.22.1-bookworm-slim AS embedding-model
WORKDIR /download
COPY packages/embeddings/src/model-manifest.ts packages/embeddings/src/
COPY apps/worker/scripts/download-embedding-model.mjs apps/worker/scripts/
RUN node apps/worker/scripts/download-embedding-model.mjs /download/files

# The pinned cross-encoder (about 590 MB) that reorders the requirement-evidence map when
# DRAFT_LOOP_EVIDENCE_RERANK=on (#3022). The script checks each file's size and SHA-256 against
# the manifest, so a bad download fails the build.
FROM node:24.22.1-bookworm-slim AS reranker-model
WORKDIR /download
COPY packages/embeddings/src/reranker-manifest.ts packages/embeddings/src/
COPY scripts/download-reranker-model.mjs scripts/
RUN node scripts/download-reranker-model.mjs /download/files

# Install stage: pnpm and its store stay here, out of the image.
FROM node:24.22.1-bookworm-slim AS dependencies

# Set by BuildKit: amd64 on Cloud Run, arm64 on an Apple-silicon machine running the local stack.
ARG TARGETARCH
ENV CI=true \
    NODE_ENV=production \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN corepack enable && corepack prepare pnpm@10.18.3 --activate

WORKDIR /app
COPY . .
# The build context keeps each file's mode from the clone, and a clone made under a strict umask
# (077) would leave folders the image's `node` user cannot open. Every file is made readable.
RUN chmod -R a+rX,go-w /app
# Only the worker's production dependency graph, exactly as the lockfile pins it. The embedding
# runtime ships native binaries for every platform; only this image's Linux build is kept.
RUN pnpm install --frozen-lockfile --prod --filter "@draft-loop/worker..." \
    && arch="$(if [ "$TARGETARCH" = arm64 ]; then echo arm64; else echo x64; fi)" \
    && runtime=node_modules/onnxruntime-node/bin/napi-v6 \
    && test -d "$runtime/linux/$arch" \
    && find "$runtime" -mindepth 1 -maxdepth 1 ! -name linux -exec rm -rf {} + \
    && find "$runtime/linux" -mindepth 1 -maxdepth 1 ! -name "$arch" -exec rm -rf {} +
# The critic judges requirement coverage with this model (#1806); the install checks each file's
# size and SHA-256 against the manifest, so a bad download fails the build.
COPY --from=embedding-model /download/files /tmp/embedding-model
RUN /app/node_modules/.bin/tsx apps/worker/src/install-embedding-model.ts /tmp/embedding-model /app/models
# The worker and its workspace packages, bundled once here instead of compiled at every start.
RUN node scripts/bundle-service.mjs apps/worker src/main.ts

FROM node:24.22.1-bookworm-slim

ENV NODE_ENV=production \
    DRAFT_LOOP_EMBEDDING_MODEL_ROOT=/app/models \
    DRAFT_LOOP_RERANKER_MODEL_DIR=/app/reranker-model
COPY --from=dependencies /app /app
COPY --from=reranker-model /download/files /app/reranker-model

# Take the base image's security updates, and drop npm: nothing runs it at run time, and its
# bundled packages are where most of the base image's scan findings live.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

USER node
WORKDIR /app/apps/worker
# The same image runs the migration job: `/app/node_modules/.bin/tsx src/migrate.ts`.
CMD ["node", "--enable-source-maps", "dist/main.mjs"]
