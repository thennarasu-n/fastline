import unittest

from race_ai.engine import analyze


class AnalyzeTelemetryTests(unittest.TestCase):
    def setUp(self):
        self.telemetry = {
            "name": "Apex GT-R",
            "status": "On track",
            "lap": 4,
            "position": 2,
            "speedKph": 180,
            "rpm": 6000,
            "gear": 5,
            "fuelPercent": 65,
            "tyreTempC": 90,
            "oilTempC": 100,
            "lapTimeSeconds": 84.2,
        }

    def test_returns_summary_and_normal_monitoring_advice(self):
        result = analyze("How is the car doing?", self.telemetry)

        self.assertIn("Apex GT-R", result["summary"])
        self.assertEqual(result["mode"], "local-rule-engine")
        self.assertEqual(result["recommendations"][0]["priority"], "low")

    def test_flags_low_fuel(self):
        self.telemetry["fuelPercent"] = 15

        result = analyze("Should we pit?", self.telemetry)

        self.assertEqual(result["recommendations"][0]["priority"], "high")
        self.assertIn("Fuel is low", result["recommendations"][0]["text"])

    def test_rejects_non_numeric_telemetry(self):
        self.telemetry["rpm"] = True

        with self.assertRaises(ValueError):
            analyze("How is the car doing?", self.telemetry)


if __name__ == "__main__":
    unittest.main()
