# The hosted remote MCP server image (ADR 0011 D17, #2647), built from the repository root:
# `docker build -f apps/mcp/Dockerfile .`. It serves the agent tools over Streamable HTTP for
# assistants that connect by address, such as ChatGPT and Claude. It runs a native executable that
# Bun compiles ahead of time (#3961); `--build-arg RUNTIME=node` builds the JavaScript bundle on Node
# instead, to roll back. It holds no database,
# no secret and no candidate material: each request carries the person's own token, which it
# checks and forwards to the API.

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
# Only the MCP server's production dependency graph, exactly as the lockfile pins it.
RUN pnpm install --frozen-lockfile --prod --filter "@draft-loop/mcp..."
# The server and its workspace packages, bundled once here instead of compiled at every start.
RUN node scripts/bundle-service.mjs apps/mcp src/main.ts

# Compile stage: Bun builds the server and its workspace packages into one executable.
FROM oven/bun:1.5.0-debian AS compiled
COPY --from=dependencies /app /app
WORKDIR /app/apps/mcp
RUN bun compile src/main.ts --outfile /out/mcp

FROM node:24.22.1-bookworm-slim AS base

# Listen on every interface on Cloud Run's port. The public address, the issuer and the API's
# address come from the service's settings (docs/reference/agent-channel.md, With OAuth sign-in).
ENV NODE_ENV=production \
    DRAFT_LOOP_MCP_HOST=0.0.0.0 \
    DRAFT_LOOP_MCP_PORT=8080

# Take the base image's security updates, and drop npm: nothing runs it at run time, and its
# bundled packages are where most of the base image's scan findings live.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

EXPOSE 8080

FROM base AS runtime-node
COPY --from=dependencies /app /app
# The same path as the Bun executable, so a command that names it works on both runtimes.
RUN printf '#!/bin/sh\nexec node --enable-source-maps /app/apps/mcp/dist/main.mjs "$@"\n' > /app/mcp \
  && chmod 755 /app/mcp
USER node
WORKDIR /app/apps/mcp
CMD ["node", "--enable-source-maps", "dist/main.mjs", "serve-http"]

FROM base AS runtime-bun
COPY --from=compiled /out/mcp /app/mcp
USER node
WORKDIR /app
CMD ["/app/mcp", "serve-http"]

FROM runtime-${RUNTIME}
