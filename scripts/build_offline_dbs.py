#!/usr/bin/env python3
"""
Build offline spatial SQLite databases for OpenCarTrack:
  1. india_villages.db -> villages(id, name, block, district, state, lat, lng, population)
  2. tolls.db          -> tolls(plaza_id, name, highway, state, lat, lng, radius_m, single_fee, return_fee)

Supports:
  - Zero-argument offline execution using the rich built-in Odisha + India seed dataset.
  - Real GeoNames India TSV ingestion (`--geonames IN.txt` or `IN.zip`).
  - Real NHAI toll plaza CSV/JSON/GeoJSON ingestion (`--tolls path/to/tolls.csv|json`).
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import sqlite3
import zipfile
from pathlib import Path
from typing import Any, Iterable, Iterator

DEFAULT_RADIUS_M = 150

# GeoNames India admin1 FIPS code -> State/UT name mapping
INDIA_ADMIN1_STATES: dict[str, str] = {
    "01": "Andaman and Nicobar Islands",
    "02": "Andhra Pradesh",
    "03": "Assam",
    "05": "Chandigarh",
    "06": "Dadra and Nagar Haveli",
    "07": "Delhi",
    "09": "Gujarat",
    "10": "Haryana",
    "11": "Himachal Pradesh",
    "12": "Jammu and Kashmir",
    "13": "Kerala",
    "14": "Lakshadweep",
    "16": "Maharashtra",
    "17": "Manipur",
    "18": "Meghalaya",
    "19": "Karnataka",
    "20": "Nagaland",
    "21": "Odisha",
    "22": "Puducherry",
    "23": "Punjab",
    "24": "Rajasthan",
    "25": "Tamil Nadu",
    "26": "Tripura",
    "28": "West Bengal",
    "29": "Sikkim",
    "30": "Arunachal Pradesh",
    "31": "Mizoram",
    "32": "Daman and Diu",
    "33": "Goa",
    "34": "Bihar",
    "35": "Madhya Pradesh",
    "36": "Uttar Pradesh",
    "37": "Chhattisgarh",
    "38": "Jharkhand",
    "39": "Uttarakhand",
    "40": "Telangana",
    "41": "Ladakh",
}

# Built-in offline seed villages/towns: (id, name, block, district, state, lat, lng, population)
SEED_VILLAGES: list[tuple[int, str, str, str, str, float, float, int]] = [
    # Bhubaneswar & Khordha
    (1001, "Bhubaneswar", "Bhubaneswar", "Khordha", "Odisha", 20.2961, 85.8245, 885363),
    (1002, "Patia", "Bhubaneswar", "Khordha", "Odisha", 20.3533, 85.8266, 65000),
    (1003, "Khandagiri", "Bhubaneswar", "Khordha", "Odisha", 20.2569, 85.7792, 48000),
    (1004, "Tamando", "Bhubaneswar", "Khordha", "Odisha", 20.2286, 85.7366, 18500),
    (1005, "Hanspal", "Bhubaneswar", "Khordha", "Odisha", 20.3237, 85.8855, 24000),
    (1006, "Uttara", "Bhubaneswar", "Khordha", "Odisha", 20.1932, 85.8473, 15200),
    (1007, "Chandaka", "Bhubaneswar", "Khordha", "Odisha", 20.3578, 85.7595, 11400),
    (1008, "Balianta", "Balianta", "Khordha", "Odisha", 20.2568, 85.9182, 16800),
    (1009, "Balipatna", "Balipatna", "Khordha", "Odisha", 20.2007, 85.9597, 14500),
    (1010, "Jatni", "Jatni", "Khordha", "Odisha", 20.1610, 85.7069, 63697),
    (1011, "Khordha", "Khordha", "Khordha", "Odisha", 20.1822, 85.6164, 46205),
    (1012, "Gangapada", "Jatni", "Khordha", "Odisha", 20.2295, 85.7038, 9200),
    (1013, "Jankia", "Khordha", "Khordha", "Odisha", 19.9942, 85.5150, 12100),
    (1014, "Tangi", "Tangi", "Khordha", "Odisha", 19.9211, 85.3908, 17300),
    (1015, "Banpur", "Banpur", "Khordha", "Odisha", 19.7812, 85.1743, 17278),
    (1016, "Balugaon", "Chilika", "Khordha", "Odisha", 19.7491, 85.2078, 17645),
    (1017, "Barkul", "Chilika", "Khordha", "Odisha", 19.6710, 85.1620, 6500),
    (1018, "Begunia", "Begunia", "Khordha", "Odisha", 20.1972, 85.4519, 13800),
    (1019, "Bolagarh", "Bolagarh", "Khordha", "Odisha", 20.1670, 85.2840, 11900),
    # Puri District
    (1101, "Pipili", "Pipili", "Puri", "Odisha", 20.1112, 85.8333, 17623),
    (1102, "Dandamukundapur", "Pipili", "Puri", "Odisha", 20.0920, 85.8280, 6200),
    (1103, "Sakhigopal", "Satyabadi", "Puri", "Odisha", 19.9565, 85.8247, 19400),
    (1104, "Chandanpur", "Puri", "Puri", "Odisha", 19.8950, 85.8242, 12800),
    (1105, "Puri", "Puri", "Puri", "Odisha", 19.8135, 85.8312, 200564),
    (1106, "Konark", "Gop", "Puri", "Odisha", 19.8876, 86.0945, 16779),
    (1107, "Gop", "Gop", "Puri", "Odisha", 19.9838, 86.0173, 14200),
    (1108, "Nimapada", "Nimapada", "Puri", "Odisha", 20.0566, 86.0080, 19289),
    (1109, "Kakatpur", "Kakatpur", "Puri", "Odisha", 20.0089, 86.1782, 15100),
    (1110, "Delang", "Delang", "Puri", "Odisha", 20.0725, 85.7556, 13400),
    (1111, "Balighai", "Puri", "Puri", "Odisha", 19.8398, 85.9405, 5800),
    (1112, "Brahmagiri", "Brahmagiri", "Puri", "Odisha", 19.7916, 85.6471, 12600),
    # Cuttack, Jajpur, Jagatsinghpur & Kendrapara
    (1201, "Cuttack", "Cuttack Sadar", "Cuttack", "Odisha", 20.4625, 85.8830, 610189),
    (1202, "Phulnakhara", "Cuttack Sadar", "Cuttack", "Odisha", 20.3712, 85.8939, 14900),
    (1203, "Manguli", "Tangi-Choudwar", "Cuttack", "Odisha", 20.5318, 85.9447, 13200),
    (1204, "Choudwar", "Tangi-Choudwar", "Cuttack", "Odisha", 20.5177, 85.9088, 52999),
    (1205, "Tangi Cuttack", "Tangi-Choudwar", "Cuttack", "Odisha", 20.5734, 85.9953, 16500),
    (1206, "Athagarh", "Athagarh", "Cuttack", "Odisha", 20.5171, 85.6249, 17304),
    (1207, "Banki", "Banki", "Cuttack", "Odisha", 20.3775, 85.5335, 17521),
    (1208, "Salipur", "Salipur", "Cuttack", "Odisha", 20.4833, 86.1167, 18900),
    (1209, "Jagatpur", "Tangi-Choudwar", "Cuttack", "Odisha", 20.4882, 85.9258, 28000),
    (1210, "Chandikhole", "Badachana", "Jajpur", "Odisha", 20.7011, 86.1228, 22500),
    (1211, "Panikoili", "Korai", "Jajpur", "Odisha", 20.9225, 86.2256, 15400),
    (1212, "Jajpur Road", "Vyasanagar", "Jajpur", "Odisha", 20.9462, 86.1277, 48911),
    (1213, "Jajpur Town", "Jajpur", "Jajpur", "Odisha", 20.8484, 86.3377, 37458),
    (1214, "Jagatsinghpur", "Jagatsinghpur", "Jagatsinghpur", "Odisha", 20.2547, 86.1711, 33631),
    (1215, "Paradip", "Kujang", "Jagatsinghpur", "Odisha", 20.3166, 86.6114, 68585),
    (1216, "Kendrapara", "Kendrapara", "Kendrapara", "Odisha", 20.5008, 86.4167, 47006),
    (1217, "Pattamundai", "Pattamundai", "Kendrapara", "Odisha", 20.5744, 86.5718, 36528),
    # Northern & Coastal Odisha
    (1301, "Bhadrak", "Bhadrak", "Bhadrak", "Odisha", 21.0574, 86.4963, 121338),
    (1302, "Dhamnagar", "Dhamnagar", "Bhadrak", "Odisha", 20.9167, 86.4500, 22923),
    (1303, "Soro", "Soro", "Balasore", "Odisha", 21.2882, 86.6911, 32531),
    (1304, "Balasore", "Balasore", "Balasore", "Odisha", 21.4934, 86.9135, 144373),
    (1305, "Remuna", "Remuna", "Balasore", "Odisha", 21.5297, 86.8726, 33282),
    (1306, "Jaleswar", "Jaleswar", "Balasore", "Odisha", 21.8108, 87.2143, 25747),
    (1307, "Baripada", "Baripada", "Mayurbhanj", "Odisha", 21.9317, 86.7279, 116849),
    (1308, "Rairangpur", "Rairangpur", "Mayurbhanj", "Odisha", 22.2667, 86.1667, 25516),
    (1309, "Keonjhar", "Keonjhar", "Kendujhar", "Odisha", 21.6289, 85.5817, 60590),
    (1310, "Anandapur", "Anandapur", "Kendujhar", "Odisha", 21.2133, 86.1197, 39585),
    (1311, "Barbil", "Joda", "Kendujhar", "Odisha", 22.1167, 85.4000, 66540),
    # Central & Western Odisha
    (1401, "Dhenkanal", "Dhenkanal", "Dhenkanal", "Odisha", 20.6505, 85.5964, 67414),
    (1402, "Kamakhyanagar", "Kamakhyanagar", "Dhenkanal", "Odisha", 20.9333, 85.5500, 16815),
    (1403, "Angul", "Angul", "Angul", "Odisha", 20.8444, 85.1511, 43795),
    (1404, "Banarpal", "Banarpal", "Angul", "Odisha", 20.8555, 85.1972, 16100),
    (1405, "Talcher", "Talcher", "Angul", "Odisha", 20.9502, 85.2165, 40841),
    (1406, "Sambalpur", "Sambalpur", "Sambalpur", "Odisha", 21.4669, 83.9812, 189366),
    (1407, "Burla", "Sambalpur", "Sambalpur", "Odisha", 21.5034, 83.8686, 46698),
    (1408, "Hirakud", "Sambalpur", "Sambalpur", "Odisha", 21.5276, 83.8680, 30207),
    (1409, "Rourkela", "Rourkela", "Sundargarh", "Odisha", 22.2604, 84.8536, 552970),
    (1410, "Rajgangpur", "Rajgangpur", "Sundargarh", "Odisha", 22.1897, 84.5813, 51362),
    (1411, "Sundargarh", "Sundargarh", "Sundargarh", "Odisha", 22.1167, 84.0306, 45036),
    (1412, "Jharsuguda", "Jharsuguda", "Jharsuguda", "Odisha", 21.8554, 84.0062, 97730),
    (1413, "Bargarh", "Bargarh", "Bargarh", "Odisha", 21.3352, 83.6186, 80625),
    (1414, "Balangir", "Balangir", "Balangir", "Odisha", 20.7011, 83.4846, 98238),
    (1415, "Titilagarh", "Titilagarh", "Balangir", "Odisha", 20.2833, 83.1500, 31258),
    (1416, "Bhawanipatna", "Bhawanipatna", "Kalahandi", "Odisha", 19.9073, 83.1645, 69045),
    (1417, "Phulbani", "Phulbani", "Kandhamal", "Odisha", 20.4719, 84.2347, 37371),
    (1418, "Boudh", "Boudh", "Boudh", "Odisha", 20.8364, 84.3243, 20424),
    (1419, "Sonepur", "Sonepur", "Subarnapur", "Odisha", 20.8333, 83.9167, 20770),
    (1420, "Nayagarh", "Nayagarh", "Nayagarh", "Odisha", 20.1288, 85.0985, 17030),
    (1421, "Deogarh", "Deogarh", "Deogarh", "Odisha", 21.5387, 84.7336, 22190),
    # Southern Odisha
    (1501, "Berhampur", "Berhampur", "Ganjam", "Odisha", 19.3150, 84.7941, 356598),
    (1502, "Chatrapur", "Chatrapur", "Ganjam", "Odisha", 19.3547, 84.9852, 22027),
    (1503, "Gopalpur", "Rangeilunda", "Ganjam", "Odisha", 19.2584, 84.9045, 7221),
    (1504, "Rambha", "Ganjam", "Ganjam", "Odisha", 19.5150, 85.0956, 12111),
    (1505, "Bhanjanagar", "Bhanjanagar", "Ganjam", "Odisha", 19.9333, 84.5833, 20482),
    (1506, "Aska", "Aska", "Ganjam", "Odisha", 19.6119, 84.6606, 21428),
    (1507, "Girisola", "Chikiti", "Ganjam", "Odisha", 19.1235, 84.6660, 8400),
    (1508, "Paralakhemundi", "Paralakhemundi", "Gajapati", "Odisha", 18.7847, 84.0933, 46278),
    (1509, "Rayagada", "Rayagada", "Rayagada", "Odisha", 19.1712, 83.4163, 71208),
    (1510, "Gunupur", "Gunupur", "Rayagada", "Odisha", 19.0833, 83.8167, 25178),
    (1511, "Koraput", "Koraput", "Koraput", "Odisha", 18.8135, 82.7123, 47468),
    (1512, "Jeypore", "Jeypore", "Koraput", "Odisha", 18.8563, 82.5716, 84830),
    (1513, "Sunabeda", "Semiliguda", "Koraput", "Odisha", 18.7042, 82.8529, 50394),
    (1514, "Nabarangpur", "Nabarangpur", "Nabarangpur", "Odisha", 19.2311, 82.5489, 29960),
    (1515, "Malkangiri", "Malkangiri", "Malkangiri", "Odisha", 18.3476, 81.8837, 31007),
    (1516, "Nuapada", "Nuapada", "Nuapada", "Odisha", 20.8065, 82.5366, 17200),
    # Neighboring corridors & Major India Cities
    (2001, "Ichchapuram", "Ichchapuram", "Srikakulam", "Andhra Pradesh", 19.1128, 84.6870, 36493),
    (2002, "Srikakulam", "Srikakulam", "Srikakulam", "Andhra Pradesh", 18.2949, 83.8938, 146988),
    (2003, "Visakhapatnam", "Visakhapatnam", "Visakhapatnam", "Andhra Pradesh", 17.6868, 83.2185, 2035922),
    (2004, "Kharagpur", "Kharagpur", "Paschim Medinipur", "West Bengal", 22.3460, 87.2320, 293719),
    (2005, "Kolkata", "Kolkata", "Kolkata", "West Bengal", 22.5726, 88.3639, 4496694),
    (2006, "Raipur", "Raipur", "Raipur", "Chhattisgarh", 21.2514, 81.6296, 1010087),
    (2007, "Ranchi", "Ranchi", "Ranchi", "Jharkhand", 23.3441, 85.3096, 1073427),
    (2008, "Jamshedpur", "Golmuri", "East Singhbhum", "Jharkhand", 22.8046, 86.2029, 1339438),
    (2009, "New Delhi", "New Delhi", "New Delhi", "Delhi", 28.6139, 77.2090, 16787941),
    (2010, "Mumbai", "Mumbai", "Mumbai", "Maharashtra", 19.0760, 72.8777, 12442373),
    (2011, "Bengaluru", "Bengaluru", "Bengaluru Urban", "Karnataka", 12.9716, 77.5946, 8443675),
    (2012, "Hyderabad", "Hyderabad", "Hyderabad", "Telangana", 17.3850, 78.4867, 6809970),
    (2013, "Chennai", "Chennai", "Chennai", "Tamil Nadu", 13.0827, 80.2707, 4646732),
]

# Built-in offline seed toll plazas:
# (plaza_id, name, highway, state, lat, lng, radius_m, single_fee, return_fee)
SEED_TOLLS: list[tuple[str, str, str, str, float, float, int, float, float]] = [
    ("OD_NH316_PIPILI", "Pipili Toll Plaza", "NH-316", "Odisha", 20.1365, 85.8390, 150, 55.0, 85.0),
    ("OD_NH16_MANGULI", "Manguli Toll Plaza", "NH-16", "Odisha", 20.5385, 85.9482, 150, 95.0, 145.0),
    ("OD_NH16_PANIKOILI", "Panikoili Toll Plaza", "NH-16", "Odisha", 20.9278, 86.2241, 150, 85.0, 130.0),
    ("OD_NH16_GANGAPADA", "Gangapada (Pitapalli) Toll Plaza", "NH-16", "Odisha", 20.2283, 85.7024, 150, 60.0, 90.0),
    ("OD_NH16_GURUJANGA", "Gurujanga Toll Plaza", "NH-16", "Odisha", 19.6312, 85.1345, 150, 75.0, 115.0),
    ("OD_NH16_GIRISOLA", "Girisola Toll Plaza", "NH-16", "Odisha", 19.1245, 84.6708, 150, 70.0, 105.0),
    ("OD_NH16_SERGARH", "Sergarh Toll Plaza", "NH-16", "Odisha", 21.4514, 86.8375, 150, 80.0, 120.0),
    ("OD_NH16_LAXMANNATH", "Laxmannath Toll Plaza", "NH-16", "Odisha", 21.7975, 87.2110, 150, 65.0, 100.0),
    ("OD_NH55_BANARPAL", "Banarpal (Kandasar) Toll Plaza", "NH-55", "Odisha", 20.8589, 85.1950, 150, 65.0, 95.0),
    ("OD_NH53_GODBAGA", "Godbhaga (Baraipali) Toll Plaza", "NH-53", "Odisha", 21.4192, 83.8615, 150, 75.0, 115.0),
    ("OD_NH143_ROURKELA", "Kuarmunda (Rourkela) Toll Plaza", "NH-143", "Odisha", 22.2974, 84.7165, 150, 60.0, 90.0),
    ("OD_NH20_HASANPUR", "Hasanpur (Keonjhar) Toll Plaza", "NH-20", "Odisha", 21.3845, 86.1032, 150, 55.0, 85.0),
    ("OD_NH57_BOLAGARH", "Bolagarh (Khordha) Toll Plaza", "NH-57", "Odisha", 20.1632, 85.2914, 150, 50.0, 75.0),
    ("OD_NH316_BALIGHAI", "Balighai (Puri-Konark) Toll Plaza", "NH-316", "Odisha", 19.8390, 85.9412, 150, 45.0, 70.0),
    ("WB_NH16_RAMPURA", "Rampura (Debra) Toll Plaza", "NH-16", "West Bengal", 22.3936, 87.5528, 150, 95.0, 140.0),
    ("AP_NH16_MADAPAM", "Madapam Toll Plaza", "NH-16", "Andhra Pradesh", 18.3522, 83.9980, 150, 80.0, 120.0),
    ("JH_NH18_BAHARAGORA", "Baharagora Toll Plaza", "NH-18", "Jharkhand", 22.2756, 86.7219, 150, 70.0, 105.0),
    ("CG_NH53_MANDIRHASAUD", "Mandir Hasaud Toll Plaza", "NH-53", "Chhattisgarh", 21.2248, 81.8054, 150, 65.0, 95.0),
]


def load_admin_codes(path: Path | None) -> dict[str, str]:
    """Load GeoNames admin1CodesASCII.txt or admin2Codes.txt mapping code -> name."""
    mapping: dict[str, str] = {}
    if not path or not path.exists():
        return mapping
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            parts = line.rstrip("\n").split("\t")
            if len(parts) >= 2:
                mapping[parts[0].strip()] = parts[1].strip()
    return mapping


def _open_geonames_text(path: Path) -> Iterator[str]:
    """Yield lines from IN.txt or an IN.zip archive containing IN.txt."""
    if path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path, "r") as zf:
            candidates = [n for n in zf.namelist() if n.endswith(".txt") and "readme" not in n.lower()]
            if not candidates:
                raise ValueError(f"No .txt data file found inside {path}")
            target = next((n for n in candidates if Path(n).name.upper() == "IN.TXT"), candidates[0])
            with zf.open(target, "r") as raw:
                for line in io.TextIOWrapper(raw, encoding="utf-8"):
                    yield line
    else:
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                yield line


def iter_geonames_villages(
    geonames_path: Path,
    min_population: int = 0,
    admin1_path: Path | None = None,
    admin2_path: Path | None = None,
) -> Iterator[tuple[int, str, str, str, str, float, float, int]]:
    """
    Parse GeoNames 19-column TSV (e.g. IN.txt):
      0: geonameid, 1: name, 2: asciiname, 3: alternatenames, 4: latitude, 5: longitude,
      6: feature class, 7: feature code, 8: country code, 9: cc2, 10: admin1 code,
      11: admin2 code, 12: admin3 code, 13: admin4 code, 14: population, ...
    """
    admin1_map = load_admin_codes(admin1_path)
    admin2_map = load_admin_codes(admin2_path)

    for line in _open_geonames_text(geonames_path):
        if not line.strip():
            continue
        cols = line.rstrip("\r\n").split("\t")
        if len(cols) < 15:
            continue
        feature_class = cols[6].strip()
        if feature_class != "P":  # Populated places (villages, towns, cities)
            continue

        try:
            geoname_id = int(cols[0])
            lat = float(cols[4])
            lng = float(cols[5])
            population = int(cols[14]) if cols[14].strip() else 0
        except ValueError:
            continue

        if population < min_population:
            continue

        name = (cols[2] or cols[1]).strip()
        if not name:
            continue

        admin1_code = cols[10].strip()
        admin2_code = cols[11].strip()
        admin3_code = cols[12].strip()

        state = admin1_map.get(f"IN.{admin1_code}") or INDIA_ADMIN1_STATES.get(admin1_code, admin1_code)
        district = admin2_map.get(f"IN.{admin1_code}.{admin2_code}", admin2_code)
        block = admin3_code or district

        yield (geoname_id, name, block, district, state, lat, lng, population)


def _pick(row: dict[str, Any], *keys: str, default: Any = None) -> Any:
    for k in keys:
        if k in row and row[k] not in (None, ""):
            return row[k]
    return default


def _normalize_toll_record(
    raw: dict[str, Any], index: int
) -> tuple[str, str, str, str, float, float, int, float, float]:
    """Normalize a JSON/CSV/GeoJSON toll record to the tolls table tuple."""
    props = raw.get("properties", raw) if isinstance(raw, dict) else {}
    geom = raw.get("geometry") if isinstance(raw, dict) else None

    lat_val = _pick(props, "lat", "latitude", "y")
    lng_val = _pick(props, "lng", "lon", "longitude", "x")
    if (lat_val is None or lng_val is None) and isinstance(geom, dict):
        coords = geom.get("coordinates")
        if isinstance(coords, (list, tuple)) and len(coords) >= 2:
            lng_val, lat_val = coords[0], coords[1]

    if lat_val is None or lng_val is None:
        raise ValueError(f"Toll record #{index} missing coordinates: {raw}")

    name = str(_pick(props, "name", "plaza_name", "toll_name", default=f"Toll Plaza {index}")).strip()
    plaza_id = str(_pick(props, "plaza_id", "id", "toll_id", default=f"TOLL_{index:04d}")).strip()
    highway = str(_pick(props, "highway", "nh", "route", default="")).strip()
    state = str(_pick(props, "state", "region", default="")).strip()
    radius_m = int(float(_pick(props, "radius_m", "radius", default=DEFAULT_RADIUS_M)))
    single_fee = float(_pick(props, "single_fee", "car_single", "single_journey", default=0.0))
    return_fee = float(_pick(props, "return_fee", "car_return", "return_journey", default=single_fee * 1.5))

    return (
        plaza_id,
        name,
        highway,
        state,
        float(lat_val),
        float(lng_val),
        radius_m,
        single_fee,
        return_fee,
    )


def load_tolls_file(tolls_path: Path) -> list[tuple[str, str, str, str, float, float, int, float, float]]:
    """Load NHAI toll nodes from JSON, GeoJSON, or CSV."""
    suffix = tolls_path.suffix.lower()
    records: list[dict[str, Any]] = []

    if suffix in {".json", ".geojson"}:
        payload = json.loads(tolls_path.read_text(encoding="utf-8"))
        if isinstance(payload, list):
            records = payload
        elif isinstance(payload, dict):
            if "features" in payload and isinstance(payload["features"], list):
                records = payload["features"]
            elif "tolls" in payload and isinstance(payload["tolls"], list):
                records = payload["tolls"]
            else:
                raise ValueError(f"Unsupported JSON toll structure in {tolls_path}")
    elif suffix == ".csv":
        with tolls_path.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            records = [{k.strip(): v for k, v in row.items() if k is not None} for row in reader]
    else:
        raise ValueError(f"Unsupported tolls file extension '{suffix}'; expected .csv, .json, or .geojson")

    return [_normalize_toll_record(rec, idx) for idx, rec in enumerate(records, start=1)]


def build_villages_db(
    out_path: Path,
    rows: Iterable[tuple[int, str, str, str, str, float, float, int]],
    batch_size: int = 10000,
) -> int:
    """Create indexed india_villages.db atomically and return inserted row count."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f".{out_path.name}.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    conn = sqlite3.connect(tmp_path)
    try:
        conn.execute("PRAGMA journal_mode = OFF;")
        conn.execute("PRAGMA synchronous = OFF;")
        conn.execute(
            """
            CREATE TABLE villages (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                block TEXT,
                district TEXT,
                state TEXT,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                population INTEGER DEFAULT 0
            );
            """
        )

        insert_sql = """
            INSERT OR REPLACE INTO villages (id, name, block, district, state, lat, lng, population)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?);
        """
        count = 0
        batch: list[tuple[int, str, str, str, str, float, float, int]] = []
        for row in rows:
            batch.append(row)
            if len(batch) >= batch_size:
                conn.executemany(insert_sql, batch)
                count += len(batch)
                batch.clear()
        if batch:
            conn.executemany(insert_sql, batch)
            count += len(batch)

        conn.execute("CREATE INDEX idx_villages_lat_lng ON villages(lat, lng);")
        conn.execute("ANALYZE;")
        conn.commit()
    finally:
        conn.close()

    tmp_path.replace(out_path)
    return count


def build_tolls_db(
    out_path: Path,
    rows: Iterable[tuple[str, str, str, str, float, float, int, float, float]],
) -> int:
    """Create indexed tolls.db atomically and return inserted row count."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f".{out_path.name}.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    conn = sqlite3.connect(tmp_path)
    try:
        conn.execute("PRAGMA journal_mode = OFF;")
        conn.execute("PRAGMA synchronous = OFF;")
        conn.execute(
            """
            CREATE TABLE tolls (
                plaza_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                highway TEXT,
                state TEXT,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                radius_m INTEGER NOT NULL DEFAULT 150,
                single_fee REAL NOT NULL,
                return_fee REAL NOT NULL
            );
            """
        )

        row_list = list(rows)
        conn.executemany(
            """
            INSERT OR REPLACE INTO tolls
                (plaza_id, name, highway, state, lat, lng, radius_m, single_fee, return_fee)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            row_list,
        )
        conn.execute("CREATE INDEX idx_tolls_lat_lng ON tolls(lat, lng);")
        conn.execute("ANALYZE;")
        conn.commit()
        count = len(row_list)
    finally:
        conn.close()

    tmp_path.replace(out_path)
    return count


def parse_args() -> argparse.Namespace:
    repo_root = Path(__file__).resolve().parent.parent
    default_out = repo_root / "android-app" / "app" / "src" / "main" / "assets"

    parser = argparse.ArgumentParser(
        description="Build offline india_villages.db and tolls.db SQLite assets for OpenCarTrack."
    )
    parser.add_argument(
        "--geonames",
        type=Path,
        default=None,
        help="Path to GeoNames India TSV (IN.txt or IN.zip). Omit to use built-in offline seed.",
    )
    parser.add_argument(
        "--admin1",
        type=Path,
        default=None,
        help="Optional GeoNames admin1CodesASCII.txt for state resolution.",
    )
    parser.add_argument(
        "--admin2",
        type=Path,
        default=None,
        help="Optional GeoNames admin2Codes.txt for district resolution.",
    )
    parser.add_argument(
        "--tolls",
        type=Path,
        default=None,
        help="Path to NHAI toll plaza CSV, JSON, or GeoJSON file. Omit to use built-in offline seed.",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=default_out,
        help=f"Output directory for SQLite assets (default: {default_out}).",
    )
    parser.add_argument(
        "--sample",
        action="store_true",
        help="Force building both databases from the built-in Odisha/India offline seed dataset.",
    )
    parser.add_argument(
        "--min-population",
        type=int,
        default=0,
        help="Minimum population filter when importing GeoNames IN.txt (default: 0).",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=10000,
        help="SQLite insert batch size for GeoNames import (default: 10000).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    out_dir: Path = args.out_dir
    villages_db_path = out_dir / "india_villages.db"
    tolls_db_path = out_dir / "tolls.db"

    if args.sample or args.geonames is None:
        village_source = "built-in seed dataset"
        village_rows: Iterable[tuple[int, str, str, str, str, float, float, int]] = SEED_VILLAGES
    else:
        if not args.geonames.exists():
            raise FileNotFoundError(f"GeoNames file not found: {args.geonames}")
        village_source = str(args.geonames)
        village_rows = iter_geonames_villages(
            args.geonames,
            min_population=args.min_population,
            admin1_path=args.admin1,
            admin2_path=args.admin2,
        )

    if args.sample or args.tolls is None:
        toll_source = "built-in seed dataset"
        toll_rows = SEED_TOLLS
    else:
        if not args.tolls.exists():
            raise FileNotFoundError(f"Tolls file not found: {args.tolls}")
        toll_source = str(args.tolls)
        toll_rows = load_tolls_file(args.tolls)

    villages_count = build_villages_db(villages_db_path, village_rows, batch_size=args.batch_size)
    tolls_count = build_tolls_db(tolls_db_path, toll_rows)

    print(f"Built {villages_db_path} ({villages_count} rows) from {village_source}")
    print(f"Built {tolls_db_path} ({tolls_count} rows) from {toll_source}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
