# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:22.22.0-bookworm-slim@sha256:dd9d21971ec4395903fa6143c2b9267d048ae01ca6d3ea96f16cb30df6187d94

FROM ${NODE_IMAGE} AS base
ARG OPENSSL_DEB_VERSION=3.0.20-1~deb12u2
ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}
RUN apt-get update \
    && apt-get install -y --no-install-recommends "openssl=${OPENSSL_DEB_VERSION}" \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable \
    && corepack prepare pnpm@10.26.2 --activate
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
RUN pnpm --filter @gameflow/db db:generate \
    && pnpm --filter @gameflow/api... run build \
    && pnpm --filter @gameflow/api deploy --prod --legacy /out/api
RUN generated_client="$(find node_modules/.pnpm -path '*/node_modules/.prisma' -type d | head -n 1)" \
    && deployed_client="$(find /out/api/node_modules/.pnpm -path '*/node_modules/@prisma/client' -type d | head -n 1)" \
    && test -n "${generated_client}" \
    && test -n "${deployed_client}" \
    && cp -R "${generated_client}" "$(dirname "$(dirname "${deployed_client}")")/" \
    && rm -rf /out/api/src /out/api/test /out/api/jest.config.cjs /out/api/nest-cli.json \
    && find /out/api/node_modules/.pnpm -maxdepth 1 -type d \
      \( -name 'typescript@*' -o -name 'prisma@*' -o -name 'jest@*' -o -name 'eslint@*' -o -name '@nestjs+cli@*' -o -name 'tsx@*' \) \
      -exec rm -rf {} +

FROM build AS migration
ENV NODE_ENV=production
USER node
CMD ["sh", "-eu", "-c", "prisma_cli=$(find node_modules/.pnpm -path '*/node_modules/prisma/build/index.js' -type f | head -n 1); test -n \"${prisma_cli}\"; exec node \"${prisma_cli}\" migrate deploy --schema packages/db/prisma/schema.prisma"]

FROM ${NODE_IMAGE} AS runtime
ARG OPENSSL_DEB_VERSION=3.0.20-1~deb12u2
ENV NODE_ENV=production
ENV API_PORT=3001
RUN apt-get update \
    && apt-get install -y --no-install-recommends "openssl=${OPENSSL_DEB_VERSION}" \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /out/api ./
USER node
RUN node -e "require('./dist/app.module.js')"
EXPOSE 3001
CMD ["node", "dist/main.js"]
