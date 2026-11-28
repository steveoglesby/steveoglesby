// Schedule-a-visit form. Times come from /api/slots, which checks Steve's drive.
// A time that won't work says why and offers the nearest times that do,
// and the days that fit his travel best are offered first.
(function () {
  const $ = (id) => document.getElementById(id);
  const form = $("visit");
  const city = $("city");
  const state = $("state");
  const list = $("city-list");
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let places = null;
  let picked = { date: null, time: null };
  let lastQuery = "";

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function localToday() {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
    return p; // YYYY-MM-DD
  }
  function addDays(date, n) {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  function dow(date) {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }
  function longDate(date) {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
  }

  // Town suggestions from the gazetteer.
  async function loadPlaces() {
    if (places) return places;
    const r = await fetch("/assets/places.json");
    places = (await r.json()).map((p) => p[0]);
    return places;
  }
  function closeList() {
    list.hidden = true;
    list.textContent = "";
    city.removeAttribute("aria-activedescendant");
  }
  async function suggest() {
    const q = city.value.trim().toLowerCase();
    if (q.length < 2) return closeList();
    const all = await loadPlaces();
    const starts = all.filter((n) => n.toLowerCase().startsWith(q));
    const st = state.value;
    starts.sort((a, b) => (b.endsWith(`, ${st}`) - a.endsWith(`, ${st}`)) || a.localeCompare(b));
    const hits = starts.slice(0, 8);
    list.textContent = "";
    if (!hits.length) return closeList();
    hits.forEach((n, i) => {
      const li = el("li", null, n);
      li.id = `city-opt-${i}`;
      li.setAttribute("role", "option");
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        choose(n);
      });
      list.appendChild(li);
    });
    list.hidden = false;
  }
  function choose(name) {
    const [c, s] = name.split(", ");
    city.value = c;
    if (s) state.value = s;
    closeList();
    refreshDays();
  }
  city.addEventListener("input", suggest);
  city.addEventListener("keydown", (e) => {
    const opts = [...list.querySelectorAll("li")];
    if (list.hidden || !opts.length) {
      if (e.key === "Enter") {
        e.preventDefault();
        refreshDays();
      }
      return;
    }
    let i = opts.findIndex((o) => o.getAttribute("aria-selected") === "true");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      i = e.key === "ArrowDown" ? Math.min(opts.length - 1, i + 1) : Math.max(0, i - 1);
      opts.forEach((o, j) => o.setAttribute("aria-selected", String(j === i)));
      city.setAttribute("aria-activedescendant", opts[i].id);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose((opts[i] || opts[0]).textContent);
    } else if (e.key === "Escape") {
      closeList();
    }
  });
  city.addEventListener("blur", () => setTimeout(() => {
    closeList();
    refreshDays();
  }, 150));
  state.addEventListener("change", refreshDays);

  function where() {
    const c = city.value.trim();
    return c ? `${c}, ${state.value}` : "";
  }

  function clearNope() {
    $("nope").hidden = true;
    $("nope-text").textContent = "";
    $("nope-alts").textContent = "";
    $("nope-lead").hidden = true;
  }

  // Why a time won't work, and buttons for the nearest times that do.
  function showNope(message, alts) {
    $("nope-text").textContent = message || "That time won't work.";
    const box = $("nope-alts");
    box.textContent = "";
    for (const a of alts || []) {
      const b = el("button", null, a.date === picked.date ? `${a.label} the same day` : `${longDate(a.date)} at ${a.label}`);
      b.type = "button";
      b.addEventListener("click", () => goTo(a));
      box.appendChild(b);
    }
    $("nope-lead").hidden = !(alts && alts.length);
    if (!(alts && alts.length)) $("nope-text").textContent += " Nothing nearby works for that town, so please try other dates or email Steve.";
    $("nope").hidden = false;
  }

  // The days that add the least driving for Steve, each with its open times.
  function showBest(list) {
    const box = $("best-list");
    box.textContent = "";
    for (const a of list || []) {
      const b = el("button", null, longDate(a.date));
      b.type = "button";
      b.appendChild(el("small", null, a.times));
      b.setAttribute("aria-label", `${longDate(a.date)}, open ${a.times}`);
      b.addEventListener("click", () => goTo(a));
      box.appendChild(b);
    }
    $("best").hidden = !(list && list.length);
  }

  async function goTo(a) {
    if (a.date !== picked.date) {
      const btn = document.querySelector(`.daybtn[data-date="${a.date}"]`);
      await pickDay(a.date, btn);
    }
    const slot = [...document.querySelectorAll(".slot")].find((b) => b.dataset.time === a.time);
    if (slot) {
      slot.click();
      slot.scrollIntoView({ behavior: "smooth", block: "center" });
      slot.focus({ preventScroll: true });
    }
  }

  async function refreshDays() {
    const q = where();
    if (!q || q === lastQuery) return;
    lastQuery = q;
    picked = { date: null, time: null };
    $("slots-box").hidden = true;
    clearNope();
    $("who").hidden = true;
    $("best").hidden = true;
    const from = addDays(localToday(), 2);
    const to = addDays(from, 41);
    const days = $("days");
    days.textContent = "";
    $("when").hidden = false;
    $("where-note").textContent = "Checking Steve's schedule…";
    let data;
    try {
      const r = await fetch(`/api/slots?from=${from}&to=${to}&city=${encodeURIComponent(q)}`);
      data = await r.json();
      if (!r.ok) throw new Error(data.error || "error");
    } catch {
      $("where-note").textContent = "The schedule couldn't load just now. Please try again in a minute.";
      return;
    }
    $("where-note").textContent = data.known
      ? `Times below allow for Steve's drive to ${data.place}.`
      : `We don't have ${q} on our map, so the times below assume up to two hours of driving. Steve will check the drive himself.`;
    showBest(data.suggested);
    for (const d of DOW) days.appendChild(el("div", "head", d));
    for (let i = 0; i < dow(data.days[0].date); i++) days.appendChild(el("div"));
    for (const d of data.days) {
      const [, m, day] = d.date.split("-").map(Number);
      const b = el("button", "daybtn");
      b.type = "button";
      b.dataset.date = d.date;
      b.setAttribute("aria-pressed", "false");
      b.appendChild(document.createTextNode(day === 1 || d === data.days[0] ? `${MONTHS[m - 1]} ${day}` : String(day)));
      b.appendChild(el("small", null, d.open ? `${d.open} open` : d.closed ? "closed" : "full"));
      b.setAttribute("aria-label", `${longDate(d.date)}: ${d.open ? `${d.open} open times` : d.closed ? "not available" : "no open times, tap for nearby days"}`);
      if (d.open) b.classList.add("open");
      else if (d.closed) b.disabled = true;
      else b.classList.add("full");
      b.addEventListener("click", () => pickDay(d.date, b));
      days.appendChild(b);
    }
  }

  async function pickDay(date, btn) {
    document.querySelectorAll(".daybtn").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    picked = { date, time: null };
    clearNope();
    $("who").hidden = true;
    const box = $("slots");
    box.textContent = "";
    $("slots-box").hidden = false;
    $("slots-title").textContent = longDate(date);
    let data;
    try {
      const r = await fetch(`/api/slots?date=${date}&city=${encodeURIComponent(where())}`);
      data = await r.json();
      if (!r.ok) throw new Error(data.error || "error");
    } catch {
      showNope("The times for that day couldn't load just now. Please try again in a minute.", []);
      return;
    }
    for (const s of data.slots) {
      const b = el("button", `slot ${s.status === "open" ? "open" : "no"}`, s.label);
      b.type = "button";
      b.dataset.time = s.time;
      b.setAttribute("aria-pressed", "false");
      if (s.status !== "open") b.setAttribute("aria-label", `${s.label}, won't work, tap to see why`);
      b.addEventListener("click", () => pickTime(s, b));
      box.appendChild(b);
    }
    if (!data.slots.some((s) => s.status === "open")) {
      showNope(`No start time works on ${longDate(date)} for a visit in ${where()}.`, data.alternatives);
    }
  }

  async function pickTime(s, btn) {
    document.querySelectorAll(".slot").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    clearNope();
    if (s.status === "open") {
      picked.time = s.time;
      $("who").hidden = false;
      return;
    }
    picked.time = null;
    $("who").hidden = true;
    $("nope-text").textContent = "Checking…";
    $("nope").hidden = false;
    try {
      const r = await fetch(`/api/slots?date=${picked.date}&time=${s.time}&city=${encodeURIComponent(where())}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "error");
      showNope(data.message, data.alternatives);
    } catch {
      showNope(`${s.label} won't work that day.`, []);
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("error");
    err.textContent = "";
    if (!$("address").value.trim()) {
      err.textContent = "Please add the street address where you'll meet.";
      $("address").focus();
      return;
    }
    if (!picked.date || !picked.time) return (err.textContent = "Please pick a day and a start time.");
    const f = new FormData(form);
    const body = Object.fromEntries(["name", "email", "phone", "organization", "meeting_type", "attendance", "venue", "address", "topic", "needs", "notes", "website"].map((k) => [k, f.get(k) || ""]));
    Object.assign(body, { city: city.value.trim(), state: state.value, date: picked.date, time: picked.time });
    const send = $("send");
    send.disabled = true;
    try {
      const r = await fetch("/api/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await r.json();
      if (!r.ok) {
        if (r.status === 409) {
          // The time was taken since they looked: say why and offer what works now.
          err.textContent = "That time no longer works. Please pick one of the times above.";
          $("who").hidden = true;
          picked.time = null;
          showNope(data.error, data.alternatives);
          $("nope").scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        err.textContent = data.error || "That didn't go through. Please try again.";
        return;
      }
      form.hidden = true;
      const done = $("done");
      done.textContent = "";
      done.appendChild(el("h3", null, "Request sent"));
      const slotLabel = document.querySelector('.slot[aria-pressed="true"]');
      done.appendChild(el("p", null, `Thank you. Steve will look at ${longDate(picked.date)}${slotLabel ? ` at ${slotLabel.textContent}` : ""} and reply by email. The time isn't held as confirmed until he does.`));
      done.hidden = false;
      done.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch {
      err.textContent = "That didn't go through. Please check your connection and try again.";
    } finally {
      send.disabled = false;
    }
  });
})();
