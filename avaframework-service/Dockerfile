# --- Stage 1: Build wheels (includes gcc for AvaFrame's Cython extension) ---
FROM python:3.11-slim-bookworm AS builder

RUN apt-get update \
 && apt-get install --no-install-recommends -y \
    git \
    build-essential \
    libgeos-dev \
    libproj-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /wheels
COPY requirements.txt .
RUN pip wheel --no-cache-dir --wheel-dir=/wheels -r requirements.txt

# --- Stage 2: Clean runtime image (no gcc) ---
FROM python:3.11-slim-bookworm AS base

ARG AVAFRAME_REPO=https://github.com/StephenHanzlik/AvaFrame.git
ARG AVAFRAME_COMMIT=61f1bb90f5aee0e10b81a46d15aca1ed8663fb7a

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=Agg \
    AVAFRAME_COMMIT=$AVAFRAME_COMMIT \
    NUMBA_CACHE_DIR=/opt/numba_cache \
    GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR \
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS=.tif \
    GDAL_HTTP_MAX_RETRY=3 \
    GDAL_HTTP_RETRY_DELAY=1 \
    VSI_CACHE=TRUE \
    GDAL_CACHEMAX=256

RUN apt-get update \
 && apt-get install --no-install-recommends -y \
    libexpat1 \
    libgeos-dev \
    libproj-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY requirements.txt .
COPY --from=builder /wheels /wheels
RUN pip install --no-cache-dir --no-index /wheels/*.whl \
 && rm -rf /wheels

# AvaFrame takes its core count from its general config, not from
# com4FlowPy's, and its default (50% of cpu_count(), which counts the host's
# cores) is wrong in a container. The service writes AvaFrame's override file
# at startup from AVAFRAME_NCPU (app/cores.py); this copy, one core, is only
# the starting point. The avaframe user gets to write it below.
RUN printf '[MAIN]\nnCPU = 1\n' > "$(python -c 'import avaframe, os; print(os.path.dirname(avaframe.__file__))')/local_avaframeCfg.ini"

# Surface EUPL license, source commit, and warm Numba cache across all com4FlowPy submodules
RUN mkdir -p /opt/avaframe /opt/numba_cache \
 && python -c "import importlib.metadata as m, shutil; \
    dist = m.distribution('avaframe'); \
    lic = next(f for f in dist.files if 'LICENSE' in str(f)); \
    shutil.copy(dist.locate_file(lic), '/opt/avaframe/LICENSE.txt')" \
 && echo "$AVAFRAME_REPO $AVAFRAME_COMMIT" > /opt/avaframe/SOURCE \
 && python -c "import importlib, pkgutil, avaframe.com4FlowPy as pkg; \
    [importlib.import_module(f'{pkg.__name__}.{mod.name}') for mod in pkgutil.walk_packages(pkg.__path__)]; \
    print('Numba cache warmed')" \
 && chmod -R a+rX /opt/avaframe /opt/numba_cache

COPY NOTICE.md .
COPY app ./app

FROM base AS test
COPY requirements-dev.txt .
RUN grep -v '^-r ' requirements-dev.txt | pip install --no-cache-dir -r /dev/stdin
COPY tests ./tests
RUN python -m pytest -q tests

FROM base
# The avaframe user needs to write the Numba cache: com4FlowPy's kernels are
# compiled with cache=True, and Numba refuses to run them ("no locator
# available") when NUMBA_CACHE_DIR isn't writable. The home folder is for
# matplotlib's config. It also writes AvaFrame's local_avaframeCfg.ini at
# startup (app/cores.py), so it owns that one file.
RUN useradd --system --uid 10001 --create-home avaframe \
 && chown -R avaframe /opt/numba_cache \
 && chown avaframe "$(python -c 'import avaframe, os; print(os.path.dirname(avaframe.__file__))')/local_avaframeCfg.ini"
USER avaframe
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
