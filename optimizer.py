import math
from typing import List
from shapely.geometry import Polygon, Point, box
from models import (
    LogCrossSection, TimberProduct, PlacedPiece, CuttingPlanCandidate
)


class ValueSawmillOptimizer:
    PHASE_LABELS = {
        1: "Cut 1 (Left – side lumber)",
        2: "Cut 2 (Oben ↻90° – Seitenware)",
        3: "Cut 3 (Unten – Primary core / Remainder side stock)",
        4: "Cut 4 (Rechts – Primary core / Remainder side stock)",
    }

    def __init__(self, kerf_mm: float = 3.5, defect_margin_mm: float = 4.0, defect_mode: str = "avoid"):
        self.kerf = kerf_mm
        self.defect_margin = defect_margin_mm
        self.defect_mode = defect_mode

    def _classify_grain(self, piece_box: Polygon, pith_x: float, pith_y: float) -> str:
        minx, miny, maxx, maxy = piece_box.bounds
        if minx <= pith_x <= maxx and miny <= pith_y <= maxy:
            return "Pith"
        cx, cy = (minx + maxx) / 2.0, (miny + maxy) / 2.0
        dx, dy = cx - pith_x, cy - pith_y
        r = math.hypot(dx, dy) or 1.0
        w, h = maxx - minx, maxy - miny
        ref = abs(dx) if w < h else abs(dy)
        angle = math.degrees(math.acos(min(1.0, ref / r)))
        if angle < 30:
            return "Flat"
        elif angle < 60:
            return "Rift"
        return "Quarter"

    def _hits_defect(self, candidate_box: Polygon, defects) -> bool:
        for d in defects:
            if d.diameter <= 0:
                continue
            defect_circle = Point(d.x, d.y).buffer(d.diameter / 2.0 + self.defect_margin)
            if candidate_box.intersects(defect_circle):
                return True
        return False

    def _fill_horizontal_cap(
        self,
        usable: Polygon,
        defects: list,
        y_start: float,
        direction: int,
        outer_products: List[TimberProduct],
        quadrant_idx: int,
        x_min_limit: float = None,
        x_max_limit: float = None,
        phase_note: str = ""
    ) -> List[PlacedPiece]:
        if not outer_products:
            return []
        u_minx, miny, u_maxx, maxy = usable.bounds
        x_lo_bound = u_minx if x_min_limit is None else max(u_minx, x_min_limit)
        x_hi_bound = u_maxx if x_max_limit is None else min(u_maxx, x_max_limit)
        if x_hi_bound <= x_lo_bound + 2.0:
            return []

        sorted_prods = sorted(outer_products, key=lambda p: p.price_per_m3, reverse=True)
        placed: List[PlacedPiece] = []
        curr_y = y_start

        while (direction > 0 and curr_y < maxy - 2.0) or (direction < 0 and curr_y > miny + 2.0):
            best_row: List[PlacedPiece] = []
            best_val = -1.0
            best_step = 2.0

            for prod in sorted_prods:
                t = min(prod.width, prod.height)
                w = max(prod.width, prod.height)
                y0 = curr_y if direction > 0 else curr_y - t
                y1 = y0 + t
                if y1 > maxy + 1e-6 or y0 < miny - 1e-6:
                    continue

                row_slice = box(x_lo_bound, y0, x_hi_bound, y1).intersection(usable)
                if row_slice.is_empty:
                    continue
                s_minx, _, s_maxx, _ = row_slice.bounds
                avail_w = s_maxx - s_minx
                max_n = int((avail_w + self.kerf) // (w + self.kerf))
                if max_n <= 0:
                    continue

                for count in range(max_n, 0, -1):
                    used_w = count * w + (count - 1) * self.kerf
                    start_x = (s_minx + s_maxx - used_w) / 2.0
                    row_candidates = []
                    row_val = 0.0
                    valid = True
                    for i in range(count):
                        bx = start_x + i * (w + self.kerf)
                        cand = box(bx, y0, bx + w, y1)
                        if not usable.buffer(1e-3).contains(cand):
                            valid = False
                            break
                        if self._hits_defect(cand, defects):
                            valid = False
                            break
                        row_candidates.append(PlacedPiece(
                            x=round(bx, 2), y=round(y0, 2),
                            width=round(w, 2), height=round(t, 2),
                            product=prod, quadrant=quadrant_idx, hits_defect=False,
                            note=phase_note
                        ))
                        row_val += prod.area_mm2 * prod.price_per_m3
                    if valid and row_val > best_val:
                        best_val = row_val
                        best_row = row_candidates
                        best_step = t + self.kerf
                        break

            if best_row:
                placed.extend(best_row)
                curr_y += direction * best_step
            else:
                curr_y += direction * 2.0

        return placed

    def _fill_vertical_prism_wing(
        self,
        usable: Polygon,
        defects: list,
        x_start: float,
        direction: int,
        y_bot: float,
        y_top: float,
        outer_products: List[TimberProduct],
        quadrant_idx: int,
        phase_note: str = ""
    ) -> List[PlacedPiece]:
        if not outer_products or y_top <= y_bot + 2.0:
            return []
        minx, _, maxx, _ = usable.bounds
        sorted_prods = sorted(outer_products, key=lambda p: p.price_per_m3, reverse=True)
        placed: List[PlacedPiece] = []
        curr_x = x_start

        while (direction > 0 and curr_x < maxx - 2.0) or (direction < 0 and curr_x > minx + 2.0):
            best_col: List[PlacedPiece] = []
            best_val = -1.0
            best_step = 2.0

            for prod in sorted_prods:
                t = min(prod.width, prod.height)
                w = max(prod.width, prod.height)
                x0 = curr_x if direction > 0 else curr_x - t
                x1 = x0 + t
                if x1 > maxx + 1e-6 or x0 < minx - 1e-6:
                    continue

                avail_h = y_top - y_bot
                max_n = int((avail_h + self.kerf) // (w + self.kerf))
                if max_n <= 0:
                    continue

                for count in range(max_n, 0, -1):
                    used_h = count * w + (count - 1) * self.kerf
                    start_y = y_bot + (avail_h - used_h) / 2.0
                    col_candidates = []
                    col_val = 0.0
                    valid = True
                    for i in range(count):
                        by = start_y + i * (w + self.kerf)
                        cand = box(x0, by, x1, by + w)
                        if not usable.buffer(1e-3).contains(cand):
                            valid = False
                            break
                        if self._hits_defect(cand, defects):
                            valid = False
                            break
                        col_candidates.append(PlacedPiece(
                            x=round(x0, 2), y=round(by, 2),
                            width=round(t, 2), height=round(w, 2),
                            product=prod, quadrant=quadrant_idx, hits_defect=False,
                            note=phase_note
                        ))
                        col_val += prod.area_mm2 * prod.price_per_m3
                    if valid and col_val > best_val:
                        best_val = col_val
                        best_col = col_candidates
                        best_step = t + self.kerf
                        break

            if best_col:
                placed.extend(best_col)
                curr_x += direction * best_step
            else:
                curr_x += direction * 2.0

        return placed

    def _pack_core_with_defect_fallback(
        self,
        usable: Polygon,
        defects: list,
        x_left: float,
        x_right: float,
        y_bot: float,
        y_top: float,
        primary_core: TimberProduct,
        core_rotated: bool,
        all_core_products: List[TimberProduct]
    ) -> List[PlacedPiece]:
        pieces: List[PlacedPiece] = []
        pw = primary_core.height if core_rotated else primary_core.width
        ph = primary_core.width if core_rotated else primary_core.height

        fallback_prods = sorted(
            all_core_products if all_core_products else [primary_core],
            key=lambda p: (p.area_mm2, p.price_per_m3),
            reverse=True
        )

        curr_x = x_left
        while curr_x + pw <= x_right + 1e-6:
            curr_y = y_bot
            while curr_y + ph <= y_top + 1e-6:
                main_box = box(curr_x, curr_y, curr_x + pw, curr_y + ph)
                quad = 3 if (curr_x + pw / 2.0) <= (x_left + x_right) / 2.0 else 4

                if usable.buffer(1e-3).contains(main_box) and not self._hits_defect(main_box, defects):
                    pieces.append(PlacedPiece(
                        x=round(curr_x, 2), y=round(curr_y, 2),
                        width=round(pw, 2), height=round(ph, 2),
                        product=primary_core, quadrant=quad, hits_defect=False,
                        note=f"Kernbalken ({self.PHASE_LABELS[quad]})"
                    ))
                else:
                    sub_placed = False
                    for sub_prod in fallback_prods:
                        for sw, sh in [(sub_prod.width, sub_prod.height), (sub_prod.height, sub_prod.width)]:
                            if sw > pw + 1e-6 or sh > ph + 1e-6:
                                continue
                            nx = max(1, int((pw + self.kerf) // (sw + self.kerf)))
                            ny = max(1, int((ph + self.kerf) // (sh + self.kerf)))
                            slot_items = []
                            for ix in range(nx):
                                for iy in range(ny):
                                    sx = curr_x + ix * (sw + self.kerf)
                                    sy = curr_y + iy * (sh + self.kerf)
                                    if sx + sw > curr_x + pw + 1e-6 or sy + sh > curr_y + ph + 1e-6:
                                        continue
                                    sbox = box(sx, sy, sx + sw, sy + sh)
                                    if usable.buffer(1e-3).contains(sbox) and not self._hits_defect(sbox, defects):
                                        slot_items.append(PlacedPiece(
                                            x=round(sx, 2), y=round(sy, 2),
                                            width=round(sw, 2), height=round(sh, 2),
                                            product=sub_prod, quadrant=quad, hits_defect=False,
                                            note=f"Defekt-Ausweich-Kern ({self.PHASE_LABELS[quad]})"
                                        ))
                            if slot_items:
                                pieces.extend(slot_items)
                                sub_placed = True
                                break
                        if sub_placed:
                            break

                curr_y += ph + self.kerf
            curr_x += pw + self.kerf

        return pieces

    def evaluate_prism_plan(
        self,
        log: LogCrossSection,
        core_product: TimberProduct,
        cols: int,
        rows: int,
        core_rotated: bool,
        outer_products: List[TimberProduct],
        weights: dict,
        all_core_products: List[TimberProduct] = None,
        center_x: float = 0.0,
        center_y: float = 0.0,
        plan_id: str = "PRISM",
        title: str = "Prismenschnitt-Plan",
        description: str = ""
    ) -> CuttingPlanCandidate:
        usable = log.usable_polygon
        u_minx, _, u_maxx, _ = usable.bounds
        pw = core_product.height if core_rotated else core_product.width
        ph = core_product.width if core_rotated else core_product.height

        core_w = cols * pw + max(0, cols - 1) * self.kerf
        core_h = rows * ph + max(0, rows - 1) * self.kerf

        x_left = center_x - core_w / 2.0
        x_right = center_x + core_w / 2.0
        y_bot = center_y - core_h / 2.0
        y_top = center_y + core_h / 2.0

        pieces: List[PlacedPiece] = []
        warnings: List[str] = []

        # 1. Schnitt 1 (immer links) & Schnitt 2 (nach 90°-Drehung immer oben) -> bilden den 90°-Winkel
        pieces.extend(self._fill_vertical_prism_wing(
            usable, log.defects, x_start=x_left - self.kerf, direction=-1,
            y_bot=y_bot, y_top=y_top, outer_products=outer_products, quadrant_idx=1,
            phase_note=self.PHASE_LABELS[1]
        ))
        pieces.extend(self._fill_horizontal_cap(
            usable, log.defects, y_start=y_top + self.kerf, direction=+1,
            outer_products=outer_products, quadrant_idx=2,
            x_min_limit=x_left + self.kerf, x_max_limit=u_maxx,
            phase_note=self.PHASE_LABELS[2]
        ))

        # 2. Schnitt 3 & 4: Primär Kernbalken (Defekte durch passende Kernelemente aufgefüllt)
        core_pieces = self._pack_core_with_defect_fallback(
            usable=usable,
            defects=log.defects,
            x_left=x_left,
            x_right=x_right,
            y_bot=y_bot,
            y_top=y_top,
            primary_core=core_product,
            core_rotated=core_rotated,
            all_core_products=all_core_products or [core_product]
        )
        pieces.extend(core_pieces)

        # Verbleibender Außenbereich für Schnitt 3 & 4 mit Seitenware auffüllen (mindere Priorität)
        pieces.extend(self._fill_horizontal_cap(
            usable, log.defects, y_start=y_bot - self.kerf, direction=-1,
            outer_products=outer_products, quadrant_idx=3,
            x_min_limit=u_minx, x_max_limit=u_maxx,
            phase_note="Restauffüllung Schnitt 3 (Unten – Seite)"
        ))
        pieces.extend(self._fill_vertical_prism_wing(
            usable, log.defects, x_start=x_right + self.kerf, direction=+1,
            y_bot=y_bot, y_top=y_top, outer_products=outer_products, quadrant_idx=4,
            phase_note="Restauffüllung Schnitt 4 (Rechts – Seite)"
        ))

        return self.recalculate_plan_metrics(
            log=log,
            pieces=pieces,
            cut_depths=[x_left, x_right, y_bot, y_top],
            weights=weights,
            plan_id=plan_id,
            title=title,
            description=description,
            warnings=warnings
        )

    def recalculate_plan_metrics(
        self,
        log: LogCrossSection,
        pieces: List[PlacedPiece],
        cut_depths: List[float],
        weights: dict,
        plan_id: str = "PLAN",
        title: str = "Schnittplan",
        description: str = "",
        warnings: List[str] = None
    ) -> CuttingPlanCandidate:
        usable = log.usable_polygon
        warn_list = list(warnings) if warnings else []
        length_m = log.length_mm / 1000.0
        total_area_mm2 = 0.0
        total_value_eur = 0.0
        core_value_eur = 0.0

        for idx, p in enumerate(pieces):
            p.grain = self._classify_grain(p.polygon, log.pith_x, log.pith_y)
            p.hits_defect = self._hits_defect(p.polygon, log.defects)
            if not usable.buffer(1.0).contains(p.polygon):
                warn_list.append(f"Stück #{idx+1} ({p.dimension_label}) liegt außerhalb des Nutzholzes.")
            area = p.width * p.height
            vol_m3 = (area / 1_000_000.0) * length_m
            val = vol_m3 * p.product.price_per_m3
            total_area_mm2 += area
            total_value_eur += val
            if p.product.category == "core":
                core_value_eur += val

        yield_pct = (total_area_mm2 / usable.area) * 100.0 if usable.area > 0 else 0.0
        total_vol_m3 = (total_area_mm2 / 1_000_000.0) * length_m
        score = (
            total_value_eur * weights.get("economic_value_weight", 1.0) +
            core_value_eur * weights.get("core_priority_weight", 1.25)
        )

        return CuttingPlanCandidate(
            plan_id=plan_id,
            title=title,
            description=description,
            core_offset_x=round((cut_depths[0] + cut_depths[1]) / 2.0, 1),
            core_offset_y=round((cut_depths[2] + cut_depths[3]) / 2.0, 1),
            core_rotated=False,
            quadrant_depths=[round(d, 2) for d in cut_depths],
            pieces=pieces,
            total_value_eur=round(total_value_eur, 2),
            yield_percent=round(yield_pct, 1),
            total_volume_m3=round(total_vol_m3, 4),
            score=round(score, 2),
            warnings=list(dict.fromkeys(warn_list))
        )

    def generate_candidate_plans(
        self,
        log: LogCrossSection,
        core_products: List[TimberProduct],
        outer_products: List[TimberProduct],
        weights: dict
    ) -> List[CuttingPlanCandidate]:
        usable = log.usable_polygon
        minx, miny, maxx, maxy = usable.bounds
        avail_w = maxx - minx
        avail_h = maxy - miny

        all_valid: List[CuttingPlanCandidate] = []
        for core_prod in core_products:
            for rot in [False, True]:
                pw = core_prod.height if rot else core_prod.width
                ph = core_prod.width if rot else core_prod.height
                max_cols = max(1, int((avail_w + self.kerf) // (pw + self.kerf)))
                max_rows = max(1, int((avail_h + self.kerf) // (ph + self.kerf)))

                for cols in range(1, max_cols + 1):
                    for rows in range(1, max_rows + 1):
                        cw = cols * pw + (cols - 1) * self.kerf
                        ch = rows * ph + (rows - 1) * self.kerf
                        corners = [
                            Point(-cw / 2.0, -ch / 2.0),
                            Point(cw / 2.0, -ch / 2.0),
                            Point(-cw / 2.0, ch / 2.0),
                            Point(cw / 2.0, ch / 2.0),
                        ]
                        if not all(usable.buffer(0.5).contains(pt) for pt in corners):
                            continue

                        plan = self.evaluate_prism_plan(
                            log=log,
                            core_product=core_prod,
                            cols=cols,
                            rows=rows,
                            core_rotated=rot,
                            outer_products=outer_products,
                            weights=weights,
                            all_core_products=core_products,
                            plan_id=f"{core_prod.id}-{cols}x{rows}-{'R' if rot else 'N'}",
                            title=f"{cols}×{rows} Kern ({int(pw)}×{int(ph)}) + Seitenware",
                            description=f"Section 1 (left) & Section 2 (top, rotated 90° clockwise) for 90° angles; Sections 3 & 4 primarily using {cols}×{rows} core ({int(pw)}×{int(ph)} mm), with the remainder filled using side stock"
                        )
                        all_valid.append(plan)

        if not all_valid:
            fb_prod = core_products[0] if core_products else TimberProduct("C-80x100", 80, 100, "core", 450.0)
            return [self.evaluate_prism_plan(
                log, fb_prod, 1, 1, False, outer_products, weights,
                all_core_products=core_products,
                title="Option 1: Basis-Schnittplan",
                description="Section 1 (left) & Section 2 (top, rotated 90° clockwise) for 90° angles; Sections 3 & 4 with base core."
            )]

        all_valid.sort(key=lambda p: (p.score, p.total_value_eur), reverse=True)
        top_plans = []
        seen_sigs = set()
        for p in all_valid:
            sig = (p.total_value_eur, p.yield_percent, len(p.pieces))
            if sig not in seen_sigs:
                seen_sigs.add(sig)
                p.title = f"Option {len(top_plans)+1}: {p.title}"
                top_plans.append(p)
            if len(top_plans) >= 4:
                break
        return top_plans