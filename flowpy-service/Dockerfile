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
ARG FLOWPY_COMMIT=27ad81d3e804e4e9d85a9773fca10ee7dc428183
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/opt/flowpy \
    FLOWPY_COMMIT=$FLOWPY_COMMIT \
    # Range reads from the 3DEP COGs: don't list the bucket, retry a failed
    # read, and cache blocks a run reads twice.
    GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR \
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS=.tif \
    GDAL_HTTP_MAX_RETRY=3 \
    GDAL_HTTP_RETRY_DELAY=1 \
    VSI_CACHE=TRUE \
    GDAL_CACHEMAX=256
# rasterio's bundled GDAL needs expat, which the slim image leaves out.
RUN apt-get update \
 && apt-get install --no-install-recommends -y libexpat1 \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=flowpy /flowpy /opt/flowpy
COPY NOTICE.md .
COPY app ./app

# `docker build --target test flowpy-service` runs the tests.
FROM base AS test
COPY requirements-dev.txt .
RUN pip install --no-cache-dir -r requirements-dev.txt
COPY tests ./tests
RUN python -m pytest -q tests

FROM base
RUN useradd --system --uid 10001 flowpy
USER flowpy
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
