# Build context: the repo root (docker compose sets it). Building needs network: corepack fetches the pinned pnpm
# and pnpm fetches packages, as any install does.

# --- build: all dependencies, compile contracts and the backend (SWC) ---
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
# Manifests first, so dependency install is cached across source edits.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/backend/package.json apps/backend/
# --ignore-scripts: the root `prepare` (husky) is not needed here; the backend has no native dependencies.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter backend...
COPY packages/contracts packages/contracts
COPY apps/backend apps/backend
# dist/ holds main.js, the migrations (nest-cli assets) and seed/cli.js.
RUN pnpm --filter @dropvault/contracts build && pnpm --filter backend build

# --- runtime: production dependencies and compiled output only ---
FROM node:22-alpine
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/backend/package.json apps/backend/
RUN pnpm install --frozen-lockfile --ignore-scripts --prod --filter backend... && pnpm store prune
COPY --from=build /repo/packages/contracts/dist packages/contracts/dist
COPY --from=build /repo/apps/backend/dist apps/backend/dist

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD wget -qO- http://127.0.0.1:3000/health || exit 1
# Migrations run on boot (main.ts). Seed: docker compose exec backend node apps/backend/dist/seed/cli.js
CMD ["node", "apps/backend/dist/main.js"]
