# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS web
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ web/
COPY deploy/forward.ts deploy/
COPY scripts/build.mjs scripts/
COPY sql/demo.sql sql/
COPY tsconfig.json .
RUN npm run check && npm run build

FROM rust:1-bookworm AS build
WORKDIR /app
COPY Cargo.* ./
RUN mkdir src && echo 'fn main(){}' > src/main.rs && cargo fetch --locked
COPY src/ src/
COPY sql/ sql/
RUN --mount=type=cache,target=/app/target cargo build --release --locked && cp target/release/world-view /world-view

FROM debian:bookworm-slim AS external
WORKDIR /app
COPY --from=build /world-view /usr/local/bin/world-view
COPY --from=web /app/dist/public dist/public
ENV WV_BIND=0.0.0.0:7340
USER 65532
EXPOSE 7340
ENTRYPOINT ["world-view"]

FROM postgres:18-bookworm AS bundled
WORKDIR /app
COPY --from=build /world-view /usr/local/bin/world-view
COPY --from=web /app/dist/public dist/public
COPY --chmod=755 scripts/container.sh /usr/local/bin/wv-start
ENV WV_BIND=0.0.0.0:7340
EXPOSE 7340
STOPSIGNAL SIGTERM
ENTRYPOINT ["wv-start"]
