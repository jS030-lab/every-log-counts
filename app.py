import streamlit as st
import pandas as pd
from models import Defect, PlacedPiece
from generate_data import DataRepository
from optimizer import ValueSawmillOptimizer
from visualizer import SawmillVisualizer
from feedback_engine import FeedbackLearner

st.set_page_config(page_title="Sägerei Wert- & Schnittplan-Optimierer", layout="wide")

logs = DataRepository.load_logs()
pricing_matrix = DataRepository.load_pricing_matrix()
learner = FeedbackLearner()

defaults = {
    "selected_piece_idx": 0,
    "draft_dx": 0.0,
    "draft_dy": 0.0,
    "draft_rot90": False,
    "add_new_mode": False,
    "new_piece_x": 0.0,
    "new_piece_y": 0.0,
    "submitted_dx": 0.0,
    "submitted_dy": 0.0,
    "custom_defects": None,
    "custom_pieces_override": None,
    "last_log_id": None,
    "last_plan_id": None,
}
for k, v in defaults.items():
    if k not in st.session_state:
        st.session_state[k] = v


def _build_updated_description(base_desc: str, pieces: list, manual_actions: list) -> str:
    core_cnt = sum(1 for p in pieces if p.product.category == "core")
    outer_cnt = sum(1 for p in pieces if p.product.category == "outer")
    parts = [
        base_desc,
        f"Aktuelle Stückzahl: {core_cnt} Kernstücke, {outer_cnt} Seitenstücke."
    ]
    if manual_actions:
        parts.append("Manuelle Anpassungen: " + "; ".join(manual_actions) + ".")
    return " ".join(parts)


st.title("🪵 Sägerei Schnittplan-Optimierer (1. Schnitt Links, 2. Schnitt Oben ↻90°)")
st.caption("Schnitt 1 (links) & Schnitt 2 (oben nach 90°-Drehung): Seitenware & 90°-Winkel | Schnitt 3 & 4: Primär Kernbalken (Rest mit Seitenware).")

# ==========================================
# SIDEBAR: STAMM, MEHRFACHAUSWAHL & PREISMATRIX
# ==========================================
st.sidebar.header("1. Stamm & Holzqualität")
selected_log_name = st.sidebar.selectbox("Baumstamm auswählen", [l.name for l in logs])
selected_log = next(l for l in logs if l.name == selected_log_name)

if st.session_state.last_log_id != selected_log.log_id:
    st.session_state.custom_defects = [Defect(**vars(d)) for d in selected_log.defects]
    st.session_state.custom_pieces_override = None
    st.session_state.draft_dx = 0.0
    st.session_state.draft_dy = 0.0
    st.session_state.draft_rot90 = False
    st.session_state.add_new_mode = False
    st.session_state.new_piece_x = 0.0
    st.session_state.new_piece_y = 0.0
    st.session_state.selected_piece_idx = 0
    st.session_state.last_log_id = selected_log.log_id

selected_log.defects = st.session_state.custom_defects

with st.sidebar.expander("Stamm-Maße & Markröhre anpassen"):
    selected_log.length_mm = st.number_input("Stammlänge (mm)", 1000.0, 12000.0, float(selected_log.length_mm), 100.0)
    selected_log.bark_thickness_mm = st.number_input("Rindendicke (mm)", 0.0, 50.0, float(selected_log.bark_thickness_mm), 1.0)
    selected_log.pith_x = st.number_input("Markröhre X (mm)", -100.0, 100.0, float(selected_log.pith_x), 1.0)
    selected_log.pith_y = st.number_input("Markröhre Y (mm)", -100.0, 100.0, float(selected_log.pith_y), 1.0)

st.sidebar.header("2. Balkenauswahl & Preismatrix")
core_options = [p for p in pricing_matrix if p.category == "core"]
outer_options = [p for p in pricing_matrix if p.category == "outer"]

core_labels = [f"{p.label} ({p.price_per_m3:.0f} €/m³)" for p in core_options]
selected_core_labels = st.sidebar.multiselect(
    "Kernbalken auswählen (Schnitt 3 & 4)",
    options=core_labels,
    default=core_labels
)
selected_cores = [p for p in core_options if f"{p.label} ({p.price_per_m3:.0f} €/m³)" in selected_core_labels]

outer_labels = [f"{p.label} ({p.price_per_m3:.0f} €/m³)" for p in outer_options]
selected_outer_labels = st.sidebar.multiselect(
    "Seitenware auswählen (Schnitt 1 Links, Schnitt 2 Oben & Rest)",
    options=outer_labels,
    default=outer_labels
)
selected_outers = [p for p in outer_options if f"{p.label} ({p.price_per_m3:.0f} €/m³)" in selected_outer_labels]

with st.sidebar.expander("Preismatrix bearbeiten (€/m³)"):
    for p in pricing_matrix:
        p.price_per_m3 = st.number_input(
            f"{p.label} ({'Kern' if p.category == 'core' else 'Seite'})",
            min_value=50.0, max_value=2000.0, value=float(p.price_per_m3), step=10.0, key=f"price_{p.id}"
        )

with st.sidebar.expander("Säge-Parameter"):
    kerf_mm = st.number_input("Sägeblattbreite / Fuge (mm)", 0.0, 10.0, 3.5, 0.5)
    defect_margin = st.number_input("Sicherheitsabstand um Defekte (mm)", 0.0, 30.0, 4.0, 1.0)

# ==========================================
# OPTIMIERUNG & AUSWAHL
# ==========================================
optimizer = ValueSawmillOptimizer(kerf_mm=kerf_mm, defect_margin_mm=defect_margin)
candidate_plans = optimizer.generate_candidate_plans(
    log=selected_log,
    core_products=selected_cores,
    outer_products=selected_outers,
    weights=learner.weights
)

st.subheader("1. Schnittplan-Vorschlag wählen")
chosen_idx = st.radio(
    "Berechnete Optimierungs-Alternativen:",
    options=range(len(candidate_plans)),
    format_func=lambda i: f"{candidate_plans[i].title} — Erlös: {candidate_plans[i].total_value_eur:.2f} € | Ausbeute: {candidate_plans[i].yield_percent:.1f} %",
    horizontal=False
)
base_plan = candidate_plans[chosen_idx]

if st.session_state.last_plan_id != base_plan.plan_id:
    st.session_state.custom_pieces_override = None
    st.session_state.draft_dx = 0.0
    st.session_state.draft_dy = 0.0
    st.session_state.draft_rot90 = False
    st.session_state.add_new_mode = False
    st.session_state.new_piece_x = 0.0
    st.session_state.new_piece_y = 0.0
    st.session_state.last_plan_id = base_plan.plan_id

if st.session_state.custom_pieces_override is not None:
    override_data = st.session_state.custom_pieces_override
    active_plan = optimizer.recalculate_plan_metrics(
        log=selected_log,
        pieces=override_data["pieces"],
        cut_depths=base_plan.quadrant_depths,
        weights=learner.weights,
        plan_id="MANUAL",
        title=f"{base_plan.title} (Manuell angepasst)",
        description=override_data["description"]
    )
else:
    active_plan = base_plan

st.info(f"**Planbeschreibung:** {active_plan.description}")

# ==========================================
# HAUPTBEREICH: VISUALISIERUNG & STEUERUNG
# ==========================================
col_vis, col_ctrl = st.columns([1.45, 1.0])

with col_vis:
    piece_choices = list(range(len(active_plan.pieces)))
    if piece_choices and st.session_state.selected_piece_idx >= len(piece_choices):
        st.session_state.selected_piece_idx = 0

    all_prods = core_options + outer_options
    all_prod_labels = [f"{p.label} ({'Kern' if p.category == 'core' else 'Seite'})" for p in all_prods]

    st.markdown("**🎯 Manuelle Anpassung (Vorschau im Bild – Berechnung erst nach Submit):**")
    mode_choice = st.radio(
        "Aktion",
        ["Bestehenden Balken verschieben / 90° drehen", "Neuen Balken hinzufügen"],
        horizontal=True
    )
    st.session_state.add_new_mode = (mode_choice == "Neuen Balken hinzufügen")

    new_prod = None
    new_quad = 3
    preview_x = st.session_state.new_piece_x + st.session_state.draft_dx
    preview_y = st.session_state.new_piece_y + st.session_state.draft_dy

    if not st.session_state.add_new_mode and piece_choices:
        c_sel, c_del_btn = st.columns([3.2, 1.0])
        chosen_p = c_sel.selectbox(
            "Ausgewähltes Stück (im Bild rot umrandet)",
            options=piece_choices,
            index=st.session_state.selected_piece_idx,
            format_func=lambda i: (
                f"#{i+1}: {active_plan.pieces[i].dimension_label} "
                f"(Schnitt {active_plan.pieces[i].quadrant}) @ ({active_plan.pieces[i].x:.0f}, {active_plan.pieces[i].y:.0f})"
            )
        )
        if chosen_p != st.session_state.selected_piece_idx:
            st.session_state.selected_piece_idx = chosen_p
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
            st.session_state.draft_rot90 = False

        if c_del_btn.button("🗑️ Löschen", use_container_width=True, help="Ausgewählten Balken entfernen & neu berechnen"):
            removed_p = active_plan.pieces[st.session_state.selected_piece_idx]
            updated_list = [
                PlacedPiece(
                    x=p.x, y=p.y, width=p.width, height=p.height,
                    product=p.product, quadrant=p.quadrant,
                    grain=p.grain, hits_defect=p.hits_defect, trimmed=p.trimmed,
                    is_manual=p.is_manual, note=p.note
                )
                for idx_p, p in enumerate(active_plan.pieces) if idx_p != st.session_state.selected_piece_idx
            ]
            prev_actions = st.session_state.custom_pieces_override["actions"] if st.session_state.custom_pieces_override else []
            new_actions = prev_actions + [f"{removed_p.dimension_label} aus Schnitt {removed_p.quadrant} entfernt"]
            st.session_state.custom_pieces_override = {
                "pieces": updated_list,
                "actions": new_actions,
                "description": _build_updated_description(base_plan.description, updated_list, new_actions)
            }
            st.session_state.selected_piece_idx = 0
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
            st.session_state.draft_rot90 = False
            st.rerun()

    elif st.session_state.add_new_mode and all_prods:
        new_prod_label = st.selectbox("Balkenmaß & -größe für neuen Balken", options=all_prod_labels, key="new_p_sel")
        new_prod = all_prods[all_prod_labels.index(new_prod_label)]
        new_quad = st.selectbox(
            "Schnittphase zuordnen",
            options=[1, 2, 3, 4],
            index=2,
            format_func=lambda q: {
                1: "Schnitt 1 (Links – Seite)",
                2: "Schnitt 2 (Oben ↻90° – Seite)",
                3: "Schnitt 3 (Unten – Kern/Rest)",
                4: "Schnitt 4 (Rechts – Kern/Rest)"
            }[q],
            key="new_p_quad"
        )

        c_x, c_y = st.columns(2)
        inp_x = c_x.number_input("Start-Koordinate X (mm)", -300.0, 300.0, value=float(st.session_state.new_piece_x), step=5.0, key="inp_new_x")
        inp_y = c_y.number_input("Start-Koordinate Y (mm)", -300.0, 300.0, value=float(st.session_state.new_piece_y), step=5.0, key="inp_new_y")
        if inp_x != st.session_state.new_piece_x or inp_y != st.session_state.new_piece_y:
            st.session_state.new_piece_x = inp_x
            st.session_state.new_piece_y = inp_y
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
        preview_x = st.session_state.new_piece_x + st.session_state.draft_dx
        preview_y = st.session_state.new_piece_y + st.session_state.draft_dy

    step_mm = st.select_slider("Feinjustierung Schrittweite (mm)", options=[1.0, 2.0, 5.0, 10.0], value=5.0)
    b1, b2, b3, b4, b5, b6 = st.columns(6)
    if b1.button("⬅️ Links", use_container_width=True):
        st.session_state.draft_dx -= step_mm
        st.rerun()
    if b2.button("⬆️ Hoch", use_container_width=True):
        st.session_state.draft_dy += step_mm
        st.rerun()
    if b3.button("⬇️ Runter", use_container_width=True):
        st.session_state.draft_dy -= step_mm
        st.rerun()
    if b4.button("➡️ Rechts", use_container_width=True):
        st.session_state.draft_dx += step_mm
        st.rerun()
    if b5.button("🔄 90°", use_container_width=True):
        st.session_state.draft_rot90 = not st.session_state.draft_rot90
        st.rerun()
    if b6.button("↺ Reset", use_container_width=True):
        st.session_state.draft_dx = 0.0
        st.session_state.draft_dy = 0.0
        st.session_state.draft_rot90 = False
        st.session_state.new_piece_x = 0.0
        st.session_state.new_piece_y = 0.0
        st.rerun()

    if st.session_state.add_new_mode:
        if st.button("❌ Hinzugefügten Balken vor Berechnung entfernen", use_container_width=True):
            st.session_state.add_new_mode = False
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
            st.session_state.draft_rot90 = False
            st.session_state.new_piece_x = 0.0
            st.session_state.new_piece_y = 0.0
            st.rerun()

    new_piece_preview = None
    if st.session_state.add_new_mode and new_prod is not None:
        new_piece_preview = {
            "x": preview_x,
            "y": preview_y,
            "w": new_prod.width,
            "h": new_prod.height,
            "rot90": st.session_state.draft_rot90,
            "label": new_prod.label
        }

    fig = SawmillVisualizer.render_cross_section(
        log=selected_log,
        plan=active_plan,
        defect_margin_mm=defect_margin,
        selected_piece_idx=(st.session_state.selected_piece_idx if (piece_choices and not st.session_state.add_new_mode) else -1),
        preview_dx=(0.0 if st.session_state.add_new_mode else st.session_state.draft_dx),
        preview_dy=(0.0 if st.session_state.add_new_mode else st.session_state.draft_dy),
        preview_rotate_90=(False if st.session_state.add_new_mode else st.session_state.draft_rot90),
        new_piece_preview=new_piece_preview
    )
    st.pyplot(fig)

    if st.session_state.add_new_mode and new_prod is not None:
        pw_disp = new_prod.height if st.session_state.draft_rot90 else new_prod.width
        ph_disp = new_prod.width if st.session_state.draft_rot90 else new_prod.height
        st.caption(
            f"Vorschau neuer Balken ({int(pw_disp)}×{int(ph_disp)} mm) @ X = `{preview_x:.1f} mm`, Y = `{preview_y:.1f} mm` — noch nicht neu berechnet."
        )
    else:
        st.caption(
            f"Vorschau-Versatz: ΔX = `{st.session_state.draft_dx:+.1f} mm`, ΔY = `{st.session_state.draft_dy:+.1f} mm`, "
            f"90°-Drehung = `{'Ja' if st.session_state.draft_rot90 else 'Nein'}` — noch nicht neu berechnet."
        )

    commit_manual_to_ai = st.checkbox(
        "Manuell angepasstes Bild an den Algorithmus zur Verbesserung übergeben",
        value=False
    )

    if st.button("📤 Manuelle Anpassung berechnen & übernehmen", type="primary", use_container_width=True):
        current_list = [
            PlacedPiece(
                x=p.x, y=p.y, width=p.width, height=p.height,
                product=p.product, quadrant=p.quadrant,
                grain=p.grain, hits_defect=p.hits_defect, trimmed=p.trimmed,
                is_manual=p.is_manual, note=p.note
            )
            for p in active_plan.pieces
        ]
        prev_actions = st.session_state.custom_pieces_override["actions"] if st.session_state.custom_pieces_override else []
        action_desc = ""

        if st.session_state.add_new_mode and new_prod is not None:
            np_w = new_prod.height if st.session_state.draft_rot90 else new_prod.width
            np_h = new_prod.width if st.session_state.draft_rot90 else new_prod.height
            added_piece = PlacedPiece(
                x=round(preview_x, 2),
                y=round(preview_y, 2),
                width=round(np_w, 2),
                height=round(np_h, 2),
                product=new_prod,
                quadrant=new_quad,
                is_manual=True,
                note=f"Manuell hinzugefügt (Schnitt {new_quad})"
            )
            current_list.append(added_piece)
            action_desc = f"{added_piece.dimension_label} in Schnitt {new_quad} bei ({preview_x:.0f}, {preview_y:.0f}) hinzugefügt"
        elif current_list:
            idx = st.session_state.selected_piece_idx
            target = current_list[idx]
            old_lbl = target.dimension_label
            if st.session_state.draft_rot90:
                cx, cy = target.x + target.width / 2.0, target.y + target.height / 2.0
                nw, nh = target.height, target.width
                target.x = round((cx - nw / 2.0) + st.session_state.draft_dx, 2)
                target.y = round((cy - nh / 2.0) + st.session_state.draft_dy, 2)
                target.width, target.height = round(nw, 2), round(nh, 2)
            else:
                target.x = round(target.x + st.session_state.draft_dx, 2)
                target.y = round(target.y + st.session_state.draft_dy, 2)
            target.is_manual = True
            target.note = f"Manuell angepasst ({old_lbl} -> {target.dimension_label})"
            action_desc = f"{target.dimension_label} in Schnitt {target.quadrant} verschoben/gedreht (ΔX={st.session_state.draft_dx:+.1f}, ΔY={st.session_state.draft_dy:+.1f})"

        new_actions = prev_actions + ([action_desc] if action_desc else [])
        st.session_state.custom_pieces_override = {
            "pieces": current_list,
            "actions": new_actions,
            "description": _build_updated_description(base_plan.description, current_list, new_actions)
        }
        st.session_state.submitted_dx = st.session_state.draft_dx
        st.session_state.submitted_dy = st.session_state.draft_dy
        st.session_state.draft_dx = 0.0
        st.session_state.draft_dy = 0.0
        st.session_state.draft_rot90 = False
        st.session_state.add_new_mode = False
        st.session_state.new_piece_x = 0.0
        st.session_state.new_piece_y = 0.0

        if commit_manual_to_ai:
            learner.record_operator_decision(
                log_id=selected_log.log_id,
                chosen_plan_title=f"{base_plan.title} (Manuell angepasst)",
                total_value_eur=active_plan.total_value_eur,
                yield_percent=active_plan.yield_percent,
                manual_shift_x=st.session_state.submitted_dx,
                manual_shift_y=st.session_state.submitted_dy,
                preference_tag="Fokus auf Kernbalken (Schnitt 3 & 4)",
                commit_to_training=True
            )
            st.success("Neu berechnet, Beschreibung aktualisiert und an das KI-Training übergeben!")
        else:
            st.info("Neu berechnet und Beschreibung aktualisiert (ohne KI-Training).")
        st.rerun()

with col_ctrl:
    st.subheader("2. Wirtschaftlichkeit & Ausbeute")
    m1, m2, m3 = st.columns(3)
    m1.metric("Gesamterlös", f"{active_plan.total_value_eur:.2f} €")
    m2.metric("Ausbeute", f"{active_plan.yield_percent:.1f} %")
    m3.metric("Volumen", f"{active_plan.total_volume_m3:.3f} m³")

    for w in active_plan.warnings:
        st.warning(w)

    phase_names = {
        1: "Schnitt 1 (Links – Seite)",
        2: "Schnitt 2 (Oben ↻90° – Seite)",
        3: "Schnitt 3 (Unten – Kern/Rest)",
        4: "Schnitt 4 (Rechts – Kern/Rest)",
    }
    summary_map = {}
    for p in active_plan.pieces:
        lbl = p.dimension_label
        key = (p.quadrant, p.product.category, lbl, p.product.price_per_m3, p.note or ("Kernbalken" if p.product.category == "core" else "Seitenware"))
        if key not in summary_map:
            summary_map[key] = {"count": 0, "grains": set(), "w": p.width, "h": p.height}
        summary_map[key]["count"] += 1
        summary_map[key]["grains"].add(p.grain)

    length_m = selected_log.length_mm / 1000.0
    rows = []
    for (q_idx, cat, lbl, price, note_txt), info in sorted(summary_map.items()):
        vol = (info["w"] * info["h"] / 1_000_000.0) * length_m * info["count"]
        rows.append({
            "Schnitt": phase_names.get(q_idx, f"Schnitt {q_idx}"),
            "Typ": "Kern" if cat == "core" else "Seite",
            "Maß": lbl,
            "Stück": info["count"],
            "Jahrringe": ", ".join(sorted(info["grains"])),
            "Beschreibung": note_txt,
            "Erlös (€)": round(vol * price, 2)
        })

    if rows:
        st.dataframe(pd.DataFrame(rows), use_container_width=True, hide_index=True)

    st.divider()

    st.subheader("3. Optionale KI-Verbesserung (Vorschlag)")
    commit_ai = st.checkbox(
        "Gewählten Vorschlag als Verbesserung für den Algorithmus übernehmen",
        value=False,
        help="Optional – nur aktivieren, wenn das Muster dauerhaft gelernt werden soll."
    )
    pref_tag = st.selectbox(
        "Lernziel",
        [
            "Maximaler Gesamtumsatz (€)",
            "Fokus auf Kernbalken (Schnitt 3 & 4)",
            "Sauberer 90°-Anschnitt (Schnitt 1 links & Schnitt 2 oben)",
            "Markröhre (Pith) sauber im Kern fassen"
        ],
        disabled=not commit_ai
    )
    if st.button("✅ Schnittplan bestätigen", use_container_width=True):
        trained = learner.record_operator_decision(
            log_id=selected_log.log_id,
            chosen_plan_title=active_plan.title,
            total_value_eur=active_plan.total_value_eur,
            yield_percent=active_plan.yield_percent,
            manual_shift_x=st.session_state.submitted_dx,
            manual_shift_y=st.session_state.submitted_dy,
            preference_tag=pref_tag,
            commit_to_training=commit_ai
        )
        if trained:
            st.success("Schnittplan bestätigt & KI-Gewichte aktualisiert!")
        else:
            st.info("Schnittplan für diesen Auftrag bestätigt (kein KI-Training).")

# ==========================================
# DEFEKT-ERFASSUNG (LIVE-NEUBERECHNUNG)
# ==========================================
st.divider()
st.subheader("4. Holzqualität & Defekte anpassen (Live-Neuberechnung)")
d1, d2, d3, d4, d5 = st.columns([1, 1, 1, 1.2, 1])
new_dx = d1.number_input("Defekt X (mm)", -250.0, 250.0, 0.0, 5.0)
new_dy = d2.number_input("Defekt Y (mm)", -250.0, 250.0, 90.0, 5.0)
new_dd = d3.number_input("Durchmesser Ø (mm)", 5.0, 150.0, 25.0, 5.0)
new_dt = d4.selectbox("Defekt-Art", ["Knot (Ast)", "Rot (Fäule)", "Crack (Riss)", "Hole (Loch)"])
if d5.button("➕ Defekt hinzufügen", use_container_width=True):
    st.session_state.custom_defects.append(Defect(new_dx, new_dy, new_dd, new_dt))
    st.session_state.custom_pieces_override = None
    st.rerun()

if st.session_state.custom_defects:
    for idx, d in enumerate(st.session_state.custom_defects):
        c_info, c_del = st.columns([4, 1])
        c_info.write(f"• **{d.defect_type}** bei X = `{d.x} mm`, Y = `{d.y} mm` (Ø `{d.diameter} mm`)")
        if c_del.button("Entfernen", key=f"del_def_{idx}"):
            st.session_state.custom_defects.pop(idx)
            st.session_state.custom_pieces_override = None
            st.rerun()