// Public calendar: /api/calendar, grouped by month. Everything is set as text.
(function () {
  const list = document.getElementById("list");
  const updated = document.getElementById("updated");
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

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

  function render(data) {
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
      const row = el("article", "event");
      const date = el("div", "date");
      date.appendChild(el("div", "dow", DOW[p.dow]));
      date.appendChild(el("div", "day", String(p.d)));
      if (it.endDate) {
        const e = parts(it.endDate);
        date.appendChild(el("div", "to", `to ${e.m !== p.m ? MONTHS[e.m - 1].slice(0, 3) + " " : ""}${e.d}`));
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
      if (it.road) {
        row.classList.add("road");
        const b = el("div");
        b.appendChild(el("h3", null, it.title));
        b.appendChild(el("div", "meta", it.time || "Part of the day"));
        const call = el("div", "meta");
        if (it.phone && /^\+\d{8,15}$/.test(it.phone)) {
          call.appendChild(document.createTextNode("Feel free to call "));
          const a = el("a", null, it.phoneText || it.phone);
          a.href = `tel:${it.phone}`;
          call.appendChild(a);
          call.appendChild(document.createTextNode("."));
        }
        if (it.note) call.appendChild(document.createTextNode(` ${it.note}`));
        b.appendChild(call);
        row.appendChild(b);
        box.appendChild(row);
        continue;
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
      if (it.drive) tags.appendChild(el("span", "tag dim", it.drive));
      if (tags.childNodes.length) body.appendChild(tags);
      row.appendChild(body);
      box.appendChild(row);
    }
    if (data.updated) updated.textContent = `Calendar last refreshed ${new Date(data.updated).toLocaleString()}.`;
  }

  fetch("/api/calendar")
    .then((r) => (r.ok ? r.json() : Promise.reject(r)))
    .then(render)
    .catch(() => {
      list.textContent = "";
      list.appendChild(el("p", "empty", "The calendar couldn't load just now. Please try again in a minute."));
    });
})();
