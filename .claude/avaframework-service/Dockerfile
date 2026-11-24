# The AvaFrame runout service (README.md). Cloudflare Containers runs it next
# to the Go backend; Docker Compose runs it locally.

FROM python:3.11-slim-bookworm AS base

ARG AVAFRAME_REPO=https://github.com/StephenHanzlik/AvaFrame.git
ARG AVAFRAME_COMMIT=61f1bb90f5aee0e10b81a46d15aca1ed8663fb7a

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=Agg \
    AVAFRAME_COMMIT=$AVAFRAME_COMMIT \
    # Keep Numba's disk cache in /opt so ephemeral /tmp mounts don't wipe it
    NUMBA_CACHE_DIR=/opt/numba_cache \
    # Range reads from 3DEP COGs
    GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR \
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS=.tif \
    GDAL_HTTP_MAX_RETRY=3 \
    GDAL_HTTP_RETRY_DELAY=1 \
    VSI_CACHE=TRUE \
    GDAL_CACHEMAX=256

RUN apt-get update \
 && apt-get install --no-install-recommends -y \
    git \
    libexpat1 \
    libgeos-dev \
    libproj-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Surface EUPL license and source commit explicitly in /opt/avaframe
RUN mkdir -p /opt/avaframe /opt/numba_cache \
 && python -c "import importlib.metadata as m, pathlib, shutil; \
    dist = m.distribution('avaframe'); \
    lic = [f for f in dist.files if 'LICENSE' in str(f)][0]; \
    shutil.copy(dist.locate_file(lic), '/opt/avaframe/LICENSE.txt')" \
 && echo "$AVAFRAME_REPO $AVAFRAME_COMMIT" > /opt/avaframe/SOURCE \
 && python -c "import avaframe.com4FlowPy.flow_core_numba as fcn; print('Numba cache warmed')" \
 && chmod -R a+rX /opt/avaframe /opt/numba_cache

COPY NOTICE.md .
COPY app ./app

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