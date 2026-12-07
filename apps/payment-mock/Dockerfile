# Build context: the repo root (docker compose sets it). Single stage: the mock is a dev/test tool.
FROM node:22-alpine
WORKDIR /repo
RUN corepack enable

# Manifests first, so dependency install is cached across source edits.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/payment-mock/package.json apps/payment-mock/
# --ignore-scripts: the root `prepare` (husky) and native builds are not needed here.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter payment-mock...

COPY packages/contracts packages/contracts
COPY apps/payment-mock apps/payment-mock
RUN pnpm --filter @dropvault/contracts build && pnpm --filter payment-mock build

ENV NODE_ENV=production PORT=4000
EXPOSE 4000
USER node
CMD ["node", "apps/payment-mock/dist/main.js"]
