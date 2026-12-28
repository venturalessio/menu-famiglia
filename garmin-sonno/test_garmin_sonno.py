import unittest
from datetime import date

import tempfile
from pathlib import Path

from garmin_sonno import componi, gia_mandato, leggi_stato, scrivi_stato

GIORNO = date(2026, 12, 24)
# Risposta inventata, con i nomi dei campi della libreria garminconnect 0.3.23
ESEMPIO = {
    "dailySleepDTO": {
        "sleepTimeSeconds": 23400, "deepSleepSeconds": 3600, "lightSleepSeconds": 14400,
        "remSleepSeconds": 5400, "awakeSleepSeconds": 900,
        "sleepStartTimestampGMT": 1798067700000,  # 23/12 23:15 UTC
        "sleepEndTimestampGMT": 1798092000000,    # 24/12 06:00 UTC
    },
    "restingHeartRate": 55,
}


class Prove(unittest.TestCase):
    def test_notte_completa(self):
        metriche = componi(ESEMPIO, GIORNO)["data"]["metrics"]
        notte = metriche[0]["data"][0]
        self.assertEqual(notte["totalSleep"], 6.5)
        self.assertEqual(notte["core"], 4.0)
        self.assertEqual(notte["sleepStart"], "2026-12-24T00:15:00+01:00")
        self.assertEqual(notte["sleepEnd"], "2026-12-24T07:00:00+01:00")
        self.assertEqual([m["name"] for m in metriche], ["sleep_analysis", "resting_heart_rate"])

    def test_notte_assente(self):
        for vuota in (None, {}, {"dailySleepDTO": {"sleepTimeSeconds": None}}):
            self.assertIsNone(componi(vuota, GIORNO))

    def test_reinvio(self):
        stato = {"2026-12-24": {"impronta": "a", "ora": 7}}
        self.assertTrue(gia_mandato(stato, GIORNO, "a"))
        self.assertFalse(gia_mandato(stato, GIORNO, "b"))
        stato["2026-12-24"]["ora"] = 5
        self.assertFalse(gia_mandato(stato, GIORNO, "a"))

    def test_stato_rovinato_o_assente(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "stato.json"
            self.assertEqual(leggi_stato(f), {})
            for rovinato in ("", '{"2026-12-24": {"impronta"', "[]"):
                f.write_text(rovinato)
                self.assertEqual(leggi_stato(f), {})

    def test_stato_scrittura_completa(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "stato.json"
            stato = {f"2026-12-{g:02d}": {"impronta": "x", "ora": 7} for g in range(1, 21)}
            scrivi_stato(stato, f)
            letto = leggi_stato(f)
            self.assertEqual(len(letto), 14)
            self.assertIn("2026-12-20", letto)
            self.assertFalse((Path(d) / "stato.json.tmp").exists())


if __name__ == "__main__":
    unittest.main()
