/* =========================================================
   MindMetrics – frontend logic (vanilla JS)
   Talks to the FastAPI backend: POST /predict
   ========================================================= */

// Change this if your server runs on another host or port.
const API_BASE_URL = "https://mental-health-score-predictor-zn8q.onrender.com";
const REQUEST_TIMEOUT_MS = 20000;
const GAUGE_CIRCUMFERENCE = 326.73; // 2 * PI * 52

/* ---------- Element references ---------- */

const form = document.getElementById("predictForm");
const submitBtn = document.getElementById("submitBtn");
const resetBtn = document.getElementById("resetBtn");
const retryBtn = document.getElementById("retryBtn");
const formAlert = document.getElementById("formAlert");

const resultCard = document.getElementById("resultCard");
const gauge = document.getElementById("gauge");
const gaugeValue = document.getElementById("gaugeValue");
const scoreNumber = document.getElementById("scoreNumber");
const verdict = document.getElementById("verdict");
const verdictText = document.getElementById("verdictText");
const errorTitle = document.getElementById("errorTitle");
const errorText = document.getElementById("errorText");

const apiStatus = document.getElementById("apiStatus");
const apiStatusText = document.getElementById("apiStatusText");

/* ---------- Field rules (mirror the Pydantic model) ---------- */

const FIELDS = {
  age:                     { label: "Age", type: "int", min: 10, max: 100 },
  gender:                  { label: "Gender", type: "choice" },
  country:                 { label: "Country", type: "text" },
  academic_level:          { label: "Academic level", type: "choice" },
  most_used_platform:      { label: "Most used platform", type: "choice" },
  purpose_of_use:          { label: "Purpose of use", type: "choice" },
  avg_daily_usage_hours:   { label: "Daily social media use", type: "float", min: 0, max: 24 },
  daily_unlocks:           { label: "Phone unlocks per day", type: "int", min: 0 },
  study_hours:             { label: "Study hours", type: "float", min: 0, max: 24 },
  physical_activity_hours: { label: "Physical activity hours", type: "float", min: 0, max: 24 },
  sleep_hours_per_night:   { label: "Sleep hours per night", type: "float", min: 0, max: 24 },
  stress_level:            { label: "Stress level", type: "choice" },
};

const COUNTRIES = [
  "India", "USA", "Canada", "Australia", "UK", "Germany", "Mexico", "Turkey", "France",
  "Afghanistan", "Albania", "Algeria", "Argentina", "Armenia", "Austria", "Azerbaijan",
  "Bahrain", "Bangladesh", "Belarus", "Belgium", "Bhutan", "Bolivia", "Bosnia", "Brazil",
  "Bulgaria", "Chile", "China", "Colombia", "Costa Rica", "Croatia", "Cyprus", "Czech Republic",
  "Denmark", "Ecuador", "Egypt", "Estonia", "Finland", "Georgia", "Ghana", "Greece",
  "Hong Kong", "Hungary", "Iceland", "Indonesia", "Iraq", "Ireland", "Israel", "Italy",
  "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kenya", "Kuwait", "Kyrgyzstan", "Latvia",
  "Lebanon", "Liechtenstein", "Lithuania", "Luxembourg", "Malaysia", "Maldives", "Malta",
  "Moldova", "Monaco", "Montenegro", "Morocco", "Nepal", "Netherlands", "New Zealand",
  "Nigeria", "North Macedonia", "Norway", "Oman", "Pakistan", "Panama", "Paraguay", "Peru",
  "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia", "Saudi Arabia", "Serbia",
  "Singapore", "Slovakia", "Slovenia", "South Africa", "South Korea", "Spain", "Sri Lanka",
  "Sweden", "Switzerland", "Syria", "Taiwan", "Tajikistan", "Thailand", "Trinidad", "UAE",
  "Ukraine", "Uruguay", "Uzbekistan", "Vatican City", "Venezuela", "Vietnam", "Yemen", "Other",
];

/* ---------- Helpers ---------- */

function fieldWrapper(name) {
  const el = form.elements[name];
  const node = el instanceof RadioNodeList ? el[0] : el;
  return node ? node.closest(".field") : null;
}

function setFieldError(name, message) {
  const wrap = fieldWrapper(name);
  const out = form.querySelector(`[data-error-for="${name}"]`);
  if (!wrap || !out) return;
  wrap.classList.add("invalid");
  out.textContent = message;
  out.classList.add("show");
}

function clearFieldError(name) {
  const wrap = fieldWrapper(name);
  const out = form.querySelector(`[data-error-for="${name}"]`);
  if (!wrap || !out) return;
  wrap.classList.remove("invalid");
  out.textContent = "";
  out.classList.remove("show");
}

function clearAllErrors() {
  Object.keys(FIELDS).forEach(clearFieldError);
  hideFormAlert();
}

function showFormAlert(title, items = []) {
  formAlert.innerHTML = "";
  const strong = document.createElement("strong");
  strong.textContent = title;
  formAlert.appendChild(strong);
  if (items.length) {
    const ul = document.createElement("ul");
    items.forEach((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      ul.appendChild(li);
    });
    formAlert.appendChild(ul);
  }
  formAlert.hidden = false;
}

function hideFormAlert() {
  formAlert.hidden = true;
  formAlert.innerHTML = "";
}

/* ---------- Client-side validation ---------- */

function readValues() {
  const data = new FormData(form);
  const raw = {};
  Object.keys(FIELDS).forEach((name) => {
    const v = data.get(name);
    raw[name] = v === null ? "" : String(v).trim();
  });
  return raw;
}

function validate(raw) {
  const errors = {};
  const payload = {};

  Object.entries(FIELDS).forEach(([name, rule]) => {
    const value = raw[name];

    if (value === "") {
      errors[name] = rule.type === "choice"
        ? `Please choose ${rule.label.toLowerCase()}.`
        : `${rule.label} is required.`;
      return;
    }

    if (rule.type === "text" || rule.type === "choice") {
      payload[name] = value;
      return;
    }

    const num = Number(value);
    if (!Number.isFinite(num)) {
      errors[name] = "Enter a valid number.";
      return;
    }
    if (rule.type === "int" && !Number.isInteger(num)) {
      errors[name] = "Enter a whole number.";
      return;
    }
    if (rule.min !== undefined && num < rule.min) {
      errors[name] = `Must be at least ${rule.min}.`;
      return;
    }
    if (rule.max !== undefined && num > rule.max) {
      errors[name] = `Must be at most ${rule.max}.`;
      return;
    }
    payload[name] = num;
  });

  return { errors, payload };
}

/* ---------- Result card states ---------- */

function setCardState(state) {
  resultCard.dataset.state = state;
}

function scoreInfo(score) {
  if (score >= 7.5) {
    return { label: "Doing well", color: "#2fb68f",
      text: "Your habits point to a healthy mental well-being score. Keep up the balance." };
  }
  if (score >= 6) {
    return { label: "Fairly balanced", color: "#4150d8",
      text: "You are in a steady range. Small changes in sleep or screen time could lift it further." };
  }
  if (score >= 4.5) {
    return { label: "Needs attention", color: "#e5a03a",
      text: "Some habits may be weighing on your well-being. Look at sleep, activity and screen time." };
  }
  return { label: "Take care", color: "#d8506a",
    text: "This score is on the low side. Consider talking to someone you trust or a counsellor." };
}

function animateNumber(el, target, duration = 1200) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    el.textContent = target.toFixed(2);
    return;
  }
  const start = performance.now();
  function frame(now) {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = (target * eased).toFixed(2);
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function showResult(score) {
  const info = scoreInfo(score);
  const clamped = Math.max(0, Math.min(score, 10));

  gauge.style.setProperty("--gauge-color", info.color);
  verdict.style.setProperty("--gauge-color", info.color);
  verdict.textContent = info.label;
  verdictText.textContent = info.text;

  // reset the ring, show the card, then animate to the score
  gaugeValue.style.transition = "none";
  gaugeValue.style.strokeDashoffset = GAUGE_CIRCUMFERENCE;
  scoreNumber.textContent = "0.00";
  setCardState("success");

  void gaugeValue.getBoundingClientRect(); // force reflow
  gaugeValue.style.transition = "";
  gaugeValue.style.strokeDashoffset = GAUGE_CIRCUMFERENCE * (1 - clamped / 10);
  animateNumber(scoreNumber, score);
}

function showError(title, message) {
  errorTitle.textContent = title;
  errorText.textContent = message;
  setCardState("error");
}

function scrollToResultOnSmallScreens() {
  if (window.matchMedia("(max-width: 920px)").matches) {
    resultCard.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function setLoading(isLoading) {
  submitBtn.classList.toggle("is-loading", isLoading);
  submitBtn.disabled = isLoading;
  submitBtn.querySelector(".btn-label").textContent = isLoading ? "Predicting…" : "Predict score";
}

/* ---------- Backend error handling ---------- */

// FastAPI 422 looks like: { detail: [ { loc: ["body","age"], msg: "...", type: "..." } ] }
function handleValidationDetail(detail) {
  const general = [];
  let firstField = null;

  if (!Array.isArray(detail)) {
    showFormAlert("The server rejected the data.", [String(detail)]);
    return;
  }

  detail.forEach((item) => {
    const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
    const msg = item.msg || "Invalid value.";
    if (field && FIELDS[field]) {
      setFieldError(field, msg.charAt(0).toUpperCase() + msg.slice(1));
      if (!firstField) firstField = field;
    } else {
      general.push(msg);
    }
  });

  showFormAlert("Please fix the highlighted fields.", general);
  if (firstField) {
    const el = form.elements[firstField];
    (el instanceof RadioNodeList ? el[0] : el).focus();
  }
}

async function readErrorBody(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/* ---------- Submit ---------- */

async function submitPrediction(event) {
  event.preventDefault();
  clearAllErrors();

  const { errors, payload } = validate(readValues());
  const errorNames = Object.keys(errors);

  if (errorNames.length) {
    errorNames.forEach((name) => setFieldError(name, errors[name]));
    showFormAlert("Please complete the highlighted fields.");
    const first = form.elements[errorNames[0]];
    (first instanceof RadioNodeList ? first[0] : first).focus();
    return;
  }

  setLoading(true);
  setCardState("loading");
  scrollToResultOnSmallScreens();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const startedAt = performance.now();

  try {
    const response = await fetch(`${API_BASE_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await readErrorBody(response);

      if (response.status === 422) {
        handleValidationDetail(body && body.detail);
        showError("Check your inputs", "Some values were not accepted by the server. Fix them in the form and try again.");
        return;
      }

      const serverMsg = body && typeof body.detail === "string" ? body.detail : "";
      showError(
        response.status >= 500 ? "The model hit a problem" : `Request failed (${response.status})`,
        serverMsg || "The server could not process this request. Check the terminal running uvicorn for details."
      );
      return;
    }

    const data = await response.json();
    const score = Number(data.predicted_mental_health_score);

    if (!Number.isFinite(score)) {
      showError("Unexpected response", "The server replied, but no valid score was found in the response.");
      return;
    }

    // keep the loading animation visible for a moment so it does not flash
    const elapsed = performance.now() - startedAt;
    if (elapsed < 600) await new Promise((r) => setTimeout(r, 600 - elapsed));

    showResult(score);
  } catch (err) {
    if (err.name === "AbortError") {
      showError("The request timed out", "The server took too long to respond. Make sure it is running and try again.");
    } else {
      showError(
        "Cannot reach the server",
        `Could not connect to ${API_BASE_URL}. Check that uvicorn is running on that address and port.`
      );
    }
    setApiStatus(false);
  } finally {
    clearTimeout(timer);
    setLoading(false);
  }
}

/* ---------- API status ping ---------- */

function setApiStatus(online) {
  apiStatus.dataset.state = online ? "online" : "offline";
  apiStatusText.textContent = online ? "API connected" : "API offline";
}

async function checkApi() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${API_BASE_URL}/`, { signal: controller.signal });
    setApiStatus(res.ok);
  } catch {
    setApiStatus(false);
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- Init ---------- */

function init() {
  // country suggestions
  const list = document.getElementById("countryList");
  COUNTRIES.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c;
    list.appendChild(opt);
  });

  // clear a field's error as soon as the person edits it
  form.addEventListener("input", (e) => {
    const name = e.target.name;
    if (name && FIELDS[name]) clearFieldError(name);
  });
  form.addEventListener("change", (e) => {
    const name = e.target.name;
    if (name && FIELDS[name]) clearFieldError(name);
  });

  form.addEventListener("submit", submitPrediction);

  resetBtn.addEventListener("click", () => {
    form.reset();
    clearAllErrors();
    setCardState("idle");
  });

  retryBtn.addEventListener("click", () => {
    setCardState("idle");
    form.requestSubmit();
  });

  setCardState("idle");
  checkApi();
}

init();
