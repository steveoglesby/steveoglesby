// Public calendar: /api/calendar, as a month grid or a list. Everything is set as text.
(function () {
  const list = document.getElementById("list");
  const grid = document.getElementById("grid");
  const updated = document.getElementById("updated");
  const viewBtns = Array.from(document.querySelectorAll("[data-view]"));
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const PER_CELL = 3; // events shown in a day's box before "+N more"
  const AHEAD = 6; // months a visitor can page forward

  let data = null; // { from, to, items, updated }
  let shown = null; // { y, m } of the month on screen
  let picked = null; // date whose events are listed under the grid

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function parts(date) {
    const [y, m, d] = date.split("-").map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return { y, m, d, dow };
  }
  function iso(y, m, d) {
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  function addDays(date, n) {
    const p = parts(date);
    const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
    return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  function daysIn(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    } catch (e) {
      return null;
    }
  }

  // One event in full: used by the list and by a day picked in the grid.
  function eventRow(it, showDate) {
    const p = parts(it.date);
    const row = el("article", "event");
    const date = el("div", "date");
    if (showDate) {
      date.appendChild(el("div", "dow", DOW[p.dow]));
      date.appendChild(el("div", "day", String(p.d)));
      if (it.endDate) {
        const e = parts(it.endDate);
        date.appendChild(el("div", "to", `to ${e.m !== p.m ? MONTHS[e.m - 1].slice(0, 3) + " " : ""}${e.d}`));
      }
    }
    row.appendChild(date);

    const body = el("div");
    const h = el("h3");
    if (it.link && /^https:\/\//.test(it.link)) {
      const a = el("a", null, it.title);
      a.href = it.link;
      a.rel = "noopener";
      h.appendChild(a);
    } else h.textContent = it.title;
    body.appendChild(h);
    const meta = el("div", "meta");
    if (it.busy) {
      // His appointments and travel: the time only, nothing more.
      row.classList.add("busy");
      meta.appendChild(el("span", null, it.allDay ? "All day" : it.time));
      body.appendChild(meta);
      row.appendChild(body);
      return row;
    }
    const when = it.allDay ? (it.tentative ? "Dates to be confirmed" : "All day") : it.time + (it.tentative ? " (time to be confirmed)" : "");
    meta.appendChild(el("span", null, when));
    if (it.public && it.location) meta.appendChild(el("span", null, it.location));
    else if (it.area) meta.appendChild(el("span", null, it.area));
    body.appendChild(meta);
    if (it.public && (it.speakers ?? it.recurring)) {
      const who = [];
      if (it.speaker) who.push(`Speaker: ${it.speaker}`);
      if (it.topic) who.push(`Topic: ${it.topic}`);
      body.appendChild(el("div", "meta", who.length ? who.join(". ") : "Speaker and topic to be announced"));
    }
    if (it.note) body.appendChild(el("div", "meta", it.note));
    const tags = el("div");
    if (it.label) tags.appendChild(el("span", "tag ok", it.label));
    if (tags.childNodes.length) body.appendChild(tags);
    row.appendChild(body);
    return row;
  }

  function renderList() {
    list.textContent = "";
    if (!data.items.length) {
      list.appendChild(el("p", "empty", "Nothing on the public calendar for the next few weeks."));
      return;
    }
    let month = null;
    let box = null;
    for (const it of data.items) {
      const p = parts(it.date);
      const key = `${p.y}-${p.m}`;
      if (key !== month) {
        month = key;
        box = el("section", "month");
        box.appendChild(el("h2", null, `${MONTHS[p.m - 1]} ${p.y}`));
        list.appendChild(box);
      }
      box.appendChild(eventRow(it, true));
    }
  }

  // Events on one day, a multi-day item counting on each of its days.
  function onDay(date) {
    return data.items.filter((it) => it.date === date || (it.endDate && it.date < date && date <= it.endDate));
  }
  function startTime(it) {
    if (it.allDay || !it.time) return "";
    return it.time.split(" to ")[0].replace(":00", "").replace(" AM", "a").replace(" PM", "p");
  }

  function renderGrid() {
    grid.textContent = "";
    const { y, m } = shown;
    const first = iso(y, m, 1);
    const last = iso(y, m, daysIn(y, m));
    const today = data.from;
    const start = parts(data.from);
    const minKey = start.y * 12 + start.m;
    const key = y * 12 + m;

    const head = el("div", "mhead");
    const prev = el("button", "mini", "‹ Prev");
    prev.type = "button";
    prev.disabled = key <= minKey;
    prev.addEventListener("click", () => go(-1));
    const next = el("button", "mini", "Next ›");
    next.type = "button";
    next.disabled = key >= minKey + AHEAD;
    next.addEventListener("click", () => go(1));
    head.appendChild(prev);
    head.appendChild(el("h2", null, `${MONTHS[m - 1]} ${y}`));
    head.appendChild(next);
    grid.appendChild(head);

    const cal = el("div", "mgrid");
    cal.setAttribute("role", "grid");
    for (const d of DOW) cal.appendChild(el("div", "mdow", d));
    const lead = parts(first).dow;
    for (let i = 0; i < lead; i++) cal.appendChild(el("div", "mcell blank"));

    let any = false;
    for (let d = 1; d <= daysIn(y, m); d++) {
      const date = iso(y, m, d);
      const items = date < today ? [] : onDay(date);
      if (items.length) any = true;
      const cell = el("button", "mcell");
      cell.type = "button";
      if (date < today) cell.classList.add("past");
      if (date === today) cell.classList.add("today");
      if (parts(date).dow === 0) cell.classList.add("sun");
      if (date === picked) cell.setAttribute("aria-pressed", "true");
      cell.appendChild(el("span", "mnum", String(d)));
      const label = [`${DOW[parts(date).dow]}, ${MONTHS[m - 1]} ${d}`];
      for (const it of items.slice(0, PER_CELL)) {
        const chip = el("span", "chip" + (it.busy ? " busy" : " pub") + (it.tentative ? " tbc" : ""));
        const t = startTime(it);
        if (t) chip.appendChild(el("b", null, t + " "));
        chip.appendChild(document.createTextNode(it.title));
        cell.appendChild(chip);
      }
      if (items.length > PER_CELL) cell.appendChild(el("span", "more", `+${items.length - PER_CELL} more`));
      label.push(items.length ? items.map((it) => `${it.title}${it.time ? " " + it.time : ""}`).join("; ") : "nothing posted");
      cell.setAttribute("aria-label", label.join(": "));
      if (date < today || !items.length) cell.disabled = true;
      else cell.addEventListener("click", () => pick(date));
      cal.appendChild(cell);
    }
    grid.appendChild(cal);

    if (last > data.to) {
      grid.appendChild(el("p", "small faint", "Loading more of the calendar…"));
      more(last);
    } else if (!any) {
      grid.appendChild(el("p", "empty", "Nothing posted for the rest of this month yet."));
    }

    if (picked && picked >= first && picked <= last) {
      const box = el("section", "dayinfo");
      const p = parts(picked);
      box.appendChild(el("h2", null, `${DOW[p.dow]}, ${MONTHS[p.m - 1]} ${p.d}`));
      for (const it of onDay(picked)) box.appendChild(eventRow(it, false));
      grid.appendChild(box);
    }
  }

  function pick(date) {
    picked = picked === date ? null : date;
    renderGrid();
    const box = grid.querySelector(".dayinfo");
    if (box && box.scrollIntoView) box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function go(step) {
    let { y, m } = shown;
    m += step;
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }
    shown = { y, m };
    picked = null;
    renderGrid();
  }

  // Months past what was loaded: fetch the rest and draw again.
  let loading = false;
  function more(until) {
    if (loading) return;
    loading = true;
    const from = addDays(data.to, 1);
    fetch(`/api/calendar?from=${from}&to=${until}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((extra) => {
        const seen = new Set(data.items.map((it) => JSON.stringify(it)));
        for (const it of extra.items) if (!seen.has(JSON.stringify(it))) data.items.push(it);
        data.items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
        data.to = until;
      })
      .catch(() => { data.to = until; })
      .finally(() => {
        loading = false;
        renderGrid();
        renderList();
      });
  }

  function setView(v) {
    document.body.classList.toggle("cal-month", v === "month");
    grid.hidden = v !== "month";
    list.hidden = v !== "list";
    for (const b of viewBtns) b.setAttribute("aria-pressed", String(b.dataset.view === v));
  }
  for (const b of viewBtns) {
    b.addEventListener("click", () => {
      store("calendar-view", b.dataset.view);
      setView(b.dataset.view);
    });
  }
  const saved = store("calendar-view");
  const wide = window.matchMedia && window.matchMedia("(min-width: 700px)").matches;
  setView(saved === "month" || saved === "list" ? saved : wide ? "month" : "list");

  fetch("/api/calendar")
    .then((r) => (r.ok ? r.json() : Promise.reject(r)))
    .then((d) => {
      data = d;
      const p = parts(d.from);
      shown = { y: p.y, m: p.m };
      renderList();
      renderGrid();
      if (d.updated) updated.textContent = `Calendar last refreshed ${new Date(d.updated).toLocaleString()}.`;
    })
    .catch(() => {
      for (const box of [list, grid]) {
        box.textContent = "";
        box.appendChild(el("p", "empty", "The calendar couldn't load just now. Please try again in a minute."));
      }
    });
})();
