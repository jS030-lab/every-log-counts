# Sawmill Cutting Plan Prototype (1st Cut Optimization)

An interactive prototype built with **Python**, **Streamlit**, **Shapely**, **Matplotlib**, and **NumPy** to simulate and optimize the **first cut from the left** on a log cross-section for an angle-saw / multi-pass cutting workflow.

Instead of treating the first cut purely as scrap, this prototype extracts usable beams/boards directly from the left cut section, evaluates potential yield in the remaining log, creates a straight reference/support face, and adapts scoring weights based on operator feedback.

---

## Project Structure

```text
saegerei_prototyp/
├── requirements.txt       # Python dependencies
├── models.py              # Dataclasses defining logs, defects, pricing products, and cutting plans
├── generate_data.py       # Generates sample tree cross-sections (baeume.json) & pricing matrix
├── optimizer.py           # Value-based prism/cant cutting optimization & defect avoidance
├── visualizer.py          # Renders the cross-section plot, cut lines, defects, and manual previews
├── feedback_engine.py     # Manages learned weights (weights.json) & optional AI training logs
├── app.py                 # Interactive Streamlit UI (plan selection, manual arrow adjustments, feedback)
├── baeume.json            # Generated sample logs with defects & pith (created by data_generator.py)
├── preismatrix.json       # Default product dimensions & €/m³ prices (created by data_generator.py)
├── weights.json           # Learned/updated scoring weights (created when feedback is committed)
└── ai_training_log.jsonl  # Recorded operator decisions for future AI training (optional)
```

---

## Setup & Installation

Do **not** commit `.venv` or `venv` to GitLab. Each team member sets up their own local environment:

1. **Clone the repository and enter the project folder:**
   ```bash
   git clone <your-gitlab-repo-url>
   cd saegerei_prototyp
   ```

2. **Create and activate a virtual environment (optional):**
   * **Windows (PowerShell):**
     ```powershell
     python -m venv venv
     .\venv\Scripts\Activate.ps1
     ```
     *(If PowerShell blocks script execution in your session, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` first.)*
   * **macOS / Linux:**
     ```bash
     python3 -m venv venv
     source venv/bin/activate
     ```

3. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

4. **Generate synthetic tree data:**
   ```bash
   python generate_data.py
   ```
   This creates `baeume.json` with sample log cross-sections (including outer contour, bark thickness, and slight ovality/roughness).

5. **Start the Streamlit app:**
   ```bash
   python -m streamlit run app.py
   ```
   *(Using `python -m streamlit` ensures Streamlit runs inside the active virtual environment.)*

---

## How to Use the Prototype

1. **Select a log & dimensions (left sidebar):**
   * Choose one of the test logs from `baeume.json`.
   * Set the target beam/board width (`X` in mm), height (`Y` in mm), and saw kerf/blade width (in mm).
   * Toggle whether to preview potential beams in the remaining log (`Vorschau für Reststamm-Balken anzeigen`).

2. **Inspect the proposed first cut:**
   * The plot shows outer bark, usable inner wood, beams extracted from the **first cut on the left**, optional preview beams for the remaining log, and the dashed red line indicating the first cut position (`x_cut`).
   * Key metrics on the right show beam counts, estimated yield percentage, and the length of the resulting straight support face.

3. **Provide feedback so the algorithm adapts:**
   * Mark the cut as **Optimal** or select a reason why it needs adjustment and click **Adjust**.
   * Feedback updates `weights.json` (`left_yield_weight`, `right_yield_weight`, `flat_face_weight`) and immediately recalculates the cut suggestion.

---

## Notes for Team Development

* **Extending to multi-rotation passes:** Currently, `optimizer.py` focuses on optimizing the first cut on the left and estimating remaining log capacity. Subsequent 90-degree rotations (`shapely.affinity.rotate`) and multi-step cutting phases can be layered on top of this core geometry logic.
* **Resetting learned weights:** Delete `weights.json` if you want to return to the default weights.