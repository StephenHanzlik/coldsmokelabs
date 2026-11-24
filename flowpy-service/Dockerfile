# The Flow-Py runout service (README.md). Cloudflare Containers runs it next
# to the Go backend; Docker Compose runs it locally.

# Flow-Py, pinned to one commit of the fork. Only its core (flow_core.py and
# flow_class.py, which need nothing but NumPy) and its licence are kept: the
# PyQt5 GUI and the tiling scripts aren't used.
FROM alpine/git:v2.47.2 AS flowpy
ARG FLOWPY_REPO=https://github.com/StephenHanzlik/FlowPy.git
ARG FLOWPY_COMMIT=27ad81d3e804e4e9d85a9773fca10ee7dc428183
RUN git clone --quiet "$FLOWPY_REPO" /src \
 && git -C /src checkout --quiet "$FLOWPY_COMMIT" \
 && mkdir /flowpy \
 && cp /src/flow_core.py /src/flow_class.py /src/LICENSE.txt /src/readme.md /flowpy/ \
 && echo "$FLOWPY_REPO $FLOWPY_COMMIT" > /flowpy/SOURCE

FROM python:3.11-slim-bookworm AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=Agg \
    # Pre-baked Numba cache directory readable by non-root user
    NUMBA_CACHE_DIR=/opt/numba_cache \
    # Range reads from 3DEP COGs
    GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR \
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS=.tif \
    GDAL_HTTP_MAX_RETRY=3 \
    GDAL_HTTP_RETRY_DELAY=1 \
    VSI_CACHE=TRUE \
    GDAL_CACHEMAX=256

# libexpat1 is needed by rasterio; libgeos/libproj support geopandas/shapely
RUN apt-get update \
 && apt-get install --no-install-recommends -y \
    git \
    libexpat1 \
    libgeos-dev \
    libproj-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY requirements.txt .

# Pin to AvaFrame v2.2 (or specific commit) + install numba
RUN pip install --no-cache-dir -r requirements.txt \
 && pip install --no-cache-dir numba "git+https://github.com"

COPY NOTICE.md .
COPY app ./app

# Warm up Numba JIT compilation during docker build so cold starts take ~0s
RUN mkdir -p /opt/numba_cache \
 && python -c "import avaframe.com4FlowPy.flow_core_numba as fcn; print('Numba JIT compiled')" \
 && chmod -R a+rX /opt/numba_cache

FROM base AS test
COPY requirements-dev.txt .
RUN pip install --no-cache-dir -r requirements-dev.txt
COPY tests ./tests
RUN python -m pytest -q tests

FROM base
RUN useradd --system --uid 10001 avaframe
USER avaframe
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
