"""How many processes com4FlowPy runs at once.

AvaFrame reads its core count from its general config (nCPU in
avaframeCfg.ini, overridden by local_avaframeCfg.ini beside it), not from
com4FlowPy's settings, and runCom4FlowPy.main reads that file itself, so the
count can't be passed in. Its default (nCPU = auto, 50% of cpu_count()) is
wrong here twice: cpu_count() counts the host's cores, not the container's
share, and on a 1 vCPU instance half rounds down to 0 processes, and Pool(0)
fails.

So the service writes the override file once at startup, from AVAFRAME_NCPU
(the Worker sets it to the instance's vCPU count; unset, one core). Each
process takes a share of a tile's release cells.
"""
from __future__ import annotations

import os
import pathlib

import avaframe


def from_env(value: str | None) -> int:
    """AVAFRAME_NCPU as a core count: a whole number of at least 1, else 1."""
    try:
        n = int((value or "").strip())
    except ValueError:
        return 1
    return n if n >= 1 else 1


def pin(n: int, cfg_dir: pathlib.Path | None = None) -> pathlib.Path:
    """Write AvaFrame's local_avaframeCfg.ini with nCPU = n."""
    folder = cfg_dir or pathlib.Path(avaframe.__file__).resolve().parent
    path = folder / "local_avaframeCfg.ini"
    path.write_text(f"[MAIN]\nnCPU = {n}\n")
    return path


def pin_from_env() -> int:
    n = from_env(os.environ.get("AVAFRAME_NCPU"))
    pin(n)
    return n
