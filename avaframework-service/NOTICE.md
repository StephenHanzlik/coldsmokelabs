# AvaFrame notice

This service runs com4FlowPy, the gravitational mass flow module of
[AvaFrame](https://github.com/OpenNHM/AvaFrame), the open avalanche modeling
framework. com4FlowPy grew out of Flow-Py, by Michael Neuhauser and others
at the Austrian Research Centre for Forests (BFW). The image installs
AvaFrame as a Python package from the fork at
https://github.com/StephenHanzlik/AvaFrame, commit
`61f1bb90f5aee0e10b81a46d15aca1ed8663fb7a` (pinned in `requirements.txt`
and the `Dockerfile`).

AvaFrame is free software under the European Union Public Licence (EUPL),
version 1.2. The image copies the installed package's licence to
`/opt/avaframe/LICENSE.txt`, and the fork's address and commit to
`/opt/avaframe/SOURCE`. The source is at the fork and commit above.

The code in this directory calls AvaFrame as a library and runs as its own
service. No AvaFrame code is part of the rest of the repository.

Elevation data: USGS 3D Elevation Program (3DEP), 1/3 arc-second DEM,
public domain.
