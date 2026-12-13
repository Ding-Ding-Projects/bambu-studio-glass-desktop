# The slice service: the fork's slicing engine (bsg-slicer) behind a small web
# service with its own drag and drop page. Build from the repository root:
#
#   docker build -f engine/slice-service/Dockerfile -t bsg-slice-service .
#   docker run -d -p 8791:8791 -v bsg-slices:/data bsg-slice-service
#
# The engine is built against the fork commit pinned in engine/slicer/fork.json,
# with the system's own libraries (the same recipe as the Linux build in
# engine/slicer/README.md).
# SPDX-License-Identifier: AGPL-3.0-only

FROM ubuntu:24.04 AS engine
ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates git cmake ninja-build g++ pkg-config python3 \
      libboost-all-dev libtbb-dev libssl-dev libcurl4-openssl-dev libcereal-dev \
      libnlopt-cxx-dev libopenvdb-dev libnoise-dev libopencv-dev libocct-data-exchange-dev \
      libocct-foundation-dev libocct-modeling-algorithms-dev libocct-modeling-data-dev \
      libcgal-dev libgmp-dev libmpfr-dev libglew-dev libglfw3-dev libpng-dev libexpat1-dev \
      libgit2-dev libeigen3-dev libdbus-1-dev libassimp-dev libfreetype-dev libfontconfig-dev \
 && rm -rf /var/lib/apt/lists/*
COPY engine/slicer /src/bsg/engine/slicer
RUN set -eu; \
    repo=$(python3 -c "import json;print(json.load(open('/src/bsg/engine/slicer/fork.json'))['repository'])"); \
    commit=$(python3 -c "import json;print(json.load(open('/src/bsg/engine/slicer/fork.json'))['commit'])"); \
    git init -q /src/fork && cd /src/fork && git remote add origin "$repo" \
 && git fetch -q --depth=1 origin "$commit" && git checkout -q FETCH_HEAD
RUN cmake -S /src/fork -B /src/build -G Ninja -DCMAKE_BUILD_TYPE=Release \
      -DBSG_FORK_COMMIT="$(git -C /src/fork rev-parse HEAD)" -DCMAKE_CXX_FLAGS_RELEASE="-O1 -DNDEBUG -g0" \
      -DSLIC3R_GUI=OFF -DSLIC3R_STATIC=OFF -DSLIC3R_PCH=OFF -DSLIC3R_ALLOW_MCUT_BOOLEAN=ON -DFLATPAK=ON \
      -DLIBNOISE_INCLUDE_DIR=/usr/include/libnoise -DLIBNOISE_LIBRARY=/usr/lib/libnoise.so \
      -DCMAKE_PREFIX_PATH=/src/bsg/engine/slicer/dev-linux \
      -DBSG_SLICER_OPENCV_MODULES=ON \
      -DCMAKE_PROJECT_BambuStudio_INCLUDE=/src/bsg/engine/slicer/inject.cmake \
 && cmake --build /src/build --target bsg-slicer --parallel 2 \
 && mkdir -p /out/bin /out/resources \
 && cp /src/build/bsg-slicer/bsg-slicer /out/bin/ \
 && cp -r /src/fork/resources/profiles /out/resources/ \
 && { cp /src/fork/LICENSE* /out/ 2>/dev/null || true; } \
 && /out/bin/bsg-slicer version

FROM ubuntu:24.04
ARG DEBIAN_FRONTEND=noninteractive
# The engine's run-time libraries (the packages its Linux build links), and Node for the service.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates nodejs \
      libboost-chrono1.83.0t64 libboost-filesystem1.83.0 libboost-locale1.83.0 libboost-log1.83.0 \
      libboost-thread1.83.0 libtbb12 libtbbmalloc2 libcurl4t64 libssl3t64 libgmp10 libmpfr6 \
      libnlopt0 libnoise0 libexpat1 libpng16-16t64 libgomp1 libfreeimage3 libassimp5 \
      libocct-data-exchange-7.6t64 libocct-foundation-7.6t64 libocct-modeling-algorithms-7.6t64 \
      libocct-modeling-data-7.6t64 libocct-ocaf-7.6t64 libocct-visualization-7.6t64 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --home /data --shell /usr/sbin/nologin slicer \
 && mkdir -p /data && chown slicer /data
COPY --from=engine /out /opt/bsg
COPY engine/slice-service /opt/bsg/service
COPY app/plate-slice.cjs /opt/bsg/service/plate-slice.cjs
COPY app/ui/kit.css app/ui/kit.js /opt/bsg/service/web/kit/
COPY app/ui/lib/match.js /opt/bsg/service/web/kit/lib/
COPY app/ui/fonts /opt/bsg/service/web/kit/fonts
ENV BSG_SLICER=/opt/bsg/bin/bsg-slicer \
    BSG_SLICER_RESOURCES=/opt/bsg/resources \
    BSG_SERVICE_DATA=/data \
    BSG_SERVICE_PORT=8791 \
    BSG_SERVICE_HOST=0.0.0.0
USER slicer
VOLUME /data
EXPOSE 8791
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8791/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "/opt/bsg/service/server.cjs"]
