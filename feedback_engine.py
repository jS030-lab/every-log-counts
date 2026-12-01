import json
import os
from datetime import datetime
from typing import Dict


class FeedbackLearner:
    WEIGHTS_FILE = "weights.json"
    TRAINING_LOG_FILE = "ai_training_log.jsonl"

    def __init__(self):
        self.weights = self._load_weights()

    def _load_weights(self) -> Dict[str, float]:
        default = {
            "economic_value_weight": 1.0,    # Gewichtung des Verkaufswerts (€)
            "core_priority_weight": 1.25,    # Bevorzugung hochwertiger Kernware
            "quadrant_balance_weight": 0.4,  # Gleichmäßige Ausnutzung aller 4 Dreh-Phasen
            "pith_centering_bonus": 0.35     # Bonus, wenn Markröhre im Kern eingeschlossen ist
        }
        if os.path.exists(self.WEIGHTS_FILE):
            with open(self.WEIGHTS_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        return default

    def save_weights(self):
        with open(self.WEIGHTS_FILE, "w", encoding="utf-8") as f:
            json.dump(self.weights, f, indent=2)

    def record_operator_decision(
        self,
        log_id: str,
        chosen_plan_title: str,
        total_value_eur: float,
        yield_percent: float,
        manual_shift_x: float,
        manual_shift_y: float,
        preference_tag: str,
        commit_to_training: bool
    ):
        """
        Übernimmt die Bediener-Entscheidung optional ins KI-Training.
        Bei einmaligen Sonderaufträgen (commit_to_training=False) bleiben die Gewichte unberührt.
        """
        if not commit_to_training:
            return False

        if preference_tag == "Maximaler Gesamtumsatz (€)":
            self.weights["economic_value_weight"] = round(min(2.5, self.weights["economic_value_weight"] + 0.15), 2)
        elif preference_tag == "Fokus auf Kernbalken (Center-First)":
            self.weights["core_priority_weight"] = round(min(2.5, self.weights["core_priority_weight"] + 0.15), 2)
        elif preference_tag == "Gleichmäßige 4-Quadranten-Ausnutzung":
            self.weights["quadrant_balance_weight"] = round(min(2.0, self.weights["quadrant_balance_weight"] + 0.15), 2)
        elif preference_tag == "Markröhre (Pith) sauber im Kern fassen":
            self.weights["pith_centering_bonus"] = round(min(1.5, self.weights["pith_centering_bonus"] + 0.15), 2)

        self.save_weights()

        # Trainingsdatensatz für späteres neuronales Netz mitschreiben
        sample = {
            "timestamp": datetime.now().isoformat(),
            "log_id": log_id,
            "chosen_plan": chosen_plan_title,
            "value_eur": total_value_eur,
            "yield_percent": yield_percent,
            "manual_adjustment": {"dx": manual_shift_x, "dy": manual_shift_y},
            "preference_tag": preference_tag,
            "updated_weights": self.weights
        }
        with open(self.TRAINING_LOG_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(sample, ensure_ascii=False) + "\n")

        return True