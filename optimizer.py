import json
import os
import numpy as np
from shapely.geometry import Polygon, box

WEIGHTS_FILE = "weights.json"

def load_weights():
    default_weights = {
        "left_yield_weight": 1.2,      # Gewichtung für Balken aus dem 1. Schnitt links
        "right_yield_weight": 1.0,     # Gewichtung für Potenzial im Reststamm
        "flat_face_weight": 0.5,       # Belohnung für eine breite, stabile Auflagefläche nach dem 1. Schnitt
        "min_left_cut_depth_mm": 15.0  # Mindesttiefe für den ersten Anschnitt
    }
    if os.path.exists(WEIGHTS_FILE):
        with open(WEIGHTS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return default_weights

def save_weights(weights):
    with open(WEIGHTS_FILE, "w", encoding="utf-8") as f:
        json.dump(weights, f, indent=2)

def update_weights_from_feedback(is_optimal, reason=None):
    weights = load_weights()
    if is_optimal:
        # Leichte Bestärkung der aktuellen Parameter
        weights["flat_face_weight"] = round(min(2.0, weights["flat_face_weight"] + 0.05), 2)
    else:
        if reason == "Schnitt zu tief (zu viel Material im 1. Schnitt)":
            weights["left_yield_weight"] = round(max(0.2, weights["left_yield_weight"] - 0.25), 2)
            weights["right_yield_weight"] = round(min(2.5, weights["right_yield_weight"] + 0.2), 2)
        elif reason == "Schnitt zu flach (Auflagefläche zu klein / zu wenig Balken)":
            weights["left_yield_weight"] = round(min(2.5, weights["left_yield_weight"] + 0.25), 2)
            weights["flat_face_weight"] = round(min(2.5, weights["flat_face_weight"] + 0.25), 2)
        elif reason == "Reststamm-Ausbeute nicht optimal":
            weights["right_yield_weight"] = round(min(3.0, weights["right_yield_weight"] + 0.35), 2)
    save_weights(weights)
    return weights

def pack_boards_in_region(region_poly, board_w, board_h, kerf):
    """
    Füllt einen Bereich (Polygon) rasterbasiert mit vollständigen Balken (board_w x board_h).
    """
    if region_poly.is_empty or region_poly.area <= 0:
        return []
    
    minx, miny, maxx, maxy = region_poly.bounds
    boards = []
    
    # Von rechts nach links oder links nach rechts innerhalb des Bereichs rastern
    x = minx
    while x + board_w <= maxx + 1e-6:
        # Zentriere die vertikale Spalte optimal an der Y-Achse
        total_h = maxy - miny
        num_y = int((total_h + kerf) // (board_h + kerf))
        if num_y > 0:
            used_h = num_y * board_h + (num_y - 1) * kerf
            start_y = miny + (total_h - used_h) / 2.0
            for i in range(num_y):
                y = start_y + i * (board_h + kerf)
                candidate = box(x, y, x + board_w, y + board_h)
                # Prüfen, ob der Balken komplett im nutzbaren Holz (ohne Rinde) liegt
                if region_poly.buffer(1e-4).contains(candidate):
                    boards.append(candidate)
        x += board_w + kerf
        
    return boards

def optimize_first_cut(tree_data, board_w=15.0, board_h=8.0, kerf=2.0):
    """
    Findet die beste Position für den 1. Schnitt links (vertikale Linie bei x_cut).
    """
    outer_poly = Polygon(tree_data["points"])
    usable_poly = outer_poly.buffer(-tree_data["bark_thickness_mm"])
    
    minx, miny, maxx, maxy = usable_poly.bounds
    weights = load_weights()
    
    best_result = None
    best_score = -1e9
    
    # Wir testen Kandidaten für die 1. Schnittlinie im linken Bereich des Stamms
    # (mindestens 1 Balkenbreite tief bis maximal 45% des Stammdurchmessers)
    search_start = minx + board_w
    search_end = minx + (maxx - minx) * 0.45
    
    if search_start >= search_end:
        search_end = minx + (maxx - minx) * 0.5
        
    candidate_cuts = np.linspace(search_start, search_end, 60)
    
    for x_cut in candidate_cuts:
        # Bereich links vom 1. Schnitt (wird im 1. Schritt direkt zu Balken verarbeitet)
        left_clip = box(minx - 10, miny - 10, x_cut, maxy + 10)
        left_region = usable_poly.intersection(left_clip)
        
        # Bereich rechts vom 1. Schnitt (Reststamm für die nächsten Drehungen, abzgl. Sägefuge)
        right_clip = box(x_cut + kerf, miny - 10, maxx + 10, maxy + 10)
        right_region = usable_poly.intersection(right_clip)
        
        # Balken links einpassen (Ausrichtung an der Schnittkante x_cut nach links)
        left_boards = []
        x_curr = x_cut - board_w
        while x_curr >= minx - 1e-6:
            col_box = box(x_curr, miny, x_curr + board_w, maxy).intersection(left_region)
            if not col_box.is_empty:
                c_minx, c_miny, c_maxx, c_maxy = col_box.bounds
                span_y = c_maxy - c_miny
                count_y = int((span_y + kerf) // (board_h + kerf))
                if count_y > 0:
                    used_h = count_y * board_h + (count_y - 1) * kerf
                    y_start = c_miny + (span_y - used_h) / 2.0
                    for i in range(count_y):
                        y_pos = y_start + i * (board_h + kerf)
                        cand = box(x_curr, y_pos, x_curr + board_w, y_pos + board_h)
                        if left_region.buffer(1e-4).contains(cand):
                            left_boards.append(cand)
            x_curr -= (board_w + kerf)
            
        # Potenzielle Balken im Reststamm rechts berechnen
        right_boards = pack_boards_in_region(right_region, board_w, board_h, kerf)
        
        # Länge der entstehenden geraden Auflagefläche an der Schnittlinie x_cut
        cut_line_slice = box(x_cut - 0.1, miny, x_cut + 0.1, maxy).intersection(usable_poly)
        flat_face_length = (cut_line_slice.bounds[3] - cut_line_slice.bounds[1]) if not cut_line_slice.is_empty else 0.0
        
        # Bewertungsfunktion (Score) mit gelernten Gewichten
        score = (
            len(left_boards) * weights["left_yield_weight"] * 10.0 +
            len(right_boards) * weights["right_yield_weight"] * 10.0 +
            flat_face_length * weights["flat_face_weight"] * 0.1
        )
        
        if score > best_score:
            best_score = score
            best_result = {
                "x_cut": x_cut,
                "outer_poly": outer_poly,
                "usable_poly": usable_poly,
                "left_boards": left_boards,
                "right_boards": right_boards,
                "flat_face_length": round(flat_face_length, 1),
                "score": round(score, 2),
                "weights": weights
            }
            
    return best_result