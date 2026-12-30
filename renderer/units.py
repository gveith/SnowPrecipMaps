"""Unit conversions and the IFS frame schedule."""

from __future__ import annotations

# Fixed 10:1 snow-to-liquid ratio, matching the reference maps.
SNOW_RATIO = 10.0
MM_PER_INCH = 25.4
INCHES_PER_METRE = 39.3701

# 00z and 12z IFS runs: 6-hourly accumulations from +6 h through +168 h.
FRAME_STEPS = tuple(range(6, 169, 6))


def snow_inches(metres_water_equivalent: float) -> float:
    """Convert IFS snowfall (metres of water equivalent) to inches of snow at 10:1."""
    return float(metres_water_equivalent) * 1000.0 * SNOW_RATIO / MM_PER_INCH


def precip_inches(metres: float) -> float:
    """Convert IFS total precipitation (metres) to inches."""
    return float(metres) * INCHES_PER_METRE


def run_id(date_yyyymmdd: str, cycle: str) -> str:
    return f"{date_yyyymmdd}{cycle}"
