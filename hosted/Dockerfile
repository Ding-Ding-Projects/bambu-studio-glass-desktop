# syntax=docker/dockerfile:1
# SPDX-License-Identifier: AGPL-3.0-only
FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS node
FROM ubuntu:24.04@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391 AS engines
ARG DEBIAN_FRONTEND=noninteractive
ARG BUILD_JOBS=2
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates git cmake ninja-build g++ pkg-config python3 \
      libboost-all-dev libtbb-dev libssl-dev libcurl4-openssl-dev libcereal-dev \
      libnlopt-cxx-dev libopenvdb-dev libnoise-dev libopencv-dev libocct-data-exchange-dev \
      libocct-foundation-dev libocct-modeling-algorithms-dev libocct-modeling-data-dev \
      libcgal-dev libgmp-dev libmpfr-dev libglew-dev libglfw3-dev libpng-dev libexpat1-dev \
      libgit2-dev libeigen3-dev libdbus-1-dev libassimp-dev libfreetype-dev libfontconfig-dev \
 && rm -rf /var/lib/apt/lists/*
COPY engine/slicer/fork.json /src/fork.json
RUN set -eu; \
    repo="$(python3 -c "import json; print(json.load(open('/src/fork.json'))['repository'])")"; \
    commit="$(python3 -c "import json; print(json.load(open('/src/fork.json'))['commit'])")"; \
    git init -q /src/fork; git -C /src/fork remote add origin "$repo"; \
    git -C /src/fork fetch -q --depth=1 origin "$commit"; \
    git -C /src/fork checkout -q --detach FETCH_HEAD; \
    test "$(git -C /src/fork rev-parse HEAD)" = "$commit"
COPY engine/slicer /src/glass/engine/slicer
RUN set -eu; \
    cmake -S /src/fork -B /src/slicer -G Ninja -DCMAKE_BUILD_TYPE=Release \
      -DBSG_FORK_COMMIT="$(git -C /src/fork rev-parse HEAD)" -DCMAKE_CXX_FLAGS_RELEASE="-O1 -DNDEBUG -g0" \
      -DSLIC3R_GUI=OFF -DSLIC3R_STATIC=OFF -DSLIC3R_PCH=OFF -DSLIC3R_ALLOW_MCUT_BOOLEAN=ON -DFLATPAK=ON \
      -DLIBNOISE_INCLUDE_DIR=/usr/include/libnoise -DLIBNOISE_LIBRARY=/usr/lib/libnoise.so \
      -DCMAKE_PREFIX_PATH=/src/glass/engine/slicer/dev-linux -DBSG_SLICER_OPENCV_MODULES=ON \
      -DCMAKE_PROJECT_BambuStudio_INCLUDE=/src/glass/engine/slicer/inject.cmake; \
    cmake --build /src/slicer --target bsg-slicer --parallel "$BUILD_JOBS"; \
    install -D -m 0755 /src/slicer/bsg-slicer/bsg-slicer /out/bin/bsg-slicer; \
    mkdir -p /out/resources /out/notices/source-fork; \
    for name in profiles info flush filament_mixing; do \
      if [ -d "/src/fork/resources/$name" ]; then cp -R "/src/fork/resources/$name" /out/resources/; fi; \
    done; \
    cp /src/fork/LICENSE* /out/notices/source-fork/; \
    /out/bin/bsg-slicer version
COPY engine/CMakeLists.txt /src/glass/engine/CMakeLists.txt
COPY engine/src /src/glass/engine/src
COPY engine/cloud/cloud_host.cpp /src/glass/engine/cloud/cloud_host.cpp
RUN set -eu; \
    cmake -S /src/glass/engine -B /src/mesh -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF; \
    cmake --build /src/mesh --target bsg-engine --parallel "$BUILD_JOBS"; \
    install -m 0755 /src/mesh/bsg-engine /out/bin/bsg-engine; \
    /out/bin/bsg-engine version

# Resolve native runtime packages from the actual binaries on each architecture.
# This accounts for distribution-specific transitions in library package names.
RUN set -eu; \
    ldd /out/bin/bsg-engine /out/bin/bsg-slicer > /tmp/linked; \
    ! grep -q 'not found' /tmp/linked; \
    awk '$2 == "=>" && $3 ~ /^\// {print $3}' /tmp/linked | sort -u > /tmp/libs; \
    while read -r lib; do \
      dpkg-query -S "$(readlink -f "$lib")" 2>/dev/null || dpkg-query -S "$lib" || exit 1; \
    done < /tmp/libs > /tmp/owners; \
    cut -d: -f1 /tmp/owners | sort -u > /runtime-packages; test -s /runtime-packages

FROM ubuntu:24.04@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=engines /runtime-packages /tmp/runtime-packages
ARG DEBIAN_FRONTEND=noninteractive
ARG VCS_REF
ARG VERSION
LABEL org.opencontainers.image.source="https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop" \
      org.opencontainers.image.title="Bambu Studio Glass" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.dingdingprojects.glass.setup-client="1" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.version="${VERSION}"
RUN printf '%s\n' "$VCS_REF" | grep -Eq '^[0-9a-f]{40}$' && test -n "$VERSION" \
 && apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates openssl libstdc++6 $(cat /tmp/runtime-packages) \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 10001 glass && useradd --uid 10001 --gid glass --home-dir /data --shell /usr/sbin/nologin glass \
 && install -d -m 0700 -o glass -g glass /data
WORKDIR /opt/bsg
COPY --from=engines /out /opt/bsg
COPY LICENSE NOTICE.md /opt/bsg/notices/
COPY engine/slicer/fork.json /opt/bsg/notices/
COPY app/*.cjs app/package.json /opt/bsg/app/
COPY app/cloud/unzip.cjs /opt/bsg/app/cloud/
COPY app/printer/*.cjs /opt/bsg/app/printer/
COPY app/resources /opt/bsg/app/resources
COPY app/ui /opt/bsg/app/ui
COPY docs /opt/bsg/docs
COPY hosted/*.cjs hosted/browser.js /opt/bsg/hosted/
COPY hosted/ui /opt/bsg/hosted/ui
COPY --chmod=0755 hosted/entrypoint.sh /usr/local/bin/glass-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/glass-entrypoint \
 && node -e "require('./hosted/server.cjs')" \
 && /opt/bsg/bin/bsg-engine version \
 && /opt/bsg/bin/bsg-slicer version
ENV BSG_HOST=0.0.0.0 \
    BSG_PORT=8080 \
    BSG_DATA_DIR=/data \
    BSG_MESH_ENGINE=/opt/bsg/bin/bsg-engine \
    BSG_ENGINE=/opt/bsg/bin/bsg-slicer \
    BSG_RESOURCES=/opt/bsg/resources
USER 10001:10001
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=4 CMD ["node", "/opt/bsg/hosted/health.cjs"]
ENTRYPOINT ["/usr/local/bin/glass-entrypoint"]
CMD ["node", "/opt/bsg/hosted/server.cjs"]
