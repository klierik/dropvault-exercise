# Build context: the repo root (docker compose sets it).

# --- build: install, type-check and bundle the SPA ---
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
# Manifests first, so dependency install is cached across source edits.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/frontend/package.json apps/frontend/
# --ignore-scripts: the root `prepare` (husky) is not needed here.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter frontend...
COPY packages/contracts packages/contracts
COPY apps/frontend apps/frontend
# Contracts come from their TypeScript sources (the `source` condition), so no contracts build step.
RUN pnpm --filter frontend build

# --- runtime: nginx serves the static bundle and proxies /api to the backend ---
FROM nginx:1.29-alpine
COPY apps/frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/frontend/dist /usr/share/nginx/html
EXPOSE 80
# Health is checked by docker-compose.yml, the one place it is defined.
