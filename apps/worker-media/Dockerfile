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
RUN pnpm --filter @gameflow/worker-media... run build \
    && pnpm --filter @gameflow/worker-media deploy --prod --legacy /out/worker-media \
    && rm -rf /out/worker-media/src /out/worker-media/jest.config.cjs \
    && find /out/worker-media/node_modules/.pnpm -maxdepth 1 -type d \
      \( -name 'typescript@*' -o -name 'jest@*' -o -name 'eslint@*' -o -name 'tsx@*' \) \
      -exec rm -rf {} +

FROM ${NODE_IMAGE} AS runtime
ARG FFMPEG_DEB_VERSION=7:5.1.9-0+deb12u1
ARG FONTCONFIG_DEB_VERSION=2.14.1-4
ARG LIBASS_DEB_VERSION=1:0.17.1-1
ARG NOTO_CJK_DEB_VERSION=1:20220127+repack1-1
ENV NODE_ENV=production
ENV TMPDIR=/var/lib/gameflow/tmp
ENV GAMEFLOW_FFMPEG_VERSION=5.1.9
ENV GAMEFLOW_FFMPEG_DEB_VERSION=${FFMPEG_DEB_VERSION}
ENV GAMEFLOW_FONTCONFIG_DEB_VERSION=${FONTCONFIG_DEB_VERSION}
ENV GAMEFLOW_LIBASS_DEB_VERSION=${LIBASS_DEB_VERSION}
ENV GAMEFLOW_NOTO_CJK_DEB_VERSION=${NOTO_CJK_DEB_VERSION}
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      "ffmpeg=${FFMPEG_DEB_VERSION}" \
      "fontconfig=${FONTCONFIG_DEB_VERSION}" \
      "libass9=${LIBASS_DEB_VERSION}" \
      "fonts-noto-cjk=${NOTO_CJK_DEB_VERSION}" \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 0700 ${TMPDIR}
WORKDIR /app
COPY --from=build --chown=node:node /out/worker-media ./
COPY --chown=root:root infra/media-smoke.sh /usr/local/bin/gameflow-media-smoke
RUN chmod 0555 /usr/local/bin/gameflow-media-smoke
USER node
RUN /usr/local/bin/gameflow-media-smoke
CMD ["node", "dist/main.js"]
