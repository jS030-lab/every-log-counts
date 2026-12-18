from dataclasses import dataclass, field
from typing import List, Tuple
from shapely.geometry import Polygon, box


@dataclass
class Defect:
    x: float
    y: float
    diameter: float
    defect_type: str = "Knot"


@dataclass
class TimberProduct:
    id: str
    width: float
    height: float
    category: str  # "core" oder "outer"
    price_per_m3: float
    priority: int = 1

    @property
    def label(self) -> str:
        return f"{int(round(self.width))}×{int(round(self.height))}"

    @property
    def area_mm2(self) -> float:
        return self.width * self.height


@dataclass
class PlacedPiece:
    x: float
    y: float
    width: float
    height: float
    product: TimberProduct
    quadrant: int          # 1 = Schnitt 1 (Links), 2 = Schnitt 2 (Oben nach 90°), 3 = Schnitt 3, 4 = Schnitt 4
    grain: str = "Rift"    # Flat, Rift, Quarter, Pith
    hits_defect: bool = False
    trimmed: bool = False
    is_manual: bool = False
    note: str = ""

    @property
    def dimension_label(self) -> str:
        return f"{int(round(self.width))}×{int(round(self.height))}"

    @property
    def polygon(self):
        return box(self.x, self.y, self.x + self.width, self.y + self.height)


@dataclass
class LogCrossSection:
    log_id: str
    name: str
    diameter_mm: float
    bark_thickness_mm: float
    length_mm: float
    pith_x: float
    pith_y: float
    points: List[Tuple[float, float]]
    defects: List[Defect] = field(default_factory=list)

    @property
    def outer_polygon(self) -> Polygon:
        return Polygon(self.points)

    @property
    def usable_polygon(self) -> Polygon:
        return self.outer_polygon.buffer(-self.bark_thickness_mm)


@dataclass
class CuttingPlanCandidate:
    plan_id: str
    title: str
    description: str
    core_offset_x: float
    core_offset_y: float
    core_rotated: bool
    quadrant_depths: List[float]          # [x_left (Schnitt 1 links), x_right (Schnitt 4), y_bot (Schnitt 3), y_top (Schnitt 2 oben)]
    pieces: List[PlacedPiece]
    total_value_eur: float
    yield_percent: float
    total_volume_m3: float
    score: float
    warnings: List[str] = field(default_factory=list)