#!/usr/bin/env python3
"""
Export the Odisha corridor fixtures (cities + toll plazas) from the offline DBs
to JSON. Used by the dashboard seed script and by the debug mock-trip simulator.

  python3 scripts/export_odisha_fixtures.py
Writes web-dashboard/scripts/odisha_fixtures.json
"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VILLAGES_DB = ROOT / "android-app/app/src/main/assets/india_villages.db"
TOLLS_DB = ROOT / "android-app/app/src/main/assets/tolls.db"
OUT = ROOT / "web-dashboard/scripts/odisha_fixtures.json"

# Target corridor cities -> name as stored in india_villages.db.
# "Bolangir" is stored as "Balangir" and "Sonpur" as "Sonepur" in GeoNames.
CITIES = [
    ("Boudh", "Boudh"),
    ("Cuttack", "Cuttack"),
    ("Sambalpur", "Sambalpur"),
    ("Burla", "Burla"),
    ("Jharsuguda", "Jharsuguda"),
    ("Bolangir", "Balangir"),
    ("Bhubaneswar", "Bhubaneswar"),
    ("Puri", "Puri"),
    ("Sonepur", "Sonepur"),
]


def main() -> None:
    v = sqlite3.connect(VILLAGES_DB)
    cities = []
    for display, db_name in CITIES:
        row = v.execute(
            "SELECT name, district, lat, lng FROM villages WHERE name = ? ORDER BY population DESC LIMIT 1",
            (db_name,),
        ).fetchone()
        if row is None:
            raise SystemExit(f"city not found in villages DB: {db_name}")
        cities.append({"name": display, "district": row[1], "lat": row[2], "lng": row[3]})

    t = sqlite3.connect(TOLLS_DB)
    plazas = [
        {
            "plaza_id": r[0],
            "name": r[1],
            "highway": r[2],
            "lat": r[3],
            "lng": r[4],
            "radius_m": r[5],
            "single_fee": r[6],
            "return_fee": r[7],
        }
        for r in t.execute(
            "SELECT plaza_id, name, highway, lat, lng, radius_m, single_fee, return_fee FROM tolls ORDER BY name"
        )
    ]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"cities": cities, "plazas": plazas}, indent=2) + "\n")
    print(f"wrote {OUT} ({len(cities)} cities, {len(plazas)} plazas)")


if __name__ == "__main__":
    main()
