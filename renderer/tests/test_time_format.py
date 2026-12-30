import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from render_snow_precip import format_pacific  # noqa: E402


class TimeFormatTests(unittest.TestCase):
    def test_pacific_label_avoids_platform_strftime_flags(self):
        # 2027-01-01 12:00 UTC is 4:00 AM Pacific (PST, UTC-8).
        moment = datetime(2027, 1, 1, 12, 0, tzinfo=timezone.utc)
        self.assertEqual(format_pacific(moment), "4a Fri Jan 1")

    def test_afternoon_hour(self):
        moment = datetime(2026, 12, 29, 20, 0, tzinfo=timezone.utc)
        self.assertEqual(format_pacific(moment), "12p Tue Dec 29")


if __name__ == "__main__":
    unittest.main()
