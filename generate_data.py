import inspect
import json
from pathlib import Path
import streamlit as st
from models import Defect, PlacedPiece, TimberProduct
from generate_data import DataRepository
from optimizer import ValueSawmillOptimizer
from visualizer import SawmillVisualizer
from feedback_engine import FeedbackLearner

st.set_page_config(
    page_title="CANTCRAFT — Sawmill Cutting Plan Workstation",
    layout="wide",
    initial_sidebar_state="expanded",
)

MILL_STYLES = """
<style>
  :root {
    --mill-bg: #eceae4;
    --mill-surface: #ffffff;
    --mill-surface-alt: #f7f6f2;
    --mill-zebra: #faf9f6;
    --mill-border: #c8c3b8;
    --mill-border-strong: #a69f92;
    --mill-ink: #18181b;
    --mill-ink-muted: #4b4842;
    --mill-header-bg: #375c46;
    --mill-header-ink: #f7faf8;
    --mill-accent: #3f6e52;
    --mill-accent-hover: #345c44;
    --mill-accent-border: #2d503b;
    --mill-timber: #6e4726;
    --mill-ok-bg: #dff1e6;
    --mill-ok-ink: #134b2a;
    --mill-info-bg: #e8f2ec;
    --mill-info-ink: #1e422d;
    --mill-warn-bg: #fdf3e2;
    --mill-warn-ink: #7c2d12;
  }

  .stApp,
  [data-testid="stAppViewContainer"],
  [data-testid="stMain"],
  [data-testid="stMainBlockContainer"],
  [data-testid="stHeader"],
  [data-testid="stToolbar"],
  [data-testid="stDecoration"],
  [data-testid="stSidebar"],
  [data-testid="stSidebarContent"],
  [data-testid="stSidebarUserContent"],
  [data-testid="stVerticalBlock"],
  [data-testid="stHorizontalBlock"],
  [data-testid="stColumn"] {
    background-color: var(--mill-bg) !important;
    color: var(--mill-ink) !important;
    font-feature-settings: "tnum" 1, "lnum" 1;
  }

  .stApp,
  .stApp * {
    text-shadow: none !important;
  }

  [data-testid="stHeader"] {
    border-bottom: 1px solid var(--mill-border) !important;
  }

  [data-testid="stSidebar"] {
    border-right: 1px solid var(--mill-border) !important;
  }

  .stApp p,
  .stApp span,
  .stApp label,
  [data-testid="stMarkdownContainer"] p,
  [data-testid="stMarkdownContainer"] li,
  [data-testid="stWidgetLabel"] label,
  [data-testid="stWidgetLabel"] p,
  [data-testid="stWidgetLabel"] span {
    color: var(--mill-ink) !important;
  }

  .cantcraft-titlebar {
    background-color: var(--mill-header-bg) !important;
    color: var(--mill-header-ink) !important;
    border: 1px solid var(--mill-accent-border);
    border-radius: 4px;
    padding: 14px 20px;
    margin-bottom: 14px;
    text-align: center;
  }

  .cantcraft-titlebar h1 {
    color: var(--mill-header-ink) !important;
    font-size: 1.45rem;
    font-weight: 800;
    letter-spacing: 0.14em;
    margin: 0;
    line-height: 1.2;
  }

  .mill-section-header {
    background-color: var(--mill-surface-alt) !important;
    color: var(--mill-ink) !important;
    border: 1px solid var(--mill-border);
    border-left: 4px solid var(--mill-accent);
    border-radius: 4px;
    padding: 7px 12px;
    font-size: 0.92rem;
    font-weight: 700;
    margin: 14px 0 10px 0;
  }

  .mill-section-header-timber {
    border-left-color: var(--mill-timber);
  }

  [data-testid="stExpander"],
  [data-testid="stExpander"] details,
  [data-testid="stExpander"] summary,
  [data-testid="stExpander"] [data-testid="stExpanderDetails"] {
    background-color: var(--mill-bg) !important;
    color: var(--mill-ink) !important;
    border-color: var(--mill-border) !important;
  }

  [data-testid="stExpander"] summary {
    background-color: var(--mill-surface-alt) !important;
    border: 1px solid var(--mill-border) !important;
    border-radius: 4px !important;
  }

  [data-testid="stExpander"] summary,
  [data-testid="stExpander"] summary span,
  [data-testid="stExpander"] summary p {
    color: var(--mill-ink) !important;
    font-weight: 700 !important;
  }

  div[data-baseweb="select"],
  div[data-baseweb="select"] > div,
  div[data-baseweb="select"] > div > div,
  div[data-baseweb="select"] input,
  div[data-baseweb="select"] span,
  div[data-baseweb="select"] div[class*="placeholder"],
  div[data-baseweb="select"] div[class*="singleValue"],
  div[data-baseweb="select"] div[class*="valueContainer"] {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
  }

  div[data-baseweb="select"] > div {
    border: 1px solid var(--mill-border-strong) !important;
    border-radius: 4px !important;
  }

  div[data-baseweb="select"] svg {
    color: var(--mill-ink) !important;
    fill: var(--mill-ink) !important;
  }

  span[data-baseweb="tag"],
  div[data-baseweb="tag"] {
    background-color: var(--mill-surface-alt) !important;
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
    border: 1px solid var(--mill-border-strong) !important;
  }

  span[data-baseweb="tag"] span,
  span[data-baseweb="tag"] svg,
  div[data-baseweb="tag"] span,
  div[data-baseweb="tag"] svg {
    color: var(--mill-ink) !important;
    fill: var(--mill-ink) !important;
  }

  div[data-baseweb="popover"],
  div[data-baseweb="popover"] > div,
  div[data-baseweb="popover"] ul,
  div[data-baseweb="popover"] li,
  div[data-baseweb="menu"],
  div[data-baseweb="menu"] ul,
  div[data-baseweb="menu"] li {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
  }

  [data-testid="stNumberInput"],
  [data-testid="stNumberInput"] > div,
  [data-testid="stNumberInput"] > div > div,
  [data-testid="stNumberInput"] div[data-baseweb="input"],
  [data-testid="stNumberInput"] [data-testid="stNumberInput-container"] {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    border: 1px solid var(--mill-border-strong) !important;
    border-radius: 4px !important;
  }

  [data-testid="stNumberInput"] input {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
    border: none !important;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  [data-testid="stNumberInput"] button,
  [data-testid="stNumberInput"] [data-testid="stNumberInputStepDown"],
  [data-testid="stNumberInput"] [data-testid="stNumberInputStepUp"] {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
    border: none !important;
    border-left: 1px solid var(--mill-border) !important;
  }

  [data-testid="stNumberInput"] button:first-of-type {
    border-left: none !important;
    border-right: 1px solid var(--mill-border) !important;
  }

  [data-testid="stNumberInput"] button:hover {
    background-color: var(--mill-surface-alt) !important;
  }

  [data-testid="stNumberInput"] button svg {
    color: var(--mill-ink) !important;
    fill: var(--mill-ink) !important;
  }

  [data-testid="stRadio"] [role="radiogroup"] label > div:first-child,
  [data-testid="stRadio"] [data-baseweb="radio"] > div:first-child {
    background-color: var(--mill-surface) !important;
    border: 2px solid var(--mill-border-strong) !important;
  }

  [data-testid="stRadio"] input[type="radio"]:not(:checked) + div,
  [data-testid="stRadio"] [aria-checked="false"] > div:first-child {
    background-color: var(--mill-surface) !important;
    border-color: var(--mill-border-strong) !important;
  }

  [data-testid="stRadio"] input[type="radio"]:checked + div,
  [data-testid="stRadio"] [aria-checked="true"] > div:first-child {
    background-color: var(--mill-accent) !important;
    border-color: var(--mill-accent) !important;
  }

  [data-testid="stCheckbox"] label > div:first-child,
  [data-testid="stCheckbox"] [data-baseweb="checkbox"] > div:first-child,
  [data-testid="stCheckbox"] span[role="checkbox"] {
    background-color: var(--mill-surface) !important;
    border: 2px solid var(--mill-border-strong) !important;
  }

  [data-testid="stCheckbox"] input[type="checkbox"]:checked + div,
  [data-testid="stCheckbox"] [aria-checked="true"] > div:first-child,
  [data-testid="stCheckbox"] span[aria-checked="true"] {
    background-color: var(--mill-accent) !important;
    border-color: var(--mill-accent) !important;
  }

  [data-testid="stSlider"] [data-testid="stTickBarMin"],
  [data-testid="stSlider"] [data-testid="stTickBarMax"],
  [data-testid="stSlider"] div[data-testid="stThumbValue"] {
    color: var(--mill-ink) !important;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .mill-plan-banner {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    border: 1px solid var(--mill-border);
    border-radius: 4px;
    padding: 10px 14px;
    margin-bottom: 12px;
    font-size: 0.86rem;
    line-height: 1.45;
  }

  .mill-status {
    border-radius: 4px;
    padding: 8px 12px;
    font-size: 0.84rem;
    margin: 8px 0;
    border: 1px solid var(--mill-border);
    font-variant-numeric: tabular-nums;
  }

  .mill-status-info {
    background-color: var(--mill-info-bg) !important;
    color: var(--mill-info-ink) !important;
    border-color: #a8cbb7;
  }

  .mill-status-ok {
    background-color: var(--mill-ok-bg) !important;
    color: var(--mill-ok-ink) !important;
    border-color: #8bc4a3;
  }

  .mill-status-warn {
    background-color: var(--mill-warn-bg) !important;
    color: var(--mill-warn-ink) !important;
    border-color: #e0b26b;
  }

  /* Metric cards: keep units visible without truncation */
  [data-testid="stMetric"] {
    background-color: var(--mill-surface) !important;
    border: 1px solid var(--mill-border) !important;
    border-radius: 4px;
    padding: 10px 10px;
    min-width: 0;
  }

  [data-testid="stMetricLabel"] label,
  [data-testid="stMetricLabel"] p,
  [data-testid="stMetricLabel"] span {
    color: var(--mill-ink-muted) !important;
    font-weight: 600;
    font-size: 0.78rem;
  }

  [data-testid="stMetricValue"],
  [data-testid="stMetricValue"] > div,
  [data-testid="stMetricValue"] [data-testid="stMarkdownContainer"] p {
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    font-size: 1.05rem !important;
    line-height: 1.25 !important;
    white-space: normal !important;
    overflow: visible !important;
    text-overflow: clip !important;
    word-break: break-word;
  }

  [data-testid="stBaseButton-secondary"],
  button[data-testid="baseButton-secondary"],
  .stButton > button {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
    border: 1px solid var(--mill-border-strong) !important;
    border-radius: 4px !important;
    font-weight: 600 !important;
    font-variant-numeric: tabular-nums;
  }

  [data-testid="stBaseButton-secondary"] *,
  button[data-testid="baseButton-secondary"] *,
  .stButton > button * {
    color: var(--mill-ink) !important;
    -webkit-text-fill-color: var(--mill-ink) !important;
  }

  [data-testid="stBaseButton-secondary"]:hover,
  button[data-testid="baseButton-secondary"]:hover,
  .stButton > button:hover {
    background-color: var(--mill-surface-alt) !important;
    border-color: var(--mill-accent) !important;
  }

  [data-testid="stBaseButton-primary"],
  button[data-testid="baseButton-primary"],
  .stButton > button[kind="primary"] {
    background-color: var(--mill-accent) !important;
    color: #ffffff !important;
    -webkit-text-fill-color: #ffffff !important;
    border: 1px solid var(--mill-accent-border) !important;
  }

  [data-testid="stBaseButton-primary"] *,
  button[data-testid="baseButton-primary"] *,
  .stButton > button[kind="primary"] * {
    color: #ffffff !important;
    -webkit-text-fill-color: #ffffff !important;
  }

  [data-testid="stBaseButton-primary"]:hover,
  button[data-testid="baseButton-primary"]:hover,
  .stButton > button[kind="primary"]:hover {
    background-color: var(--mill-accent-hover) !important;
  }

  /* Unified data table styling for Cut Sequence and Defects */
  .mill-table-wrap {
    background-color: var(--mill-surface) !important;
    border: 1px solid var(--mill-border);
    border-radius: 4px;
    overflow-x: auto;
    margin-bottom: 10px;
  }

  table.mill-table {
    width: 100%;
    border-collapse: collapse;
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    font-size: 0.82rem;
    font-variant-numeric: tabular-nums;
  }

  table.mill-table th {
    background-color: var(--mill-header-bg) !important;
    color: var(--mill-header-ink) !important;
    font-weight: 700;
    text-align: left;
    padding: 8px 10px;
    border-bottom: 1px solid var(--mill-accent-border);
    white-space: nowrap;
  }

  table.mill-table td {
    background-color: var(--mill-surface) !important;
    color: var(--mill-ink) !important;
    padding: 7px 10px;
    border-bottom: 1px solid #e6e2d8;
    vertical-align: middle;
  }

  table.mill-table tbody tr:nth-child(even) td {
    background-color: var(--mill-zebra) !important;
  }

  table.mill-table tbody tr:hover td {
    background-color: #eaf2ed !important;
  }

  table.mill-table tfoot td {
    background-color: var(--mill-surface-alt) !important;
    color: var(--mill-ink) !important;
    font-weight: 700;
    padding: 8px 10px;
    border-top: 2px solid var(--mill-border-strong);
  }

  table.mill-table td.num,
  table.mill-table th.num,
  table.mill-table tfoot td.num {
    text-align: right;
  }

  .type-pill {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 3px;
    font-size: 0.75rem;
    font-weight: 700;
    border: 1px solid transparent;
  }

  .type-core {
    background-color: #fdf3d7;
    color: #5c3a14 !important;
    border-color: #e0c378;
  }

  .type-side {
    background-color: #e6f0ea;
    color: #1c4732 !important;
    border-color: #b2cebe;
  }

  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
      animation: none !important;
    }
  }
</style>
"""

st.markdown(MILL_STYLES, unsafe_allow_html=True)


def _product_init_params(prod_cls=TimberProduct) -> list[str]:
    return [k for k in inspect.signature(prod_cls.__init__).parameters.keys() if k != "self"]


def _find_pricing_matrix_json_path() -> Path:
    project_root = Path(__file__).resolve().parent
    search_dirs = [project_root, project_root / "data", project_root / "assets", project_root / "config"]
    for sdir in search_dirs:
        if not sdir.exists():
            continue
        candidate = sdir / "preismatrix.json"
        if candidate.exists():
            return candidate
    return project_root / "preismatrix.json"


def _sanitize_pricing_matrix_json_file() -> None:
    target_path = _find_pricing_matrix_json_path()
    if not target_path.exists():
        return
    init_param_set = set(_product_init_params(TimberProduct))
    try:
        raw = json.loads(target_path.read_text(encoding="utf-8"))
    except Exception:
        return

    def _clean_list(items: list) -> tuple[list, bool]:
        changed = False
        cleaned = []
        for entry in items:
            if isinstance(entry, dict):
                filtered = {k: v for k, v in entry.items() if k in init_param_set}
                if len(filtered) != len(entry):
                    changed = True
                cleaned.append(filtered)
            else:
                cleaned.append(entry)
        return cleaned, changed

    if isinstance(raw, list):
        cleaned_items, changed = _clean_list(raw)
        payload = cleaned_items
    elif isinstance(raw, dict):
        changed = False
        payload = dict(raw)
        for key in ("pricing_matrix", "price_matrix", "preismatrix", "items", "products"):
            if isinstance(raw.get(key), list):
                cleaned_items, sub_changed = _clean_list(raw[key])
                payload[key] = cleaned_items
                changed = sub_changed
                break
    else:
        return

    if changed:
        tmp_path = target_path.with_suffix(target_path.suffix + ".tmp")
        tmp_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp_path.replace(target_path)


_sanitize_pricing_matrix_json_file()

logs = DataRepository.load_logs()
base_pricing_matrix = DataRepository.load_pricing_matrix()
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
    "custom_products": None,
    "custom_prices": None,
    "selected_core_ids": None,
    "selected_outer_ids": None,
    "last_log_id": None,
    "last_plan_id": None,
    "feedback_status": None,
}
for k, v in defaults.items():
    if k not in st.session_state:
        st.session_state[k] = v

if st.session_state.custom_products is None:
    st.session_state.custom_products = list(base_pricing_matrix)
if st.session_state.custom_prices is None:
    st.session_state.custom_prices = {p.id: float(p.price_per_m3) for p in base_pricing_matrix}
if st.session_state.selected_core_ids is None:
    st.session_state.selected_core_ids = [p.id for p in base_pricing_matrix if p.category == "core"]
if st.session_state.selected_outer_ids is None:
    st.session_state.selected_outer_ids = [p.id for p in base_pricing_matrix if p.category == "outer"]

pricing_matrix = list(st.session_state.custom_products)
for p in pricing_matrix:
    if p.id in st.session_state.custom_prices:
        p.price_per_m3 = float(st.session_state.custom_prices[p.id])


def _build_product(
    template_prod,
    item_id: str,
    category: str,
    width: float,
    height: float,
    price_per_m3: float,
    label_text: str,
):
    prod_cls = type(template_prod) if template_prod is not None else TimberProduct
    init_params = _product_init_params(prod_cls)
    init_param_set = set(init_params)

    candidates = vars(template_prod).copy() if template_prod is not None else {}
    candidates.update(
        {
            "id": item_id,
            "category": category,
            "width": float(width),
            "height": float(height),
            "price_per_m3": float(price_per_m3),
        }
    )
    if "label" in init_param_set:
        candidates["label"] = label_text
    if "name" in init_param_set:
        candidates["name"] = label_text

    kwargs = {k: v for k, v in candidates.items() if k in init_param_set}
    obj = prod_cls(**kwargs)
    if "label" not in init_param_set and hasattr(obj, "_label"):
        try:
            setattr(obj, "_label", label_text)
        except Exception:
            pass
    return obj


def _persist_pricing_matrix_to_json(products: list) -> tuple[bool, str]:
    target_path = _find_pricing_matrix_json_path()
    init_param_set = set(_product_init_params(type(products[0]) if products else TimberProduct))

    existing_raw = None
    existing_items = []
    if target_path.exists():
        try:
            existing_raw = json.loads(target_path.read_text(encoding="utf-8"))
            if isinstance(existing_raw, list):
                existing_items = existing_raw
            elif isinstance(existing_raw, dict):
                for key in ("pricing_matrix", "price_matrix", "preismatrix", "items", "products"):
                    if isinstance(existing_raw.get(key), list):
                        existing_items = existing_raw[key]
                        break
        except Exception:
            existing_raw = None
            existing_items = []

    allowed_keys = set(init_param_set)
    if existing_items and isinstance(existing_items[0], dict):
        sample_keys = [k for k in existing_items[0].keys() if k in init_param_set]
        if sample_keys:
            allowed_keys = set(sample_keys)

    serialized_items = []
    for p in products:
        prod_vars = vars(p)
        full_entry = {
            "id": p.id,
            "category": p.category,
            "width": float(p.width),
            "height": float(p.height),
            "price_per_m3": float(p.price_per_m3),
        }
        if "label" in init_param_set:
            full_entry["label"] = p.label
        if "name" in init_param_set:
            full_entry["name"] = p.label
        for k, v in prod_vars.items():
            if not k.startswith("_") and k not in full_entry:
                full_entry[k] = v

        entry = {k: v for k, v in full_entry.items() if k in allowed_keys}
        serialized_items.append(entry)

    if isinstance(existing_raw, dict):
        for key in ("pricing_matrix", "price_matrix", "preismatrix", "items", "products"):
            if isinstance(existing_raw.get(key), list):
                payload = {**existing_raw, key: serialized_items}
                break
        else:
            payload = serialized_items
    else:
        payload = serialized_items

    try:
        target_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = target_path.with_suffix(target_path.suffix + ".tmp")
        tmp_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp_path.replace(target_path)
        return True, f"Saved to {target_path.name}."
    except Exception as exc:
        return False, f"Failed to write {target_path.name}: {exc}"


def _format_product_label(p) -> str:
    return f"{p.label} ({p.price_per_m3:.0f} EUR/m3)"


def _build_updated_description(base_desc: str, pieces: list, manual_actions: list) -> str:
    core_cnt = sum(1 for p in pieces if p.product.category == "core")
    outer_cnt = sum(1 for p in pieces if p.product.category == "outer")
    parts = [
        base_desc,
        f"Current piece count: {core_cnt} core pieces, {outer_cnt} side pieces.",
    ]
    if manual_actions:
        parts.append("Manual adjustments: " + "; ".join(manual_actions) + ".")
    return " ".join(parts)


st.markdown(
    """
    <div class="cantcraft-titlebar">
      <h1>CANTCRAFT</h1>
    </div>
    """,
    unsafe_allow_html=True,
)

# ==========================================
# SIDEBAR: LOG PARAMETERS, PRODUCT SELECTION & PRICING
# ==========================================
st.sidebar.markdown('<div class="mill-section-header">1. Log & Timber Quality</div>', unsafe_allow_html=True)

if not logs:
    st.error("No log cross-sections available in data source.")
    st.stop()

selected_log_name = st.sidebar.selectbox(
    "Select log cross-section",
    [l.name for l in logs],
    help="Choose the log cross-section for cutting optimization.",
)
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
    st.session_state.last_plan_id = None
    st.session_state.feedback_status = None

selected_log.defects = st.session_state.custom_defects

with st.sidebar.expander("Log dimensions & pith position", expanded=False):
    selected_log.length_mm = st.number_input(
        "Log length (mm)", 1000.0, 12000.0, float(selected_log.length_mm), 100.0
    )
    selected_log.bark_thickness_mm = st.number_input(
        "Bark thickness (mm)", 0.0, 50.0, float(selected_log.bark_thickness_mm), 1.0
    )
    selected_log.pith_x = st.number_input(
        "Pith X coordinate (mm)", -100.0, 100.0, float(selected_log.pith_x), 1.0
    )
    selected_log.pith_y = st.number_input(
        "Pith Y coordinate (mm)", -100.0, 100.0, float(selected_log.pith_y), 1.0
    )

st.sidebar.markdown(
    '<div class="mill-section-header mill-section-header-timber">2. Timber Assortment & Pricing</div>',
    unsafe_allow_html=True,
)
core_options = [p for p in pricing_matrix if p.category == "core"]
outer_options = [p for p in pricing_matrix if p.category == "outer"]

core_label_to_id = {_format_product_label(p): p.id for p in core_options}
core_id_to_label = {p.id: _format_product_label(p) for p in core_options}
default_core_labels = [
    core_id_to_label[pid] for pid in st.session_state.selected_core_ids if pid in core_id_to_label
]
selected_core_labels = st.sidebar.multiselect(
    "Core cants (Cut 3 & Cut 4)",
    options=list(core_label_to_id.keys()),
    default=default_core_labels,
)
st.session_state.selected_core_ids = [core_label_to_id[lbl] for lbl in selected_core_labels if lbl in core_label_to_id]
selected_cores = [p for p in core_options if p.id in st.session_state.selected_core_ids]

outer_label_to_id = {_format_product_label(p): p.id for p in outer_options}
outer_id_to_label = {p.id: _format_product_label(p) for p in outer_options}
default_outer_labels = [
    outer_id_to_label[pid] for pid in st.session_state.selected_outer_ids if pid in outer_id_to_label
]
selected_outer_labels = st.sidebar.multiselect(
    "Side lumber (Cut 1 left, Cut 2 top & fill)",
    options=list(outer_label_to_id.keys()),
    default=default_outer_labels,
)
st.session_state.selected_outer_ids = [outer_label_to_id[lbl] for lbl in selected_outer_labels if lbl in outer_label_to_id]
selected_outers = [p for p in outer_options if p.id in st.session_state.selected_outer_ids]

with st.sidebar.expander("Add assortment item", expanded=False):
    new_item_cat_label = st.selectbox(
        "Category",
        ["Core cant (core)", "Side lumber (outer)"],
        key="new_assort_cat",
    )
    new_item_cat = "core" if new_item_cat_label.startswith("Core") else "outer"

    nc1, nc2 = st.columns(2)
    new_item_w = nc1.number_input(
        "Width (mm)", min_value=10.0, max_value=500.0, value=100.0, step=5.0, key="new_assort_w"
    )
    new_item_h = nc2.number_input(
        "Height (mm)", min_value=10.0, max_value=500.0, value=100.0, step=5.0, key="new_assort_h"
    )
    new_item_price = st.number_input(
        "Matrix price (EUR/m3)",
        min_value=50.0,
        max_value=2000.0,
        value=320.0 if new_item_cat == "core" else 240.0,
        step=10.0,
        key="new_assort_price",
    )
    new_item_label = st.text_input(
        "Label (optional)",
        value="",
        placeholder=f"{int(new_item_w)}x{int(new_item_h)} mm",
        key="new_assort_label",
    )

    if st.button("Add to assortment & price matrix", use_container_width=True, key="add_assort_btn"):
        template_prod = (
            core_options[0] if (new_item_cat == "core" and core_options)
            else (outer_options[0] if outer_options else (pricing_matrix[0] if pricing_matrix else None))
        )
        clean_label = new_item_label.strip() or f"{int(new_item_w)}x{int(new_item_h)} mm"
        existing_ids = {p.id for p in st.session_state.custom_products}
        base_id = f"custom_{new_item_cat}_{int(new_item_w)}_{int(new_item_h)}"
        item_id = base_id
        counter = 2
        while item_id in existing_ids:
            item_id = f"{base_id}_{counter}"
            counter += 1

        new_prod_obj = _build_product(
            template_prod=template_prod,
            item_id=item_id,
            category=new_item_cat,
            width=float(new_item_w),
            height=float(new_item_h),
            price_per_m3=float(new_item_price),
            label_text=clean_label,
        )
        st.session_state.custom_products.append(new_prod_obj)
        st.session_state.custom_prices[item_id] = float(new_item_price)

        if new_item_cat == "core":
            if item_id not in st.session_state.selected_core_ids:
                st.session_state.selected_core_ids.append(item_id)
        else:
            if item_id not in st.session_state.selected_outer_ids:
                st.session_state.selected_outer_ids.append(item_id)

        ok_json, json_msg = _persist_pricing_matrix_to_json(st.session_state.custom_products)
        st.session_state.custom_pieces_override = None
        st.session_state.last_plan_id = None
        st.session_state.feedback_status = (
            "ok" if ok_json else "warn",
            f"Added '{clean_label}' ({new_item_cat}, {new_item_price:.0f} EUR/m3) & re-optimized. {json_msg}",
        )
        st.rerun()

with st.sidebar.expander("Price matrix (EUR/m3)", expanded=False):
    price_changed = False
    for p in pricing_matrix:
        updated_price = st.number_input(
            f"{p.label} ({'Core' if p.category == 'core' else 'Side'})",
            min_value=50.0,
            max_value=2000.0,
            value=float(p.price_per_m3),
            step=10.0,
            key=f"price_{p.id}",
        )
        if float(updated_price) != float(p.price_per_m3):
            price_changed = True
        p.price_per_m3 = float(updated_price)
        st.session_state.custom_prices[p.id] = float(updated_price)
    if price_changed:
        _persist_pricing_matrix_to_json(pricing_matrix)

with st.sidebar.expander("Saw & tolerance settings", expanded=False):
    kerf_mm = st.number_input("Saw kerf width (mm)", 0.0, 10.0, 3.5, 0.5)
    defect_margin = st.number_input("Defect clearance margin (mm)", 0.0, 30.0, 4.0, 1.0)

# ==========================================
# OPTIMIZATION & CANDIDATE SELECTION
# ==========================================
optimizer = ValueSawmillOptimizer(kerf_mm=kerf_mm, defect_margin_mm=defect_margin)
candidate_plans = optimizer.generate_candidate_plans(
    log=selected_log,
    core_products=selected_cores,
    outer_products=selected_outers,
    weights=learner.weights,
)

st.markdown('<div class="mill-section-header">1. Candidate Cutting Plan Selection</div>', unsafe_allow_html=True)
chosen_idx = st.radio(
    "Calculated optimization candidates",
    options=range(len(candidate_plans)),
    format_func=lambda i: (
        f"{candidate_plans[i].title}  |  Revenue: {candidate_plans[i].total_value_eur:.2f} EUR  |  "
        f"Yield: {candidate_plans[i].yield_percent:.1f} %"
    ),
    horizontal=False,
    label_visibility="collapsed",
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
        title=f"{base_plan.title} (Manually Adjusted)",
        description=override_data["description"],
    )
else:
    active_plan = base_plan

st.markdown(
    f'<div class="mill-plan-banner"><strong>Active Plan Specification:</strong> {active_plan.description}</div>',
    unsafe_allow_html=True,
)

# ==========================================
# MAIN WORKSPACE: GRAPHIC FIRST, MANUAL ADJUSTMENT BELOW GRAPHIC
# ==========================================
col_vis, col_ctrl = st.columns([1.45, 1.0], gap="large")

with col_vis:
    piece_choices = list(range(len(active_plan.pieces)))
    if piece_choices and st.session_state.selected_piece_idx >= len(piece_choices):
        st.session_state.selected_piece_idx = 0

    all_prods = core_options + outer_options
    all_prod_labels = [f"{p.label} ({'Core' if p.category == 'core' else 'Side'})" for p in all_prods]

    mode_choice = st.session_state.get("mode_choice_radio", "Move or rotate existing piece")
    st.session_state.add_new_mode = mode_choice == "Add new piece"

    new_prod = None
    new_quad = 3
    if st.session_state.add_new_mode and all_prods:
        sel_lbl = st.session_state.get("new_p_sel", all_prod_labels[0])
        if sel_lbl in all_prod_labels:
            new_prod = all_prods[all_prod_labels.index(sel_lbl)]
        new_quad = st.session_state.get("new_p_quad", 3)

    preview_x = st.session_state.new_piece_x + st.session_state.draft_dx
    preview_y = st.session_state.new_piece_y + st.session_state.draft_dy

    new_piece_preview = None
    if st.session_state.add_new_mode and new_prod is not None:
        new_piece_preview = {
            "x": preview_x,
            "y": preview_y,
            "w": new_prod.width,
            "h": new_prod.height,
            "rot90": st.session_state.draft_rot90,
            "label": new_prod.label,
        }

    st.markdown('<div class="mill-section-header">Cross-Section & Cutting Lines</div>', unsafe_allow_html=True)
    fig = SawmillVisualizer.render_cross_section(
        log=selected_log,
        plan=active_plan,
        defect_margin_mm=defect_margin,
        selected_piece_idx=(
            st.session_state.selected_piece_idx
            if (piece_choices and not st.session_state.add_new_mode)
            else -1
        ),
        preview_dx=(0.0 if st.session_state.add_new_mode else st.session_state.draft_dx),
        preview_dy=(0.0 if st.session_state.add_new_mode else st.session_state.draft_dy),
        preview_rotate_90=(False if st.session_state.add_new_mode else st.session_state.draft_rot90),
        new_piece_preview=new_piece_preview,
    )
    st.pyplot(fig, use_container_width=True)

    st.markdown(
        '<div class="mill-section-header mill-section-header-timber">Manual Piece Adjustment (Preview Below Graphic Until Calculated)</div>',
        unsafe_allow_html=True,
    )
    st.radio(
        "Adjustment mode",
        ["Move or rotate existing piece", "Add new piece"],
        horizontal=True,
        key="mode_choice_radio",
        label_visibility="collapsed",
    )
    st.session_state.add_new_mode = st.session_state.mode_choice_radio == "Add new piece"

    if not st.session_state.add_new_mode and piece_choices:
        c_sel, c_del_btn = st.columns([3.4, 1.0])
        chosen_p = c_sel.selectbox(
            "Selected piece (outlined in red on cross-section)",
            options=piece_choices,
            index=st.session_state.selected_piece_idx,
            format_func=lambda i: (
                f"#{i + 1}: {active_plan.pieces[i].dimension_label} "
                f"(Cut {active_plan.pieces[i].quadrant}) @ ({active_plan.pieces[i].x:.0f}, {active_plan.pieces[i].y:.0f})"
            ),
        )
        if chosen_p != st.session_state.selected_piece_idx:
            st.session_state.selected_piece_idx = chosen_p
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
            st.session_state.draft_rot90 = False

        if c_del_btn.button("Remove piece", use_container_width=True, help="Remove selected piece and recalculate plan"):
            removed_p = active_plan.pieces[st.session_state.selected_piece_idx]
            updated_list = [
                PlacedPiece(
                    x=p.x,
                    y=p.y,
                    width=p.width,
                    height=p.height,
                    product=p.product,
                    quadrant=p.quadrant,
                    grain=p.grain,
                    hits_defect=p.hits_defect,
                    trimmed=p.trimmed,
                    is_manual=p.is_manual,
                    note=p.note,
                )
                for idx_p, p in enumerate(active_plan.pieces)
                if idx_p != st.session_state.selected_piece_idx
            ]
            prev_actions = (
                st.session_state.custom_pieces_override["actions"]
                if st.session_state.custom_pieces_override
                else []
            )
            new_actions = prev_actions + [
                f"Removed {removed_p.dimension_label} from Cut {removed_p.quadrant}"
            ]
            st.session_state.custom_pieces_override = {
                "pieces": updated_list,
                "actions": new_actions,
                "description": _build_updated_description(base_plan.description, updated_list, new_actions),
            }
            st.session_state.selected_piece_idx = 0
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
            st.session_state.draft_rot90 = False
            st.rerun()

    elif st.session_state.add_new_mode and all_prods:
        new_prod_label = st.selectbox("Piece dimensions", options=all_prod_labels, key="new_p_sel")
        new_prod = all_prods[all_prod_labels.index(new_prod_label)]
        new_quad = st.selectbox(
            "Assign to cutting phase",
            options=[1, 2, 3, 4],
            index=2,
            format_func=lambda q: {
                1: "Cut 1 (Left - Side lumber)",
                2: "Cut 2 (Top 90 deg - Side lumber)",
                3: "Cut 3 (Bottom - Primary core / side fill)",
                4: "Cut 4 (Right - Primary core / side fill)",
            }[q],
            key="new_p_quad",
        )

        c_x, c_y = st.columns(2)
        inp_x = c_x.number_input(
            "Coordinate X (mm)", -300.0, 300.0, value=float(st.session_state.new_piece_x), step=5.0, key="inp_new_x"
        )
        inp_y = c_y.number_input(
            "Coordinate Y (mm)", -300.0, 300.0, value=float(st.session_state.new_piece_y), step=5.0, key="inp_new_y"
        )
        if inp_x != st.session_state.new_piece_x or inp_y != st.session_state.new_piece_y:
            st.session_state.new_piece_x = inp_x
            st.session_state.new_piece_y = inp_y
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
            st.rerun()

    step_mm = st.select_slider("Nudge step (mm)", options=[1.0, 2.0, 5.0, 10.0], value=5.0)
    b1, b2, b3, b4, b5, b6 = st.columns(6)
    if b1.button("Left", use_container_width=True):
        st.session_state.draft_dx -= step_mm
        st.rerun()
    if b2.button("Up", use_container_width=True):
        st.session_state.draft_dy += step_mm
        st.rerun()
    if b3.button("Down", use_container_width=True):
        st.session_state.draft_dy -= step_mm
        st.rerun()
    if b4.button("Right", use_container_width=True):
        st.session_state.draft_dx += step_mm
        st.rerun()
    if b5.button("Rotate 90", use_container_width=True):
        st.session_state.draft_rot90 = not st.session_state.draft_rot90
        st.rerun()
    if b6.button("Reset draft", use_container_width=True):
        st.session_state.draft_dx = 0.0
        st.session_state.draft_dy = 0.0
        st.session_state.draft_rot90 = False
        st.session_state.new_piece_x = 0.0
        st.session_state.new_piece_y = 0.0
        st.rerun()

    if st.session_state.add_new_mode:
        if st.button("Discard added piece before calculation", use_container_width=True):
            st.session_state.add_new_mode = False
            st.session_state.draft_dx = 0.0
            st.session_state.draft_dy = 0.0
            st.session_state.draft_rot90 = False
            st.session_state.new_piece_x = 0.0
            st.session_state.new_piece_y = 0.0
            st.rerun()

    preview_x = st.session_state.new_piece_x + st.session_state.draft_dx
    preview_y = st.session_state.new_piece_y + st.session_state.draft_dy

    if st.session_state.add_new_mode and new_prod is not None:
        pw_disp = new_prod.height if st.session_state.draft_rot90 else new_prod.width
        ph_disp = new_prod.width if st.session_state.draft_rot90 else new_prod.height
        st.markdown(
            f'<div class="mill-status mill-status-info">'
            f'Draft preview: {int(pw_disp)}x{int(ph_disp)} mm at X = {preview_x:.1f} mm, Y = {preview_y:.1f} mm '
            f'(pending calculation).</div>',
            unsafe_allow_html=True,
        )
    else:
        st.markdown(
            f'<div class="mill-status mill-status-info">'
            f'Draft offset: dX = {st.session_state.draft_dx:+.1f} mm, dY = {st.session_state.draft_dy:+.1f} mm, '
            f'90 deg rotation = {"Yes" if st.session_state.draft_rot90 else "No"} (pending calculation).</div>',
            unsafe_allow_html=True,
        )

    commit_manual_to_ai = st.checkbox(
        "Pass manually adjusted layout to optimization weight feedback",
        value=False,
    )

    if st.button("Calculate & apply adjustment", type="primary", use_container_width=True):
        current_list = [
            PlacedPiece(
                x=p.x,
                y=p.y,
                width=p.width,
                height=p.height,
                product=p.product,
                quadrant=p.quadrant,
                grain=p.grain,
                hits_defect=p.hits_defect,
                trimmed=p.trimmed,
                is_manual=p.is_manual,
                note=p.note,
            )
            for p in active_plan.pieces
        ]
        prev_actions = (
            st.session_state.custom_pieces_override["actions"]
            if st.session_state.custom_pieces_override
            else []
        )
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
                note=f"Manually added (Cut {new_quad})",
            )
            current_list.append(added_piece)
            action_desc = (
                f"Added {added_piece.dimension_label} in Cut {new_quad} "
                f"at ({preview_x:.0f}, {preview_y:.0f})"
            )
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
            target.note = f"Manually adjusted ({old_lbl} -> {target.dimension_label})"
            action_desc = (
                f"Adjusted {target.dimension_label} in Cut {target.quadrant} "
                f"(dX={st.session_state.draft_dx:+.1f}, dY={st.session_state.draft_dy:+.1f})"
            )

        new_actions = prev_actions + ([action_desc] if action_desc else [])
        st.session_state.custom_pieces_override = {
            "pieces": current_list,
            "actions": new_actions,
            "description": _build_updated_description(base_plan.description, current_list, new_actions),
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
                chosen_plan_title=f"{base_plan.title} (Manually Adjusted)",
                total_value_eur=active_plan.total_value_eur,
                yield_percent=active_plan.yield_percent,
                manual_shift_x=st.session_state.submitted_dx,
                manual_shift_y=st.session_state.submitted_dy,
                preference_tag="Focus on core cants (Cut 3 & Cut 4)",
                commit_to_training=True,
            )
            st.session_state.feedback_status = (
                "ok",
                "Plan recalculated, description updated, and recorded for weight feedback.",
            )
        else:
            st.session_state.feedback_status = (
                "info",
                "Plan recalculated and description updated for this job.",
            )
        st.rerun()

with col_ctrl:
    st.markdown('<div class="mill-section-header">2. Economics & Recovery Metrics</div>', unsafe_allow_html=True)
    m1, m2, m3 = st.columns(3)
    m1.metric("Total Revenue", f"{active_plan.total_value_eur:.2f} EUR")
    m2.metric("Timber Yield", f"{active_plan.yield_percent:.1f} %")
    m3.metric("Recovered Volume", f"{active_plan.total_volume_m3:.3f} m3")

    for w in active_plan.warnings:
        st.markdown(f'<div class="mill-status mill-status-warn">{w}</div>', unsafe_allow_html=True)

    if st.session_state.feedback_status:
        st_kind, st_msg = st.session_state.feedback_status
        st.markdown(f'<div class="mill-status mill-status-{st_kind}">{st_msg}</div>', unsafe_allow_html=True)

    phase_names = {
        1: "Cut 1 (Left - Side)",
        2: "Cut 2 (Top 90 deg - Side)",
        3: "Cut 3 (Bottom - Core/Side)",
        4: "Cut 4 (Right - Core/Side)",
    }
    summary_map = {}
    for p in active_plan.pieces:
        lbl = p.dimension_label
        key = (
            p.quadrant,
            p.product.category,
            lbl,
            p.product.price_per_m3,
            p.note or ("Core cant" if p.product.category == "core" else "Side lumber"),
        )
        if key not in summary_map:
            summary_map[key] = {"count": 0, "grains": set(), "w": p.width, "h": p.height}
        summary_map[key]["count"] += 1
        summary_map[key]["grains"].add(p.grain)

    length_m = selected_log.length_mm / 1000.0
    rows_html = []
    total_pieces = 0
    total_rev = 0.0
    for (q_idx, cat, lbl, price, note_txt), info in sorted(summary_map.items()):
        vol = (info["w"] * info["h"] / 1_000_000.0) * length_m * info["count"]
        rev = round(vol * price, 2)
        total_pieces += info["count"]
        total_rev += rev
        cut_label = phase_names.get(q_idx, f"Cut {q_idx}")
        pill_cls = "type-core" if cat == "core" else "type-side"
        type_label = "Core" if cat == "core" else "Side"
        grains_label = ", ".join(sorted(info["grains"]))
        rows_html.append(
            f"<tr>"
            f"<td><strong>{cut_label}</strong></td>"
            f"<td><span class='type-pill {pill_cls}'>{type_label}</span></td>"
            f"<td>{lbl}</td>"
            f"<td class='num'>{info['count']}</td>"
            f"<td>{grains_label}</td>"
            f"<td>{note_txt}</td>"
            f"<td class='num'>{rev:.2f}</td>"
            f"</tr>"
        )

    if rows_html:
        st.markdown(
            "<div class='mill-table-wrap'><table class='mill-table'>"
            "<thead><tr>"
            "<th>Cut Sequence</th><th>Type</th><th>Dimensions</th>"
            "<th class='num'>Pieces</th><th>Grain</th><th>Notes</th><th class='num'>Revenue (EUR)</th>"
            "</tr></thead>"
            "<tbody>" + "".join(rows_html) + "</tbody>"
            "<tfoot><tr>"
            "<td colspan='3'>Total</td>"
            f"<td class='num'>{total_pieces}</td>"
            "<td colspan='2'></td>"
            f"<td class='num'>{total_rev:.2f}</td>"
            "</tr></tfoot>"
            "</table></div>",
            unsafe_allow_html=True,
        )
    else:
        st.markdown(
            '<div class="mill-status mill-status-info">No pieces currently placed in this cutting plan.</div>',
            unsafe_allow_html=True,
        )

    st.markdown(
        '<div class="mill-section-header mill-section-header-timber">3. Operator Approval & Weight Feedback</div>',
        unsafe_allow_html=True,
    )
    commit_ai = st.checkbox(
        "Record selected plan to update optimizer scoring weights",
        value=False,
        help="Optional. Enable only when this cutting pattern should be saved to weights and training log.",
    )
    pref_tag = st.selectbox(
        "Optimization objective",
        [
            "Maximum total revenue (EUR)",
            "Focus on core cants (Cut 3 & Cut 4)",
            "Clean 90-degree reference cuts (Cut 1 left & Cut 2 top)",
            "Center pith inside core cants",
        ],
        disabled=not commit_ai,
    )
    if st.button("Approve cutting plan", use_container_width=True):
        trained = learner.record_operator_decision(
            log_id=selected_log.log_id,
            chosen_plan_title=active_plan.title,
            total_value_eur=active_plan.total_value_eur,
            yield_percent=active_plan.yield_percent,
            manual_shift_x=st.session_state.submitted_dx,
            manual_shift_y=st.session_state.submitted_dy,
            preference_tag=pref_tag,
            commit_to_training=commit_ai,
        )
        if trained:
            st.session_state.feedback_status = (
                "ok",
                "Cutting plan approved and optimizer weights updated.",
            )
        else:
            st.session_state.feedback_status = (
                "info",
                "Cutting plan approved for this production job without weight updates.",
            )
        st.rerun()

# ==========================================
# DEFECT MANAGEMENT (LIVE RECALCULATION)
# ==========================================
st.markdown('<div class="mill-section-header">4. Log Defects & Quality Zones (Live Recalculation)</div>', unsafe_allow_html=True)
d1, d2, d3, d4, d5 = st.columns([1, 1, 1, 1.2, 1])
new_dx = d1.number_input("Defect X (mm)", -250.0, 250.0, 0.0, 5.0)
new_dy = d2.number_input("Defect Y (mm)", -250.0, 250.0, 90.0, 5.0)
new_dd = d3.number_input("Diameter (mm)", 5.0, 150.0, 25.0, 5.0)
new_dt = d4.selectbox("Defect type", ["Knot", "Rot", "Crack", "Hole"])
if d5.button("Add defect", use_container_width=True):
    st.session_state.custom_defects.append(Defect(new_dx, new_dy, new_dd, new_dt))
    st.session_state.custom_pieces_override = None
    st.rerun()

if st.session_state.custom_defects:
    def_rows_html = []
    for idx, d in enumerate(st.session_state.custom_defects):
        def_rows_html.append(
            f"<tr>"
            f"<td><strong>#{idx + 1}</strong></td>"
            f"<td>{d.defect_type}</td>"
            f"<td class='num'>{d.x:.1f}</td>"
            f"<td class='num'>{d.y:.1f}</td>"
            f"<td class='num'>{d.diameter:.1f}</td>"
            f"</tr>"
        )

    st.markdown(
        "<div class='mill-table-wrap'><table class='mill-table'>"
        "<thead><tr>"
        "<th>Row</th><th>Defect Type</th><th class='num'>X (mm)</th>"
        "<th class='num'>Y (mm)</th><th class='num'>Diameter (mm)</th>"
        "</tr></thead>"
        "<tbody>" + "".join(def_rows_html) + "</tbody>"
        "</table></div>",
        unsafe_allow_html=True,
    )

    del_col_sel, del_col_btn = st.columns([4.0, 1.0])
    defect_choices = list(range(len(st.session_state.custom_defects)))
    chosen_def_idx = del_col_sel.selectbox(
        "Defect row to remove (remaining rows shift up after recalculation)",
        options=defect_choices,
        format_func=lambda i: (
            f"#{i + 1}: {st.session_state.custom_defects[i].defect_type} "
            f"@ ({st.session_state.custom_defects[i].x:.1f}, {st.session_state.custom_defects[i].y:.1f}), "
            f"Dia {st.session_state.custom_defects[i].diameter:.1f} mm"
        ),
        key="defect_to_remove_idx",
    )
    if del_col_btn.button("Remove defect", use_container_width=True, key="remove_selected_defect_btn"):
        st.session_state.custom_defects.pop(chosen_def_idx)
        st.session_state.custom_pieces_override = None
        st.rerun()
else:
    st.markdown(
        '<div class="mill-status mill-status-info">No defects recorded on this log cross-section.</div>',
        unsafe_allow_html=True,
    )