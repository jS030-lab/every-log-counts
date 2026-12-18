import json
import os
import numpy as np
from typing import List
from models import LogCrossSection, Defect, TimberProduct


class DataRepository:
    # Pfade relativ zu diesem Skript, damit die App aus jedem Ordner startbar ist
    _BASE_DIR = os.path.dirname(os.path.abspath(__file__))
    LOGS_FILE = os.path.join(_BASE_DIR, "baeume.json")
    PRICES_FILE = os.path.join(_BASE_DIR, "preismatrix.json")

    @staticmethod
    def default_pricing_matrix() -> List[TimberProduct]:
        return [
            # Kernbalken (Center-First)
            # Kernbalken (Primär Schnitt 3 & 4)
            TimberProduct("C-80x100", 80, 100, "core", price_per_m3=460.0, priority=1),
            TimberProduct("C-45x100", 45, 100, "core", price_per_m3=430.0, priority=2),
            TimberProduct("C-32x100", 32, 100, "core", price_per_m3=410.0, priority=3),
            # Seitenware / Dependent Cuts (Phasen 1 bis 4)
            # Seitenware (Primär Schnitt 1 links & Schnitt 2 oben, sowie Restauffüllung)
            TimberProduct("O-25x100", 25, 100, "outer", price_per_m3=360.0, priority=1),
            TimberProduct("O-23x100", 23, 100, "outer", price_per_m3=345.0, priority=2),
            TimberProduct("O-18x100", 18, 100, "outer", price_per_m3=320.0, priority=3),
            TimberProduct("O-18x80",  18, 80,  "outer", price_per_m3=295.0, priority=4),
        ]

    @staticmethod
    def _generate_contour(radius_mm: float, ovality: float, roughness: float, seed: int) -> list:
        np.random.seed(seed)
        angles = np.linspace(0, 2 * np.pi, 140, endpoint=False)
        noise = (
            np.sin(3 * angles + np.random.uniform(0, 2 * np.pi)) * roughness * radius_mm +
            np.cos(5 * angles + np.random.uniform(0, 2 * np.pi)) * (roughness * 0.5) * radius_mm
        )
        rx = radius_mm * (1 + ovality) + noise
        ry = radius_mm * (1 - ovality) + noise
        return list(zip((rx * np.cos(angles)).tolist(), (ry * np.sin(angles)).tolist()))

    @classmethod
    def ensure_sample_files(cls):
        if not os.path.exists(cls.PRICES_FILE):
            matrix = [vars(p) for p in cls.default_pricing_matrix()]
            with open(cls.PRICES_FILE, "w", encoding="utf-8") as f:
                json.dump(matrix, f, indent=2)

        if not os.path.exists(cls.LOGS_FILE):
            logs = [
                {
                    "log_id": "STAMM-01",
                    "name": "Fichte Standard (Ø 350 mm, leicht unrund)",
                    "diameter_mm": 350.0,
                    "bark_thickness_mm": 14.0,
                    "length_mm": 4000.0,
                    "pith_x": 6.0,
                    "pith_y": -5.0,
                    "points": cls._generate_contour(175.0, ovality=0.02, roughness=0.01, seed=10),
                    "defects": [
                        {"x": -95.0, "y": 80.0, "diameter": 24.0, "defect_type": "Knot"},
                        {"x": 110.0, "y": -65.0, "diameter": 22.0, "defect_type": "Rot"}
                    ]
                },
                {
                    "log_id": "STAMM-02",
                    "name": "Kiefer Stark (Ø 410 mm, oval)",
                    "diameter_mm": 410.0,
                    "bark_thickness_mm": 18.0,
                    "length_mm": 4500.0,
                    "pith_x": -10.0,
                    "pith_y": 8.0,
                    "points": cls._generate_contour(205.0, ovality=0.07, roughness=0.018, seed=22),
                    "defects": [
                        {"x": 130.0, "y": 90.0, "diameter": 30.0, "defect_type": "Knot"},
                        {"x": -40.0, "y": -145.0, "diameter": 26.0, "defect_type": "Crack"}
                    ]
                },
                {
                    "log_id": "STAMM-03",
                    "name": "Tanne Ideal (Ø 320 mm, kreisrund)",
                    "diameter_mm": 320.0,
                    "bark_thickness_mm": 12.0,
                    "length_mm": 4000.0,
                    "pith_x": 0.0,
                    "pith_y": 0.0,
                    "points": cls._generate_contour(160.0, ovality=0.0, roughness=0.0, seed=1),
                    "defects": []
                }
            ]
            with open(cls.LOGS_FILE, "w", encoding="utf-8") as f:
                json.dump(logs, f, indent=2)

    @classmethod
    def load_logs(cls) -> List[LogCrossSection]:
        cls.ensure_sample_files()
        with open(cls.LOGS_FILE, "r", encoding="utf-8") as f:
            raw = json.load(f)
        result = []
        for item in raw:
            defects = [Defect(**d) for d in item.get("defects", [])]
            result.append(LogCrossSection(
                log_id=item["log_id"],
                name=item["name"],
                diameter_mm=item["diameter_mm"],
                bark_thickness_mm=item["bark_thickness_mm"],
                length_mm=item["length_mm"],
                pith_x=item["pith_x"],
                pith_y=item["pith_y"],
                points=[tuple(p) for p in item["points"]],
                defects=defects
            ))
        return result

    @classmethod
    def load_pricing_matrix(cls) -> List[TimberProduct]:
        cls.ensure_sample_files()
        with open(cls.PRICES_FILE, "r", encoding="utf-8") as f:
            raw = json.load(f)
        return [TimberProduct(**p) for p in raw]
