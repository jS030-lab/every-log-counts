# CANTCRAFT — Automated Angle Sawmill Cutting Plan 

**CANTCRAFT** is an interactive Streamlit application for planning, optimizing, and manually fine-tuning cutting patterns for roundwood log cross-sections in a sawmill workflow. It combines automated value- and yield-based optimization with millimeter-precise operator control.

For the iteration history and the feedback findings, see [Development Process](./prototype_development.md)

---

## Overview & Core Features

### 1. Log & Timber Quality Configuration (Sidebar)
- **Select log cross-section:** Choose an existing roundwood cross-section (`logs`) as the basis for optimization.
- **Adjust log dimensions & pith position:** Configure log length (`mm`), bark thickness (`mm`), and pith coordinates (`X` and `Y` in `mm`).

### 2. Timber Assortment & Pricing (Sidebar)
- **Select core & side lumber:** Filter available products in the `core` (core cants, e.g., Cut 3 & Cut 4) and `outer` (side lumber, e.g., Cut 1 left, Cut 2 top, and fill cuts) categories.
- **Add new assortment items:** Create custom products with category, width (`mm`), height (`mm`), matrix price (`EUR/m³`), and optional label; new items are added to the selection and persisted to `preismatrix.json`.
- **Edit prices live:** Update per-cubic-meter prices (`EUR/m³`) directly in the UI and persist changes to `preismatrix.json`.
- **Saw & tolerance settings:** Configure saw kerf width (`mm`) and defect clearance margin (`mm`).

### 3. Candidate Cutting Plans & Optimization
- **Compare optimization candidates:** Generate four candidate cutting plans based on the selected log, assortment, pricing, saw tolerances, and current optimizer weights (`learner.weights`).
- **Select a candidate plan:** Choose among calculated plans with displayed revenue (`EUR`), yield (`%`), and plan specification summary.

### 4. Cross-Section Visualization & Manual Piece Adjustment
- **Cross-section & cutting lines view:** Visualize the log cross-section, placed pieces, cutting lines, and defects.
- **Move, rotate, or remove existing pieces:** Select a piece, nudge it (`Left`, `Up`, `Down`, `Right`) using the **Nudge step (`1.0`, `2.0`, `5.0`, `10.0 mm`)** selector, rotate by `90°`, or remove it.
- **Add a new piece:** Place an additional piece with coordinates (`X`, `Y`), cutting phase (`Cut 1`–`Cut 4`), nudging, and rotation.
- **Draft preview vs. recalculation:** Adjustments remain in draft preview until you click **Calculate & apply adjustment** to apply them to the active plan and recalculate metrics.
- **Manage log defects (`Defects`):** Add and remove quality defects (such as *Knot*, *Rot*, *Crack*, and *Hole*) with position (`X`, `Y`) and diameter (`mm`), triggering live recalculation.

### 5. Economics, Cut Sequence Table & Operator Feedback
- **Economics & recovery metrics:** View **Total Revenue** (`EUR`), **Timber Yield** (`%`), and **Recovered Volume** (`m³`).
- **Cut sequence & revenue breakdown:** Inspect placed pieces grouped by cut sequence, type (`Core` / `Side`), dimensions, piece count, grain, notes, and revenue (`EUR`).
- **Approval & weight feedback:** Approve the cutting plan for the job and optionally pass decisions or manual layout adjustments to `FeedbackLearner` to update optimizer scoring weights.

---

## Project Structure

```text
prototypes/v1-streamlit/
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


1. **Clone the repository and enter the project folder:**
   ```bash
   git clone <your-gitlab-repo-url>
   cd every-log-counts/prototypes/v1-streamlit
   ```
   *(The data files are resolved relative to the scripts, so you can also run everything from the repo root, e.g. `python -m streamlit run prototypes/v1-streamlit/app.py`.)*

2. **Create and activate a virtual environment (optional):**
   * **Windows (PowerShell):**
     ```powershell
     py -m venv venv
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
   This creates `baeume.json` with sample log cross-sections (including outer contour, bark thickness, and slight ovality/roughness). This step is not required if the JSON file already exists. To generate new data, delete the existing file first.

5. **Start the Streamlit app:**
   ```bash
   python -m streamlit run app.py
   ```
   *(Using `python -m streamlit` ensures Streamlit runs inside the active virtual environment.)*
