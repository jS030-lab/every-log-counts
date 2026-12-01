import matplotlib.pyplot as plt
from matplotlib.patches import Polygon as MplPolygon, Circle, Rectangle
from models import LogCrossSection, CuttingPlanCandidate


class SawmillVisualizer:
    @classmethod
    def render_cross_section(
        cls,
        log: LogCrossSection,
        plan: CuttingPlanCandidate,
        defect_margin_mm: float = 4.0,
        selected_piece_idx: int = -1,
        preview_dx: float = 0.0,
        preview_dy: float = 0.0,
        preview_rotate_90: bool = False,
        new_piece_preview: dict = None
    ):
        fig, ax = plt.subplots(figsize=(9.2, 9.2))
        outer = log.outer_polygon
        usable = log.usable_polygon
        minx, miny, maxx, maxy = outer.bounds
        pad = 35.0

        # 1. Rinde (dünner äußerer Ring) & weiß/cremefarbener Stammquerschnitt wie in SawPlan2
        ax.add_patch(MplPolygon(
            list(outer.exterior.coords), closed=True,
            facecolor="#F8F6F0", edgecolor="#4A4A4A", linewidth=1.3, label="Rinde"
        ))
        ax.add_patch(MplPolygon(
            list(usable.exterior.coords), closed=True,
            facecolor="#FFFFFF", edgecolor="#7A7A7A", linewidth=1.0, linestyle="--", label="Nutzholz (unter Rinde)"
        ))

        # 2. Platzierte Stücke (Kern = Gelb, Kappen = Rosa, Prismenflügel = Mintgrün)
        seen_labels = set()
        for idx, p in enumerate(plan.pieces):
            pw, ph = p.width, p.height
            dx, dy = 0.0, 0.0
            if idx == selected_piece_idx:
                if preview_rotate_90:
                    cx, cy = p.x + p.width / 2.0, p.y + p.height / 2.0
                    pw, ph = p.height, p.width
                    dx = (cx - pw / 2.0) - p.x + preview_dx
                    dy = (cy - ph / 2.0) - p.y + preview_dy
                else:
                    dx, dy = preview_dx, preview_dy

            px, py = p.x + dx, p.y + dy
            if p.hits_defect:
                face_col, edge_col, leg_label = "#FEB2B2", "#C53030", "Defekt-Treffer"
            elif p.product.category == "core":
                face_col, edge_col, leg_label = "#FFF394", "#333333", "Kernbalken (Schnitt 3 & 4)"
            elif p.quadrant in (1, 2):
                face_col, edge_col, leg_label = "#F7C6E8", "#333333", "Seitenware (Schnitt 1 & 2)"
            else:
                face_col, edge_col, leg_label = "#B8EDD8", "#333333", "Seitenware (Prismenflügel)"

            lbl = leg_label if leg_label not in seen_labels else ""
            if lbl:
                seen_labels.add(leg_label)

            ax.add_patch(Rectangle(
                (px, py), pw, ph,
                facecolor=face_col, edgecolor=edge_col, linewidth=1.0, label=lbl, zorder=4
            ))

            if idx == selected_piece_idx:
                ax.add_patch(Rectangle(
                    (px, py), pw, ph,
                    fill=False, edgecolor="#E53E3E", linewidth=2.4, zorder=10
                ))

            bcx, bcy = px + pw / 2.0, py + ph / 2.0
            rot = 90 if ph > pw * 1.25 else 0
            if min(pw, ph) >= 12:
                ax.text(
                    bcx, bcy, f"{int(round(pw))}×{int(round(ph))}", color="#1A202C",
                    fontsize=max(6.2, min(8.2, min(pw, ph) * 0.30)),
                    ha="center", va="center", rotation=rot, zorder=5
                )

        # 3. Vorschau neuer Balken in exakter Größe
        if new_piece_preview:
            np_w = new_piece_preview["h"] if new_piece_preview["rot90"] else new_piece_preview["w"]
            np_h = new_piece_preview["w"] if new_piece_preview["rot90"] else new_piece_preview["h"]
            np_x, np_y = new_piece_preview["x"], new_piece_preview["y"]
            ax.add_patch(Rectangle(
                (np_x, np_y), np_w, np_h,
                facecolor="#BAE6FD", edgecolor="#0284C7", linewidth=2.0, linestyle="--", alpha=0.85, zorder=11,
                label="Neuer Balken (Vorschau)"
            ))
            rot_lbl = 90 if np_h > np_w * 1.25 else 0
            ax.text(
                np_x + np_w / 2.0, np_y + np_h / 2.0,
                f"{int(round(np_w))}×{int(round(np_h))}",
                color="#0C4A6E", fontsize=8, fontweight="bold",
                ha="center", va="center", rotation=rot_lbl, zorder=12
            )

        # 4. GELBE & BLAUE SCHNITTLINIEN EXAKT WIE IM REFERENZBILD (ohne Überschneidung!)
        if len(plan.quadrant_depths) == 4:
            x_left, x_right, y_bot, y_top = plan.quadrant_depths
            line_ext = maxx + 22.0

            # Zwei durchgehende gelbe Horizontallinien (trennen Schnitt 1 & 2 vom Mittelprisma)
            ax.plot([-line_ext, line_ext], [y_top, y_top], color="#D6D62A", linewidth=2.4, zorder=7,
                    label="Schnittlinien 1 & 2 (Prismen-Grenzen)")
            ax.plot([-line_ext, line_ext], [y_bot, y_bot], color="#D6D62A", linewidth=2.4, zorder=7)

            # Zwei vertikale gelbe Linien NUR innerhalb des Prismas [y_bot, y_top] (kreuzen nicht!)
            ax.plot([x_left, x_left], [y_bot, y_top], color="#1D4ED8", linewidth=2.4, zorder=7,
                    label="Schnittlinien 3 & 4 (Kern-Grenzen)")
            ax.plot([x_right, x_right], [y_bot, y_top], color="#1D4ED8", linewidth=2.4, zorder=7)

            # Blaue Referenz- / Winkellinien (Anschlag 90°-Drehung)
            # blue_x = minx - 16.0
            # blue_y = miny - 16.0
            # ax.plot([blue_x, blue_x], [blue_y, y_bot], color="#2B6CB0", linewidth=1.6, zorder=6,
            #         label="Referenzwinkel (90° Anschlag)")
            # ax.plot([blue_x, line_ext], [blue_y, blue_y], color="#2B6CB0", linewidth=1.6, zorder=6)

            # Dezente Beschriftung der 4 Schnitte
            ax.text(line_ext - 4, y_top + 4, "Schnitt 1 (0°)", color="#744210", fontsize=7.5, ha="right", va="bottom")
            ax.text(line_ext - 4, y_bot - 4, "Schnitt 2 (↻ 90°)", color="#744210", fontsize=7.5, ha="right", va="top")
            ax.text(x_left - 3, (y_bot + y_top) / 2, "Schnitt 3", color="#744210", fontsize=7.5, ha="right", va="center", rotation=90)
            ax.text(x_right + 3, (y_bot + y_top) / 2, "Schnitt 4", color="#744210", fontsize=7.5, ha="left", va="center", rotation=90)

        # 5. Defekte & Markröhre
        for idx, d in enumerate(log.defects):
            if d.diameter <= 0:
                continue
            ax.add_patch(Circle((d.x, d.y), d.diameter / 2.0 + defect_margin_mm,
                                fill=False, edgecolor="#2A1A10", linestyle="--", linewidth=0.9))
            ax.add_patch(Circle((d.x, d.y), d.diameter / 2.0,
                                facecolor="#2A1A10", edgecolor="#FFFFFF", linewidth=0.8,
                                label="Holzdefekt" if idx == 0 else "", zorder=8))

        ax.plot(log.pith_x, log.pith_y, marker="+", markersize=9, color="#C53030", markeredgewidth=1.5, label="Markröhre (Pith)", zorder=9)

        ax.set_xlim(minx - pad, maxx + pad)
        ax.set_ylim(miny - pad, maxy + pad)
        ax.set_aspect("equal")
        ax.set_xlabel("X (mm)")
        ax.set_ylabel("Y (mm)")
        ax.set_title(f"{log.name} — {plan.title}", fontsize=11, fontweight="bold")
        ax.legend(loc="upper right", fontsize=7.2, framealpha=0.95)
        ax.grid(True, linestyle=":", alpha=0.25)

        return fig