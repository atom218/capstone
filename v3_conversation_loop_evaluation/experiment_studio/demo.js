"use strict";

(() => {
  const $ = (id) => document.getElementById(id);
  const VARIANT_ORDER = ["full_description", "short_version_1", "short_version_2"];
  const VARIANT_LABEL = {
    full_description: "Full profile",
    short_version_1: "Short profile (with demographics)",
    short_version_2: "Short profile (work style only)",
  };
  const KEEP_LABEL = {
    1: "Remember last answer",
    2: "Remember last two answers",
    7: "Remember full conversation",
  };
  const state = {
    product: "subscription-management",
    person: (catalogPeople()[0] || {}).id || "filomena",
    variant: "full_description",
    journey: "none",
    detail: "brief",
    timing: "opening",
    keep: 2,
    profileFreq: "once",
    mode: "pair",
    running: false,
    runIds: [],
    status: "Pick a combination and click Generate Interview.",
  };

  function people() { return catalogPeople(); }
  function personaEntries(personId) { return PERSONAS.filter((p) => p.person === personId); }
  function selectedPersonaEntry() {
    return personaEntries(state.person).find((p) => (p.variantId || p.id) === state.variant) || personaEntries(state.person)[0] || PERSONAS[0];
  }
  function selectedPersonaId() { const e = selectedPersonaEntry(); return e ? e.id : "full_description"; }
  function journeyTitle(id) { return id === "none" ? "No mood journey (baseline)" : (DATA.cycles[id] ? DATA.cycles[id].short_title.replace(/^Cycle \d+:\s*/, "") : id); }

  function setStatus(msg) {
    state.status = msg;
    $("statusLine").textContent = msg;
  }

  function sharedCfg() {
    return {
      product: state.product,
      persona: selectedPersonaId(),
      profileHash: "seed",
      profileText: null,
      keep: Number(state.keep),
      profileFreq: state.profileFreq,
    };
  }
  function baselineCfg() { return { ...sharedCfg(), arm: "baseline", journey: null, detail: null, timing: null }; }
  function groundedCfg() { return { ...sharedCfg(), arm: "grounded", journey: state.journey, detail: state.detail, timing: state.timing }; }

  function makeRun(cfg, label) {
    const now = new Date().toISOString();
    const id = `demo_ui_${cfg.arm}_${hash(configKey(cfg) + now + Math.random())}`;
    const ptxt = DATA.persona_texts[cfg.persona];
    STORE.liveRuns[id] = {
      id,
      origin: "live",
      label,
      cfg,
      profileText: null,
      replicate: 1,
      createdAt: now,
      system: buildCard(ptxt, rulesFor(cfg)),
      model: { ...launchModel() },
      versions: {
        persona: hash(ptxt),
        pack: hash(JSON.stringify(questionsOf(cfg.product).map((q) => q.question))),
        journey: cfg.journey ? DATA.cycles[cfg.journey].video_id : "none",
        loop: LOOP_VERSION,
      },
      approvedProfile: null,
      turns: questionsOf(cfg.product).map((q, i) => ({ i, status: "pending" })),
    };
    return id;
  }

  function clearDemoRuns() {
    Object.keys(STORE.liveRuns).forEach((id) => { if (id.startsWith("demo_ui_")) delete STORE.liveRuns[id]; });
    Object.keys(STORE.liveStudies).forEach((id) => { if (id.startsWith("demo_ui_")) delete STORE.liveStudies[id]; });
    state.runIds = [];
    persist(true);
    setStatus("Demo runs cleared.");
    renderResults();
  }

  async function startGeneration() {
    if (state.running) return;
    await detectHelper();
    if (!connReady()) {
      setStatus("Connection info is needed before generation. Please add it once.");
      connModal(() => startGeneration());
      return;
    }

    const selectedRuns = [];
    if (state.journey === "none") {
      selectedRuns.push({ cfg: baselineCfg(), label: "Baseline interview (no mood journey)" });
    } else if (state.mode === "single") {
      selectedRuns.push({ cfg: groundedCfg(), label: "Mood-guided interview" });
    } else {
      selectedRuns.push({ cfg: baselineCfg(), label: "Baseline interview (no mood journey)" });
      selectedRuns.push({ cfg: groundedCfg(), label: "Mood-guided interview" });
    }

    state.running = true;
    $("runBtn").disabled = true;
    const created = selectedRuns.map((x) => makeRun(x.cfg, x.label));
    state.runIds = [...created, ...state.runIds.filter((id) => STORE.liveRuns[id])];
    persist(true);
    renderResults();

    setStatus(`Generating ${created.length} interview${created.length > 1 ? "s" : ""}...`);
    for (const id of created) await generateRun(id, renderResults);
    state.running = false;
    $("runBtn").disabled = false;
    setStatus("Generation complete. Open the cards below to read each answer.");
    renderResults();
  }

  function renderLever(targetId, num, title, note, body) {
    const el = $(targetId);
    el.innerHTML = `<div class="lever-head"><span class="lever-num">${num}</span><h2 class="lever-title">${title}</h2></div><p class="lever-note">${note}</p>${body}`;
  }

  function tokenRow(name, options, selected) {
    return `<div class="row">${options.map((o) => `<button class="token" data-set="${esc(name)}" data-value="${esc(String(o.value))}" aria-pressed="${String(o.value) === String(selected)}">${esc(o.label)}</button>`).join("")}</div>`;
  }

  function renderLevers() {
    renderLever(
      "lever-product",
      1,
      "Product Scenario",
      "What product experience should this interview test?",
      tokenRow("product", PRODUCTS.filter((p) => !p.missing).map((p) => ({ value: p.id, label: p.short })), state.product)
    );

    const person = people().find((p) => p.id === state.person) || people()[0];
    renderLever(
      "lever-persona",
      2,
      "Persona Design",
      "Choose a persona and how much profile detail to include.",
      tokenRow("person", people().map((p) => ({ value: p.id, label: p.name })), state.person)
      + "<div style='height:8px'></div>"
      + tokenRow("variant", VARIANT_ORDER.map((id) => ({ value: id, label: VARIANT_LABEL[id] })), state.variant)
      + (person ? `<p class="lever-note" style="margin-top:8px">${esc(person.role || "")}</p>` : "")
    );

    const journeys = [{ value: "none", label: "No mood journey" }, ...Object.values(DATA.cycles).map((c) => ({ value: c.id, label: c.short_title.replace(/^Cycle \d+:\s*/, "") }))];
    renderLever(
      "lever-journey",
      3,
      "Journey Selection",
      "Choose whether the interview should follow an emotional journey.",
      tokenRow("journey", journeys, state.journey)
    );

    const disabled = state.journey === "none";
    const styleNote = disabled
      ? "Not needed when 'No mood journey' is selected."
      : "Choose how strong and how frequent mood cues should be.";
    renderLever(
      "lever-design",
      4,
      "Journey Design",
      styleNote,
      tokenRow("detail", [
        { value: "brief", label: "Light mood guidance" },
        { value: "detailed", label: "Detailed mood guidance" },
      ], state.detail)
      + "<div style='height:8px'></div>"
      + tokenRow("timing", [
        { value: "opening", label: "Apply at first question only" },
        { value: "every", label: "Apply at every question" },
        { value: "full", label: "Apply every question + full mood arc" },
      ], state.timing)
      + (disabled ? `<p class="lever-note" style="margin-top:8px">The interview will run as baseline only.</p>` : "")
    );

    renderLever(
      "lever-conversation",
      5,
      "Conversation Design",
      "How much prior context should each answer remember?",
      tokenRow("keep", [
        { value: 1, label: KEEP_LABEL[1] },
        { value: 2, label: KEEP_LABEL[2] },
        { value: 7, label: KEEP_LABEL[7] },
      ], state.keep)
      + "<div style='height:8px'></div>"
      + tokenRow("profileFreq", [
        { value: "once", label: "Profile appears once" },
        { value: "each", label: "Profile repeats every question" },
      ], state.profileFreq)
    );
  }

  function renderSummary() {
    const person = people().find((p) => p.id === state.person);
    const variant = VARIANT_LABEL[state.variant] || state.variant;
    const product = (PRODUCTS.find((p) => p.id === state.product) || {}).name || state.product;
    const journey = journeyTitle(state.journey);
    const modeText = state.journey === "none" ? "Baseline only" : (state.mode === "pair" ? "Comparison pair (baseline + mood-guided)" : "Mood-guided only");
    $("summary").innerHTML = `
      <b>Selected combination:</b> ${esc(product)} · ${esc(person ? person.name : "")} (${esc(variant)}) · ${esc(journey)} · ${esc(modeText)}.<br/>
      <span>Memory: ${esc(KEEP_LABEL[state.keep] || String(state.keep))}. Profile visibility: ${state.profileFreq === "each" ? "repeated each question" : "shown once"}.</span>
      <div class="row" style="margin-top:8px">
        <span class="small" style="color:#5f5a89">Output mode:</span>
        <button class="token" data-set="mode" data-value="pair" aria-pressed="${state.mode === "pair"}">Generate comparison pair</button>
        <button class="token" data-set="mode" data-value="single" aria-pressed="${state.mode === "single"}">Generate only selected journey</button>
      </div>
    `;
  }

  function runCard(run) {
    const cfg = run.cfg;
    const progress = runProgress(run);
    const done = progress.done || 0;
    const status = done === 7 ? "Complete" : progress.failed ? "Needs retry" : progress.running ? "Running" : "Pending";
    const cls = done === 7 ? "badge ok" : "badge";
    const qs = questionsOf(cfg.product);
    const persona = personaById(cfg.persona);
    const pieces = [];
    for (let i = 0; i < run.turns.length; i++) {
      const t = run.turns[i];
      const label = `Q${i + 1}: ${(qs[i] && qs[i].question) || ""}`;
      const content = t.status === "done" ? esc(t.reply || "") : t.status === "failed" ? `Generation failed: ${esc(t.error || "")}` : "Not generated yet.";
      pieces.push(`<details><summary>${esc(label)}</summary><div class="qa"><p>${content}</p></div></details>`);
    }
    return `<article class="run-card">
      <div class="run-head">
        <h3>${esc(run.label || (cfg.arm === "baseline" ? "Baseline interview" : "Mood-guided interview"))}</h3>
        <span class="${cls}">${status}</span>
      </div>
      <p class="run-meta">${esc((PRODUCTS.find((p) => p.id === cfg.product) || {}).name || cfg.product)} · ${esc(persona ? persona.name : "")} · ${esc(persona ? persona.variant : cfg.persona)}</p>
      ${progBar(run)}
      <p class="run-meta">${done}/7 answers generated</p>
      ${pieces.join("")}
    </article>`;
  }

  function renderResults() {
    const ids = state.runIds.filter((id) => STORE.liveRuns[id]);
    if (!ids.length) {
      $("results").innerHTML = "";
      return;
    }
    $("results").innerHTML = ids.map((id) => runCard(STORE.liveRuns[id])).join("");
  }

  function applySet(name, value) {
    if (name === "product") state.product = value;
    if (name === "person") {
      state.person = value;
      if (!personaEntries(state.person).some((p) => (p.variantId || p.id) === state.variant)) state.variant = "full_description";
    }
    if (name === "variant") state.variant = value;
    if (name === "journey") state.journey = value;
    if (name === "detail") state.detail = value;
    if (name === "timing") state.timing = value;
    if (name === "keep") state.keep = Number(value);
    if (name === "profileFreq") state.profileFreq = value;
    if (name === "mode") state.mode = value;
    if (state.journey === "none") state.mode = "single";
    render();
  }

  function render() {
    renderLevers();
    renderSummary();
    renderResults();
    $("runBtn").disabled = state.running;
    $("statusLine").textContent = state.status;
  }

  async function init() {
    cloudCfg().enabled = false;
    Object.keys(STORE.liveRuns).forEach((id) => { if (id.startsWith("demo_ui_")) delete STORE.liveRuns[id]; });
    Object.keys(STORE.liveStudies).forEach((id) => { if (id.startsWith("demo_ui_")) delete STORE.liveStudies[id]; });
    persistWithoutCloud(true);

    document.body.addEventListener("click", (e) => {
      const t = e.target.closest("[data-set]");
      if (t) { applySet(t.dataset.set, t.dataset.value); return; }
      if (e.target.id === "runBtn") startGeneration();
      if (e.target.id === "resetBtn") clearDemoRuns();
    });

    await detectHelper();
    if (connReady()) setStatus("Connected. Your selection will generate a full 7-question interview.");
    else setStatus("Connection not ready yet. Click Generate Interview and add connection details once.");
    render();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
