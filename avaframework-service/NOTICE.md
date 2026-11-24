# AvaFramework Service notice
# TODO update for AvaFrame Com4FlowPy

This service runs [Flow-Py](https://github.com/avaframe/FlowPy), the
gravitational mass flow model by Michael Neuhauser and others at the
Austrian Research Centre for Forests (BFW), from the fork at
https://github.com/StephenHanzlik/FlowPy, commit
`27ad81d3e804e4e9d85a9773fca10ee7dc428183`.

Flow-Py is free software under the GNU General Public License, version 3.
The image copies its `flow_core.py` and `flow_class.py` unmodified, with its
`LICENSE.txt`, into `/opt/flowpy`. The source is at the fork and commit
above.

The code in this directory calls Flow-Py as a library and runs as its own
service. No Flow-Py code is part of the rest of the repository.

Elevation data: USGS 3D Elevation Program (3DEP), 1/3 arc-second DEM,
public domain.
