// Schedule-a-visit form. Times come from /api/slots, which checks Steve's drive.
(function () {
  const $ = (id) => document.getElementById(id);
  const form = $("visit");
  const city = $("city");
  const state = $("state");
  const list = $("city-list");
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let places = null;
  let picked = { date: null, time: null, status: null, alert: null };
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

  async function refreshDays() {
    const q = where();
    if (!q || q === lastQuery) return;
    lastQuery = q;
    picked = { date: null, time: null };
    $("slots-box").hidden = true;
    $("tight").hidden = true;
    $("who").hidden = true;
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
    for (const d of DOW) days.appendChild(el("div", "head", d));
    for (let i = 0; i < dow(data.days[0].date); i++) days.appendChild(el("div"));
    for (const d of data.days) {
      const [, m, day] = d.date.split("-").map(Number);
      const b = el("button", "daybtn");
      b.type = "button";
      b.dataset.date = d.date;
      b.setAttribute("aria-pressed", "false");
      b.appendChild(document.createTextNode(day === 1 || d === data.days[0] ? `${MONTHS[m - 1]} ${day}` : String(day)));
      const sub = el("small", null, d.open ? `${d.open} open` : d.tight ? "tight" : "full");
      b.appendChild(sub);
      b.setAttribute("aria-label", `${longDate(d.date)}: ${d.open ? `${d.open} open times` : d.tight ? "only tight times" : "no open times"}`);
      if (d.open) b.classList.add("open");
      else if (d.tight) b.classList.add("tightonly");
      else b.disabled = true;
      b.addEventListener("click", () => pickDay(d.date, b));
      days.appendChild(b);
    }
  }

  async function pickDay(date, btn) {
    document.querySelectorAll(".daybtn").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    picked = { date, time: null };
    $("tight").hidden = true;
    $("who").hidden = true;
    const box = $("slots");
    box.textContent = "";
    $("slots-box").hidden = false;
    $("slots-title").textContent = longDate(date);
    const r = await fetch(`/api/slots?date=${date}&city=${encodeURIComponent(where())}`);
    const data = await r.json();
    for (const s of data.slots) {
      const b = el("button", `slot ${s.status}`, s.label);
      b.type = "button";
      b.setAttribute("aria-pressed", "false");
      if (s.status !== "open" && s.status !== "tight") {
        b.disabled = true;
        b.setAttribute("aria-label", `${s.label}, unavailable`);
      } else if (s.status === "tight") {
        b.setAttribute("aria-label", `${s.label}, tight on drive time`);
      }
      b.addEventListener("click", () => pickTime(s, b));
      box.appendChild(b);
    }
  }

  function pickTime(s, btn) {
    document.querySelectorAll(".slot").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    picked.time = s.time;
    picked.status = s.status;
    $("accept-tight").checked = false;
    if (s.status === "tight") {
      $("tight-text").textContent = s.alert;
      $("tight").hidden = false;
    } else {
      $("tight").hidden = true;
    }
    $("who").hidden = false;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("error");
    err.textContent = "";
    if (!picked.date || !picked.time) return (err.textContent = "Please pick a day and a start time.");
    if (picked.status === "tight" && !$("accept-tight").checked) return (err.textContent = "Please read the drive-time note above and tick the box, or pick another time.");
    const f = new FormData(form);
    const body = Object.fromEntries(["name", "email", "phone", "organization", "meeting_type", "attendance", "venue", "address", "topic", "needs", "notes", "website"].map((k) => [k, f.get(k) || ""]));
    Object.assign(body, { city: city.value.trim(), state: state.value, date: picked.date, time: picked.time, accept_tight: picked.status === "tight" && $("accept-tight").checked });
    const send = $("send");
    send.disabled = true;
    try {
      const r = await fetch("/api/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await r.json();
      if (!r.ok) {
        err.textContent = data.error || "That didn't go through. Please try again.";
        if (r.status === 409) {
          lastQuery = "";
          refreshDays();
        }
        return;
      }
      form.hidden = true;
      const done = $("done");
      done.textContent = "";
      done.appendChild(el("h3", null, "Request sent"));
      const slotLabel = document.querySelector('.slot[aria-pressed="true"]');
      done.appendChild(el("p", null, `Thank you. Steve will look at ${longDate(picked.date)}${slotLabel ? ` at ${slotLabel.textContent.replace(" !", "")}` : ""} and reply by email. The time isn't held as confirmed until he does.`));
      done.hidden = false;
      done.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch {
      err.textContent = "That didn't go through. Please check your connection and try again.";
    } finally {
      send.disabled = false;
    }
  });
})();
