# The hosted page fetcher image, built from the repository root:
# `docker build -f apps/page-fetcher/Dockerfile .`. It runs a native executable that Bun compiles
# ahead of time (#3960), which starts in tens of milliseconds. `--build-arg RUNTIME=node` builds the
# earlier image instead, a JavaScript bundle on Node, to roll back. It holds no database, no secret
# and no candidate material: the API asks it for each hop of an approved job page's fetch (#1837).

# Which runtime the image starts: `bun` (the compiled executable) or `node` (the bundle).
ARG RUNTIME=bun

# Install stage: pnpm and its store stay here, out of the image.
FROM node:24.22.1-bookworm-slim AS dependencies

ENV CI=true \
    NODE_ENV=production \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN corepack enable && corepack prepare pnpm@10.18.3 --activate

WORKDIR /app
COPY . .
# The build context keeps each file's mode from the clone, and a clone made under a strict umask
# (077) would leave folders the image's `node` user cannot open. Every file is made readable.
RUN chmod -R a+rX,go-w /app
# Only the fetcher's production dependency graph, exactly as the lockfile pins it.
RUN pnpm install --frozen-lockfile --prod --filter "@draft-loop/page-fetcher..."
# The fetcher and its workspace packages, bundled once here instead of compiled at every start.
RUN node scripts/bundle-service.mjs apps/page-fetcher src/main.ts

# Compile stage: Bun builds the fetcher and its workspace packages into one executable, typed
# from the sources and pinned to an exact release.
FROM oven/bun:1.5.0-debian AS compiled
COPY --from=dependencies /app /app
WORKDIR /app/apps/page-fetcher
RUN bun compile src/main.ts --outfile /out/page-fetcher

# Shared runtime base. Node stays in both images: the local stack's health check runs `node`.
FROM node:24.22.1-bookworm-slim AS base

ENV NODE_ENV=production

# Take the base image's security updates, and drop npm: nothing runs it at run time, and its
# bundled packages are where most of the base image's scan findings live.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

EXPOSE 8080

FROM base AS runtime-node
COPY --from=dependencies /app /app
# The same path as the Bun executable, so a command that names it works on both runtimes.
RUN printf '#!/bin/sh\nexec node --enable-source-maps /app/apps/page-fetcher/dist/main.mjs "$@"\n' > /app/page-fetcher \
  && chmod 755 /app/page-fetcher
USER node
WORKDIR /app/apps/page-fetcher
CMD ["node", "--enable-source-maps", "dist/main.mjs"]

FROM base AS runtime-bun
COPY --from=compiled /out/page-fetcher /app/page-fetcher
USER node
WORKDIR /app
CMD ["/app/page-fetcher"]

FROM runtime-${RUNTIME}
