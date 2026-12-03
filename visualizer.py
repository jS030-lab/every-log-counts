import matplotlib.pyplot as plt
import matplotlib.patheffects as pe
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
        pad = 38.0
        halo = [pe.withStroke(linewidth=3.2, foreground="#FFFFFF")]

        # 1. Rinde & Nutzholz
        ax.add_patch(MplPolygon(
            list(outer.exterior.coords), closed=True,
            facecolor="#F3EFE6", edgecolor="#3F3F46", linewidth=1.3, label="Rinde"
        ))
        ax.add_patch(MplPolygon(
            list(usable.exterior.coords), closed=True,
            facecolor="#FFFFFF", edgecolor="#71717A", linewidth=1.0, linestyle="--", label="Nutzholz"
        ))

        # 2. Platzierte Stücke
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
            if p.product.category == "core":
                face_col, edge_col, leg_label = "#FDE047", "#854D0E", "Kernbalken (Schnitt 3 & 4)"
            elif p.quadrant in (1, 2):
                face_col, edge_col, leg_label = "#F9A8D4", "#831843", "Seitenware (Schnitt 1 Links & Schnitt 2 Oben)"
            else:
                face_col, edge_col, leg_label = "#6EE7B7", "#065F46", "Seitenware (Rest/Flügel)"

            lbl = leg_label if leg_label not in seen_labels else ""
            if lbl:
                seen_labels.add(leg_label)

            ax.add_patch(Rectangle(
                (px, py), pw, ph,
                facecolor=face_col, edgecolor=edge_col, linewidth=1.1, label=lbl, zorder=4
            ))

            if idx == selected_piece_idx:
                ax.add_patch(Rectangle(
                    (px, py), pw, ph,
                    fill=False, edgecolor="#DC2626", linewidth=2.5, zorder=10
                ))

            bcx, bcy = px + pw / 2.0, py + ph / 2.0
            rot = 90 if ph > pw * 1.25 else 0
            if min(pw, ph) >= 12:
                ax.text(
                    bcx, bcy, f"{int(round(pw))}×{int(round(ph))}", color="#111827",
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

        # 4. Schnittlinien (1. Schnitt immer links, 2. Schnitt immer oben nach 90°-Drehung)
        if len(plan.quadrant_depths) == 4:
            x_left, x_right, y_bot, y_top = plan.quadrant_depths
            line_ext = maxx + 20.0

            # Schnitt 1 (links vertikal) & Schnitt 2 (oben horizontal) bilden den 90°-Winkel
            ax.plot([x_left, x_left], [y_bot, y_top], color="#B91C1C", linestyle="--", linewidth=2.2,
                    path_effects=halo, zorder=7, label="Schnitt 1 (Links) & Schnitt 2 (Oben, ↻90°)")
            ax.plot([-line_ext, line_ext], [y_top, y_top], color="#B91C1C", linestyle="--", linewidth=2.2,
                    path_effects=halo, zorder=7)

            # Schnitt 3 (unten horizontal) & Schnitt 4 (rechts vertikal)
            ax.plot([-line_ext, line_ext], [y_bot, y_bot], color="#6D28D9", linestyle="-.", linewidth=2.2,
                    path_effects=halo, zorder=7, label="Schnitt 3 (Unten) & Schnitt 4 (Rechts)")
            ax.plot([x_right, x_right], [y_bot, y_top], color="#6D28D9", linestyle="-.", linewidth=2.2,
                    path_effects=halo, zorder=7)

            ax.text(x_left - 3, (y_bot + y_top) / 2, "Schnitt 1 (Links)", color="#991B1B", fontsize=7.5, fontweight="bold", ha="right", va="center", rotation=90, path_effects=halo)
            ax.text(line_ext - 3, y_top + 4, "Schnitt 2 (Oben, ↻90°)", color="#991B1B", fontsize=7.5, fontweight="bold", ha="right", va="bottom", path_effects=halo)
            ax.text(line_ext - 3, y_bot - 4, "Schnitt 3 (Unten)", color="#5B21B6", fontsize=7.5, fontweight="bold", ha="right", va="top", path_effects=halo)
            ax.text(x_right + 3, (y_bot + y_top) / 2, "Schnitt 4 (Rechts)", color="#5B21B6", fontsize=7.5, fontweight="bold", ha="left", va="center", rotation=90, path_effects=halo)

        # 5. Defekte & Markröhre
        for idx, d in enumerate(log.defects):
            if d.diameter <= 0:
                continue
            ax.add_patch(Circle((d.x, d.y), d.diameter / 2.0 + defect_margin_mm,
                                fill=False, edgecolor="#18181B", linestyle=":", linewidth=1.1))
            ax.add_patch(Circle((d.x, d.y), d.diameter / 2.0,
                                facecolor="#18181B", edgecolor="#FFFFFF", linewidth=0.9,
                                label="Defekt / Loch (umgangen)" if idx == 0 else "", zorder=8))

        ax.plot(log.pith_x, log.pith_y, marker="+", markersize=9, color="#DC2626", markeredgewidth=1.6, label="Markröhre (Pith)", zorder=9)

        ax.set_xlim(minx - pad, maxx + pad)
        ax.set_ylim(miny - pad, maxy + pad)
        ax.set_aspect("equal")
        ax.set_xlabel("X (mm)")
        ax.set_ylabel("Y (mm)")
        ax.set_title(f"{log.name} — {plan.title}", fontsize=11, fontweight="bold")
        ax.legend(loc="upper right", fontsize=7.0, framealpha=0.95)
        ax.grid(True, linestyle=":", alpha=0.25)

        return fig