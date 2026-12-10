FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
RUN bun build src/cli.ts --compile --minify --outfile /app/blinder

# The compiled binary needs only glibc: no Bun, no Node, no node_modules in the final image.
FROM debian:bookworm-slim
ENV HOST=0.0.0.0 PORT=8787 BLINDER_DB=/data/blinder.db
COPY --from=build /app/blinder /usr/local/bin/blinder
RUN useradd --system --create-home blinder && mkdir -p /data && chown blinder /data
USER blinder
VOLUME /data
EXPOSE 8787
ENTRYPOINT ["blinder"]
CMD ["serve"]
