FROM node:24-alpine AS build
WORKDIR /app
# Install from the root lockfile (see apps/api/Dockerfile) — `npm ci` needs every workspace's package.json.
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/shared/package.json ./packages/shared/
RUN npm ci --workspace=@worktime3/web
COPY . .
# Vite inlines VITE_* env vars into the built JS at build time — without this, the bundle falls
# back to its hardcoded default (localhost:8001), silently pointing every deployment's frontend
# at whatever happens to be running on a dev machine's native API port instead of its own backend.
ARG VITE_API_URL
ARG VITE_SHOW_DEMO_ACCOUNTS
ARG VITE_BUILD_RELEASE
ARG VITE_BUILD_COMMIT
ARG VITE_BUILD_DATE
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_SHOW_DEMO_ACCOUNTS=$VITE_SHOW_DEMO_ACCOUNTS
ENV VITE_BUILD_RELEASE=$VITE_BUILD_RELEASE
ENV VITE_BUILD_COMMIT=$VITE_BUILD_COMMIT
ENV VITE_BUILD_DATE=$VITE_BUILD_DATE
RUN npm run build --workspace=@worktime3/web
FROM nginx:alpine
# nginx's types know `js` but not `mjs`: the PDF viewer's worker (pdfjs-dist, `pdf.worker.*.mjs`) would go out as
# application/octet-stream, which browsers refuse for a module script, and every PDF preview fails behind it.
RUN sed -i 's#application/javascript[[:space:]]*js;#application/javascript js mjs;#' /etc/nginx/mime.types \
  && grep -q 'application/javascript js mjs;' /etc/nginx/mime.types
# --from=build, not a bare path: without it this copies apps/web/dist from the BUILD CONTEXT
# (i.e. whatever's already on the host from a native `npm run build`), silently bypassing the
# `build` stage above entirely and shipping whatever URLs were baked in by a local dev build.
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
# Swaps the __WT_*__ placeholders for the container's WT_* env at start (see the script).
COPY apps/web/docker-entrypoint.d/40-runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
RUN chmod +x /docker-entrypoint.d/40-runtime-config.sh
EXPOSE 80
