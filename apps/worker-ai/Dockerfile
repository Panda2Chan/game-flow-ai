# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:22.22.0-bookworm-slim@sha256:dd9d21971ec4395903fa6143c2b9267d048ae01ca6d3ea96f16cb30df6187d94

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}
RUN corepack enable && corepack prepare pnpm@10.26.2 --activate
WORKDIR /workspace

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker-ai/package.json apps/worker-ai/package.json
COPY apps/worker-media/package.json apps/worker-media/package.json
COPY packages/ai/package.json packages/ai/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/media/package.json packages/media/package.json
COPY packages/observability/package.json packages/observability/package.json
COPY packages/storage/package.json packages/storage/package.json
COPY packages/worker-runtime/package.json packages/worker-runtime/package.json
COPY packages/db/prisma/schema.prisma packages/db/prisma/schema.prisma
RUN --mount=type=cache,id=gameflow-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
RUN pnpm --filter @gameflow/worker-ai... run build \
    && pnpm --filter @gameflow/worker-ai deploy --prod --legacy /out/worker-ai \
    && rm -rf /out/worker-ai/src /out/worker-ai/jest.config.cjs \
    && find /out/worker-ai/node_modules/.pnpm -maxdepth 1 -type d \
      \( -name 'typescript@*' -o -name 'jest@*' -o -name 'eslint@*' -o -name 'tsx@*' \) \
      -exec rm -rf {} +

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/worker-ai ./
COPY --chown=root:root infra/require-real-ai.sh /usr/local/bin/require-real-ai
RUN chmod 0555 /usr/local/bin/require-real-ai
USER node
ENTRYPOINT ["/usr/local/bin/require-real-ai"]
CMD ["node", "dist/main.js"]
