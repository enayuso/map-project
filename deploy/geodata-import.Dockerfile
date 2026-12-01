FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    osm2pgsql postgresql-client gdal-bin && rm -rf /var/lib/apt/lists/*
