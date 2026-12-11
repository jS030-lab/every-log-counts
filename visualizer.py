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
        new_piece_preview: dict = None,
    ):
        fig, ax = plt.subplots(figsize=(9.2, 9.2))
        fig.patch.set_facecolor("#FFFFFF")
        ax.set_facecolor("#FAF9F6")

        outer = log.outer_polygon
        usable = log.usable_polygon
        minx, miny, maxx, maxy = outer.bounds
        pad = 38.0
        halo = [pe.withStroke(linewidth=3.2, foreground="#FFFFFF")]

        # 1. Bark boundary & usable wood cross-section
        ax.add_patch(
            MplPolygon(
                list(outer.exterior.coords),
                closed=True,
                facecolor="#E8E2D5",
                edgecolor="#4A3728",
                linewidth=1.4,
                label="Bark boundary",
            )
        )
        ax.add_patch(
            MplPolygon(
                list(usable.exterior.coords),
                closed=True,
                facecolor="#FFFFFF",
                edgecolor="#57534E",
                linewidth=1.0,
                linestyle="--",
                label="Usable wood",
            )
        )

        # 2. Placed pieces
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
                face_col, edge_col, leg_label = "#F6D55C", "#6E4726", "Core cants (Cut 3 & Cut 4)"
            elif p.quadrant in (1, 2):
                face_col, edge_col, leg_label = "#E8B4A2", "#6E3524", "Side lumber (Cut 1 left & Cut 2 top)"
            else:
                face_col, edge_col, leg_label = "#A7C9B8", "#1F4E3D", "Side lumber (Remaining fill)"

            lbl = leg_label if leg_label not in seen_labels else ""
            if lbl:
                seen_labels.add(leg_label)

            ax.add_patch(
                Rectangle(
                    (px, py),
                    pw,
                    ph,
                    facecolor=face_col,
                    edgecolor=edge_col,
                    linewidth=1.1,
                    label=lbl,
                    zorder=4,
                )
            )

            if idx == selected_piece_idx:
                ax.add_patch(
                    Rectangle(
                        (px, py),
                        pw,
                        ph,
                        fill=False,
                        edgecolor="#B91C1C",
                        linewidth=2.5,
                        zorder=10,
                    )
                )

            bcx, bcy = px + pw / 2.0, py + ph / 2.0
            rot = 90 if ph > pw * 1.25 else 0
            if min(pw, ph) >= 12:
                ax.text(
                    bcx,
                    bcy,
                    f"{int(round(pw))}x{int(round(ph))}",
                    color="#18181B",
                    fontsize=max(6.2, min(8.2, min(pw, ph) * 0.30)),
                    ha="center",
                    va="center",
                    rotation=rot,
                    zorder=5,
                )

        # 3. Preview of newly added piece at exact dimensions
        if new_piece_preview:
            np_w = new_piece_preview["h"] if new_piece_preview["rot90"] else new_piece_preview["w"]
            np_h = new_piece_preview["w"] if new_piece_preview["rot90"] else new_piece_preview["h"]
            np_x, np_y = new_piece_preview["x"], new_piece_preview["y"]
            ax.add_patch(
                Rectangle(
                    (np_x, np_y),
                    np_w,
                    np_h,
                    facecolor="#BFDBFE",
                    edgecolor="#1E3A5F",
                    linewidth=2.0,
                    linestyle="--",
                    alpha=0.88,
                    zorder=11,
                    label="New piece (draft preview)",
                )
            )
            rot_lbl = 90 if np_h > np_w * 1.25 else 0
            ax.text(
                np_x + np_w / 2.0,
                np_y + np_h / 2.0,
                f"{int(round(np_w))}x{int(round(np_h))}",
                color="#1E3A5F",
                fontsize=8,
                fontweight="bold",
                ha="center",
                va="center",
                rotation=rot_lbl,
                zorder=12,
            )

        # 4. Cut lines: Cut 1 left vertical, Cut 2 top horizontal (90-degree rotation), Cut 3 & 4
        if len(plan.quadrant_depths) == 4:
            x_left, x_right, y_bot, y_top = plan.quadrant_depths
            line_ext = maxx + 20.0

            ax.plot(
                [x_left, x_left],
                [y_bot, y_top],
                color="#B91C1C",
                linestyle="--",
                linewidth=2.2,
                path_effects=halo,
                zorder=7,
                label="Cut 1 (Left) & Cut 2 (Top, 90 deg)",
            )
            ax.plot(
                [-line_ext, line_ext],
                [y_top, y_top],
                color="#B91C1C",
                linestyle="--",
                linewidth=2.2,
                path_effects=halo,
                zorder=7,
            )

            ax.plot(
                [-line_ext, line_ext],
                [y_bot, y_bot],
                color="#1E3A5F",
                linestyle="-.",
                linewidth=2.2,
                path_effects=halo,
                zorder=7,
                label="Cut 3 (Bottom) & Cut 4 (Right)",
            )
            ax.plot(
                [x_right, x_right],
                [y_bot, y_top],
                color="#1E3A5F",
                linestyle="-.",
                linewidth=2.2,
                path_effects=halo,
                zorder=7,
            )

            ax.text(
                x_left - 3,
                (y_bot + y_top) / 2,
                "Cut 1 (Left)",
                color="#991B1B",
                fontsize=7.5,
                fontweight="bold",
                ha="right",
                va="center",
                rotation=90,
                path_effects=halo,
            )
            ax.text(
                line_ext - 3,
                y_top + 4,
                "Cut 2 (Top, 90 deg)",
                color="#991B1B",
                fontsize=7.5,
                fontweight="bold",
                ha="right",
                va="bottom",
                path_effects=halo,
            )
            ax.text(
                line_ext - 3,
                y_bot - 4,
                "Cut 3 (Bottom)",
                color="#1E3A5F",
                fontsize=7.5,
                fontweight="bold",
                ha="right",
                va="top",
                path_effects=halo,
            )
            ax.text(
                x_right + 3,
                (y_bot + y_top) / 2,
                "Cut 4 (Right)",
                color="#1E3A5F",
                fontsize=7.5,
                fontweight="bold",
                ha="left",
                va="center",
                rotation=90,
                path_effects=halo,
            )

        # 5. Defects & clearance zones
        for idx, d in enumerate(log.defects):
            if d.diameter <= 0:
                continue
            ax.add_patch(
                Circle(
                    (d.x, d.y),
                    d.diameter / 2.0 + defect_margin_mm,
                    fill=False,
                    edgecolor="#18181B",
                    linestyle=":",
                    linewidth=1.1,
                )
            )
            ax.add_patch(
                Circle(
                    (d.x, d.y),
                    d.diameter / 2.0,
                    facecolor="#18181B",
                    edgecolor="#FFFFFF",
                    linewidth=0.9,
                    label="Defect / clearance zone" if idx == 0 else "",
                    zorder=8,
                )
            )

        # 6. Pith marker
        ax.plot(
            log.pith_x,
            log.pith_y,
            marker="+",
            markersize=9,
            color="#B91C1C",
            markeredgewidth=1.6,
            label="Pith",
            zorder=9,
        )

        ax.set_xlim(minx - pad, maxx + pad)
        ax.set_ylim(miny - pad, maxy + pad)
        ax.set_aspect("equal")
        ax.set_xlabel("X (mm)", color="#18181B")
        ax.set_ylabel("Y (mm)", color="#18181B")
        ax.tick_params(colors="#18181B")
        ax.set_title(f"{log.name} — {plan.title}", fontsize=11, fontweight="bold", color="#18181B")
        ax.legend(loc="upper right", fontsize=7.0, framealpha=0.96, facecolor="#FFFFFF", edgecolor="#C8C3B8")
        ax.grid(True, linestyle=":", alpha=0.35, color="#9C9588")

        return fig