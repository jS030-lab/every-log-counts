import json
import os
import streamlit as st
import matplotlib.pyplot as plt
from matplotlib.patches import Polygon as MplPolygon
from generate_data import generate_sample_trees
from optimizer import optimize_first_cut, update_weights_from_feedback

st.set_page_config(page_title="Sägerei Schnittplan-Prototyp", layout="wide")

# Falls baeume.json noch nicht existiert, automatisch erstellen
if not os.path.exists("baeume.json"):
    generate_sample_trees()

with open("baeume.json", "r", encoding="utf-8") as f:
    trees = json.load(f)

st.title("🪵 Sägerei Prototyp: Optimierung 1. Schnitt (Winkelsäge)")
st.markdown("Simulation des **ersten Schnitts links** inkl. direkter Balkenentnahme und Reststamm-Potenzial.")

# --- SIDEBAR: Einstellungen ---
st.sidebar.header("1. Baum & Schnittmaße")
tree_names = [t["name"] for t in trees]
selected_tree_name = st.sidebar.selectbox("Test-Stamm auswählen", tree_names)
selected_tree = next(t for t in trees if t["name"] == selected_tree_name)

board_w = st.sidebar.number_input("Balkenbreite / -stärke X (mm)", min_value=5.0, max_value=100.0, value=15.0, step=1.0)
board_h = st.sidebar.number_input("Balkenhöhe Y (mm)", min_value=5.0, max_value=100.0, value=8.0, step=1.0)
kerf = st.sidebar.number_input("Sägeblattbreite / Fuge (mm)", min_value=0.0, max_value=10.0, value=2.0, step=0.5)

show_rest_preview = st.sidebar.checkbox("Vorschau für Reststamm-Balken anzeigen", value=True)

# --- OPTIMIERUNG AUSFÜHREN ---
result = optimize_first_cut(selected_tree, board_w=board_w, board_h=board_h, kerf=kerf)

# --- HAUPTBEREICH: Grafik & Kennzahlen ---
col_plot, col_info = st.columns([2, 1])

with col_plot:
    fig, ax = plt.subplots(figsize=(8, 8))
    
    # 1. Rinde (Äußeres Polygon)
    outer_coords = list(result["outer_poly"].exterior.coords)
    ax.add_patch(MplPolygon(outer_coords, closed=True, facecolor="#8B5A2B", edgecolor="#5C3A21", alpha=0.6, label="Rinde"))
    
    # 2. Nutzholz (Inneres Polygon)
    usable_coords = list(result["usable_poly"].exterior.coords)
    ax.add_patch(MplPolygon(usable_coords, closed=True, facecolor="#F5DEB3", edgecolor="#D2B48C", label="Nutzholz"))
    
    # 3. Balken aus dem 1. Schnitt (Links)
    for idx, b in enumerate(result["left_boards"]):
        b_coords = list(b.exterior.coords)
        ax.add_patch(MplPolygon(
            b_coords, closed=True, facecolor="#2E8B57", edgecolor="#14452F", linewidth=1.2,
            label="1. Schnitt: Balken (Links)" if idx == 0 else ""
        ))
        
    # 4. Optionale Vorschau für Reststamm
    if show_rest_preview:
        for idx, b in enumerate(result["right_boards"]):
            b_coords = list(b.exterior.coords)
            ax.add_patch(MplPolygon(
                b_coords, closed=True, facecolor="#4682B4", edgecolor="#1E3F5A", alpha=0.45, linewidth=0.8,
                label="Potenzial Reststamm (nach Drehung)" if idx == 0 else ""
            ))
            
    # 5. Rote Schnittlinie für den 1. Schnitt links
    minx, miny, maxx, maxy = result["outer_poly"].bounds
    ax.axvline(x=result["x_cut"], color="red", linestyle="--", linewidth=2.5, label=f"1. Schnittlinie (x = {result['x_cut']:.1f} mm)")
    
    ax.set_xlim(minx - 20, maxx + 20)
    ax.set_ylim(miny - 20, maxy + 20)
    ax.set_aspect("equal")
    ax.set_xlabel("X (mm)")
    ax.set_ylabel("Y (mm)")
    ax.set_title(f"Schnittplan-Vorschlag: {selected_tree['name']}")
    ax.legend(loc="upper right", fontsize=8)
    ax.grid(True, linestyle=":", alpha=0.4)
    
    st.pyplot(fig)

with col_info:
    st.subheader("📊 Ausbeute & Kennzahlen")
    total_boards = len(result["left_boards"]) + len(result["right_boards"])
    board_area = board_w * board_h
    total_wood_area = result["usable_poly"].area
    yield_pct = (total_boards * board_area / total_wood_area) * 100
    
    st.metric("Balken im 1. Schnitt (Links)", f"{len(result['left_boards'])} Stück")
    st.metric("Potenzial Reststamm (Rechts)", f"{len(result['right_boards'])} Stück")
    st.metric("Gesamtausbeute (Nutzholz)", f"{yield_pct:.1f} %")
    st.metric("Entstehende Auflagefläche", f"{result['flat_face_length']} mm")
    
    st.divider()
    
    # --- FEEDBACK & LERNEN ---
    st.subheader("🧠 Bediener-Feedback")
    st.write("Ist dieser 1. Schnitt für die Weiterverarbeitung optimal?")
    
    feedback_reason = st.selectbox(
        "Falls nicht optimal, warum?",
        [
            "Schnitt zu tief (zu viel Material im 1. Schnitt)",
            "Schnitt zu flach (Auflagefläche zu klein / zu wenig Balken)",
            "Reststamm-Ausbeute nicht optimal"
        ]
    )
    
    c1, c2 = st.columns(2)
    if c1.button("👍 Optimal", use_container_width=True):
        new_w = update_weights_from_feedback(is_optimal=True)
        st.success("Feedback gespeichert! Gewichtung wurde bestärkt.")
        st.rerun()
        
    if c2.button("👎 Anpassen", use_container_width=True):
        new_w = update_weights_from_feedback(is_optimal=False, reason=feedback_reason)
        st.warning("Algorithmus angepasst! Schnittplan wurde neu berechnet.")
        st.rerun()
        
    with st.expander("Aktuelle Algorithmus-Gewichte anzeigen"):
        st.json(result["weights"])