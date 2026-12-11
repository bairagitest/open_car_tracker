#!/usr/bin/env python3
"""
Dry-run verification script for OpenCarTrack offline SQLite assets.

Verifies:
  1. Exact schema and spatial index existence in india_villages.db and tolls.db.
  2. Nearest-village bounding-box + Haversine lookup accuracy and < 5 ms latency across Odisha.
  3. Toll plaza 150m geofence matching (inside vs outside radius) for Pipili, Manguli, Panikoili.
  4. Real GeoNames TSV and NHAI CSV/JSON ingestion pipelines in an isolated temp directory.
"""

from __future__ import annotations

import math
import sqlite3
import tempfile
import time
from pathlib import Path

from build_offline_dbs import (
    build_tolls_db,
    build_villages_db,
    iter_geonames_villages,
    load_tolls_file,
)

EARTH_RADIUS_M = 6_371_000.0


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Return great-circle distance in meters between two WGS84 points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * EARTH_RADIUS_M * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def find_nearest_village(
    conn: sqlite3.Connection, lat: float, lng: float
) -> tuple[dict[str, object], float, float]:
    """
    Resolve nearest village using indexed lat/lng bounding box + Haversine.
    Returns (village_row_dict, distance_m, elapsed_ms).
    """
    t0 = time.perf_counter()
    cos_lat = max(math.cos(math.radians(lat)), 0.1)

    for radius_km in (15.0, 50.0, 150.0, 500.0):
        d_lat = radius_km / 111.0
        d_lng = radius_km / (111.0 * cos_lat)
        rows = conn.execute(
            """
            SELECT id, name, block, district, state, lat, lng, population
            FROM villages
            WHERE lat BETWEEN ? AND ?
              AND lng BETWEEN ? AND ?
            """,
            (lat - d_lat, lat + d_lat, lng - d_lng, lng + d_lng),
        ).fetchall()
        if rows:
            best_row = None
            best_dist = float("inf")
            for r in rows:
                dist = haversine_m(lat, lng, r[5], r[6])
                if dist < best_dist:
                    best_dist = dist
                    best_row = r
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            assert best_row is not None
            return (
                {
                    "id": best_row[0],
                    "name": best_row[1],
                    "block": best_row[2],
                    "district": best_row[3],
                    "state": best_row[4],
                    "lat": best_row[5],
                    "lng": best_row[6],
                    "population": best_row[7],
                },
                best_dist,
                elapsed_ms,
            )

    raise RuntimeError(f"No village found near ({lat}, {lng})")


def match_toll_geofence(
    conn: sqlite3.Connection, lat: float, lng: float
) -> tuple[dict[str, object] | None, float | None, float]:
    """
    Find any toll plaza whose geofence radius_m contains (lat, lng).
    Returns (toll_dict_or_None, distance_m_or_None, elapsed_ms).
    """
    t0 = time.perf_counter()
    # 0.01 deg is ~1.11 km, safely covers any 150m-500m toll geofence
    d_lat = 0.01
    d_lng = 0.01 / max(math.cos(math.radians(lat)), 0.1)

    rows = conn.execute(
        """
        SELECT plaza_id, name, highway, state, lat, lng, radius_m, single_fee, return_fee
        FROM tolls
        WHERE lat BETWEEN ? AND ?
          AND lng BETWEEN ? AND ?
        """,
        (lat - d_lat, lat + d_lat, lng - d_lng, lng + d_lng),
    ).fetchall()

    matched: dict[str, object] | None = None
    best_dist: float | None = None
    for r in rows:
        dist = haversine_m(lat, lng, r[4], r[5])
        if dist <= r[6] and (best_dist is None or dist < best_dist):
            best_dist = dist
            matched = {
                "plaza_id": r[0],
                "name": r[1],
                "highway": r[2],
                "state": r[3],
                "lat": r[4],
                "lng": r[5],
                "radius_m": r[6],
                "single_fee": r[7],
                "return_fee": r[8],
            }

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return matched, best_dist, elapsed_ms


def verify_schemas(villages_db: Path, tolls_db: Path) -> None:
    """Assert tables, columns, and spatial indexes match the Android contract."""
    v_conn = sqlite3.connect(f"file:{villages_db}?mode=ro", uri=True)
    try:
        cols = [r[1] for r in v_conn.execute("PRAGMA table_info(villages);").fetchall()]
        expected_v_cols = ["id", "name", "block", "district", "state", "lat", "lng", "population"]
        assert cols == expected_v_cols, f"villages columns mismatch: {cols} != {expected_v_cols}"

        indexes = [r[1] for r in v_conn.execute("PRAGMA index_list(villages);").fetchall()]
        assert "idx_villages_lat_lng" in indexes, f"Missing idx_villages_lat_lng in {indexes}"

        plan = " ".join(
            str(r[3])
            for r in v_conn.execute(
                "EXPLAIN QUERY PLAN SELECT * FROM villages WHERE lat BETWEEN 20.1 AND 20.4 AND lng BETWEEN 85.7 AND 85.9;"
            ).fetchall()
        )
        assert "idx_villages_lat_lng" in plan, f"Query plan did not use spatial index: {plan}"

        v_count = v_conn.execute("SELECT COUNT(*) FROM villages;").fetchone()[0]
        assert v_count > 0, "villages table is empty"
        print(f"[OK] india_villages.db schema verified ({v_count} rows, index plan: {plan})")
    finally:
        v_conn.close()

    t_conn = sqlite3.connect(f"file:{tolls_db}?mode=ro", uri=True)
    try:
        cols = [r[1] for r in t_conn.execute("PRAGMA table_info(tolls);").fetchall()]
        expected_t_cols = [
            "plaza_id",
            "name",
            "highway",
            "state",
            "lat",
            "lng",
            "radius_m",
            "single_fee",
            "return_fee",
        ]
        assert cols == expected_t_cols, f"tolls columns mismatch: {cols} != {expected_t_cols}"

        indexes = [r[1] for r in t_conn.execute("PRAGMA index_list(tolls);").fetchall()]
        assert "idx_tolls_lat_lng" in indexes, f"Missing idx_tolls_lat_lng in {indexes}"

        t_count = t_conn.execute("SELECT COUNT(*) FROM tolls;").fetchone()[0]
        assert t_count > 0, "tolls table is empty"
        print(f"[OK] tolls.db schema verified ({t_count} rows)")
    finally:
        t_conn.close()


def verify_odisha_lookups(villages_db: Path, tolls_db: Path) -> None:
    """Verify Odisha nearest-village lookups (< 5 ms) and toll geofence matching."""
    v_conn = sqlite3.connect(f"file:{villages_db}?mode=ro", uri=True)
    t_conn = sqlite3.connect(f"file:{tolls_db}?mode=ro", uri=True)

    try:
        # Warm up SQLite page cache once
        find_nearest_village(v_conn, 20.2961, 85.8245)
        match_toll_geofence(t_conn, 20.1365, 85.8390)

        village_probes = [
            ("Bhubaneswar probe", 20.2980, 85.8210, "Bhubaneswar", "Khordha"),
            ("Pipili probe", 20.1130, 85.8340, "Pipili", "Puri"),
            ("Cuttack probe", 20.4640, 85.8815, "Cuttack", "Cuttack"),
            ("Manguli probe", 20.5330, 85.9455, "Manguli", "Cuttack"),
            ("Puri probe", 19.8140, 85.8300, "Puri", "Puri"),
            ("Konark probe", 19.8880, 86.0950, "Konark", "Puri"),
            ("Rourkela probe", 22.2610, 84.8540, "Rourkela", "Sundargarh"),
        ]

        for label, lat, lng, expected_name, expected_district in village_probes:
            times: list[float] = []
            res = None
            dist = 0.0
            for _ in range(25):
                res, dist, elapsed_ms = find_nearest_village(v_conn, lat, lng)
                times.append(elapsed_ms)
            avg_ms = sum(times) / len(times)
            assert res is not None
            assert res["name"] == expected_name, f"{label}: got {res['name']}, expected {expected_name}"
            assert res["district"] == expected_district, (
                f"{label}: got district {res['district']}, expected {expected_district}"
            )
            assert avg_ms < 5.0, f"{label}: avg lookup {avg_ms:.3f} ms exceeded 5 ms threshold"
            print(
                f"[OK] {label}: {res['name']}, {res['district']} ({dist:.0f}m away, avg {avg_ms:.3f} ms)"
            )

        # Toll geofence probes (inside 150m vs outside 150m)
        toll_probes = [
            ("Pipili Toll inside (~59m)", 20.1370, 85.8392, "OD_NH316_PIPILI", 55.0, 85.0),
            ("Pipili Toll outside (~500m)", 20.1410, 85.8390, None, None, None),
            ("Manguli Toll inside (~39m)", 20.5388, 85.9480, "OD_NH16_MANGULI", 95.0, 145.0),
            ("Panikoili Toll inside (~24m)", 20.9280, 86.2240, "OD_NH16_PANIKOILI", 85.0, 130.0),
            ("Gangapada Toll inside (~49m)", 20.2287, 85.7026, "OD_NH16_GANGAPADA", 60.0, 90.0),
        ]

        for label, lat, lng, expected_id, exp_single, exp_return in toll_probes:
            matched, dist_m, elapsed_ms = match_toll_geofence(t_conn, lat, lng)
            if expected_id is None:
                assert matched is None, f"{label}: unexpectedly matched {matched}"
                print(f"[OK] {label}: no toll matched ({elapsed_ms:.3f} ms)")
            else:
                assert matched is not None, f"{label}: expected {expected_id}, got None"
                assert matched["plaza_id"] == expected_id, f"{label}: got {matched['plaza_id']}"
                assert matched["single_fee"] == exp_single
                assert matched["return_fee"] == exp_return
                assert dist_m is not None and dist_m <= 150.0
                return_delta = float(matched["return_fee"]) - float(matched["single_fee"])
                print(
                    f"[OK] {label}: {matched['name']} ({dist_m:.1f}m <= {matched['radius_m']}m, "
                    f"single=₹{matched['single_fee']}, 24h-return-delta=₹{return_delta:.1f}, {elapsed_ms:.3f} ms)"
                )
    finally:
        v_conn.close()
        t_conn.close()


def verify_external_ingestion() -> None:
    """Smoke-test GeoNames TSV and NHAI CSV/JSON ingestion paths."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)

        sample_tsv = tmp_dir / "IN.txt"
        sample_tsv.write_text(
            "1275817\tBhubaneswar\tBhubaneswar\tBhubaneshwar\t20.2961\t85.8245\tP\tPPLA\tIN\t\t21\t385\t\t\t885363\t45\t\tAsia/Kolkata\t2024-01-01\n"
            "1261481\tCuttack\tCuttack\tKatak\t20.4625\t85.8830\tP\tPPLA2\tIN\t\t21\t381\t\t\t610189\t36\t\tAsia/Kolkata\t2024-01-01\n"
            "9999999\tMahanadi River\tMahanadi River\t\t20.4700\t85.8800\tH\tSTM\tIN\t\t21\t381\t\t\t0\t\t\tAsia/Kolkata\t2024-01-01\n",
            encoding="utf-8",
        )
        v_rows = list(iter_geonames_villages(sample_tsv))
        assert len(v_rows) == 2, f"Expected 2 populated places (ignoring H/STM), got {len(v_rows)}"
        assert v_rows[0][4] == "Odisha", f"Expected state Odisha from admin1=21, got {v_rows[0][4]}"

        v_db = tmp_dir / "villages_test.db"
        assert build_villages_db(v_db, v_rows) == 2

        sample_csv = tmp_dir / "tolls.csv"
        sample_csv.write_text(
            "plaza_id,name,highway,state,lat,lng,radius_m,single_fee,return_fee\n"
            "OD_NH316_PIPILI,Pipili Toll Plaza,NH-316,Odisha,20.1365,85.8390,150,55,85\n",
            encoding="utf-8",
        )
        t_rows_csv = load_tolls_file(sample_csv)
        assert len(t_rows_csv) == 1 and t_rows_csv[0][0] == "OD_NH316_PIPILI"

        sample_json = tmp_dir / "tolls.json"
        sample_json.write_text(
            '{"tolls":[{"plaza_id":"OD_NH16_MANGULI","name":"Manguli Toll Plaza","highway":"NH-16","state":"Odisha","lat":20.5385,"lng":85.9482,"radius_m":150,"single_fee":95,"return_fee":145}]}',
            encoding="utf-8",
        )
        t_rows_json = load_tolls_file(sample_json)
        assert len(t_rows_json) == 1 and t_rows_json[0][0] == "OD_NH16_MANGULI"

        t_db = tmp_dir / "tolls_test.db"
        assert build_tolls_db(t_db, t_rows_json) == 1
        print("[OK] GeoNames TSV + NHAI CSV/JSON ingestion verified")


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    assets_dir = repo_root / "android-app" / "app" / "src" / "main" / "assets"
    villages_db = assets_dir / "india_villages.db"
    tolls_db = assets_dir / "tolls.db"

    assert villages_db.exists(), f"Missing {villages_db}"
    assert tolls_db.exists(), f"Missing {tolls_db}"

    verify_schemas(villages_db, tolls_db)
    verify_odisha_lookups(villages_db, tolls_db)
    verify_external_ingestion()
    print("ALL DRY-RUN CHECKS PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
