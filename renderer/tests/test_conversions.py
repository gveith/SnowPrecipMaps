import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from palettes import palette_errors  # noqa: E402
from units import FRAME_STEPS, precip_inches, snow_inches  # noqa: E402


class ConversionTests(unittest.TestCase):
    def test_snow_uses_fixed_10_to_1_ratio(self):
        # 0.01 m of water equivalent is 10 mm of water, which is 100 mm of snow.
        self.assertAlmostEqual(snow_inches(0.01), 100.0 / 25.4, places=6)
        self.assertAlmostEqual(snow_inches(0.0), 0.0, places=9)
        # About 24.8 in of snow at Bachelor is the Dec 29 2026 12z reference.
        metres = 24.8 * 25.4 / (1000.0 * 10.0)
        self.assertAlmostEqual(snow_inches(metres), 24.8, places=6)

    def test_precip_metres_to_inches(self):
        self.assertAlmostEqual(precip_inches(0.0254), 0.0254 * 39.3701, places=6)
        self.assertAlmostEqual(precip_inches(1.0), 39.3701, places=6)
        metres = 2.5 / 39.3701
        self.assertAlmostEqual(precip_inches(metres), 2.5, places=6)

    def test_frame_schedule_is_six_hourly_through_168(self):
        self.assertEqual(FRAME_STEPS[0], 6)
        self.assertEqual(FRAME_STEPS[-1], 168)
        self.assertEqual(len(FRAME_STEPS), 28)
        self.assertTrue(all(step % 6 == 0 for step in FRAME_STEPS))

    def test_palettes_match_discrete_band_rules(self):
        self.assertEqual(palette_errors(), [])

    def test_snow_and_precip_are_independent_conversions(self):
        self.assertFalse(math.isclose(snow_inches(0.01), precip_inches(0.01)))


if __name__ == "__main__":
    unittest.main()
