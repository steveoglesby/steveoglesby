// Steve's private schedule: requests, B&P details, the day-by-day route and what to bring.
(function () {
  const $ = (id) => document.getElementById(id);
  const TZ = "America/Chicago";
  let data = null;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(label, onClick, cls = "mini") {
    const b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }
  function today() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  }
  function addDays(date, n) {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  function dayLabel(date) {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  }
  function when(ms) {
    return new Date(ms).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function clock(ms) {
    return new Date(ms).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  }

  async function post(path, body) {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || `Didn't save (${r.status}).`);
    return out;
  }
  async function act(fn) {
    $("error").textContent = "";
    try {
      await fn();
      await load();
    } catch (e) {
      $("error").textContent = e.message;
    }
  }

  async function load() {
    const from = $("from").value || today();
    const to = addDays(from, Number($("weeks").value) * 7 - 1);
    const r = await fetch(`/private/api/agenda?from=${from}&to=${to}`);
    if (!r.ok) {
      $("error").textContent = `The schedule didn't load (${r.status}).`;
      return;
    }
    data = await r.json();
    $("synced").textContent = data.updated
      ? `Google Calendar copied ${when(data.updated)}. Drive times start from where you wake up that day (${data.home} unless you're away).`
      : `Google Calendar hasn't been copied in yet. Drive times start from where you wake up that day (${data.home} unless you're away).`;
    renderRequests();
    renderTrips();
    renderAgenda();
    renderKits();
  }

  // ---- Visit requests ----
  function gcalLink(r) {
    const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const where = [r.venue, r.address, `${r.city}, ${r.state}`].filter(Boolean).join(", ");
    const details = [r.organization, r.name, r.email, r.phone, r.topic && `Topic: ${r.topic}`, `visit:${r.id}`].filter(Boolean).join("\n");
    const u = new URL("https://calendar.google.com/calendar/render");
    u.searchParams.set("action", "TEMPLATE");
    u.searchParams.set("text", `Visit: ${r.organization || r.name}`);
    u.searchParams.set("dates", `${z(r.start_at)}/${z(r.end_at)}`);
    u.searchParams.set("location", where);
    u.searchParams.set("details", details);
    return u.toString();
  }
  function requestCard(r, { pending }) {
    const card = el("div", "item");
    card.appendChild(el("strong", null, `${when(r.start_at)} to ${clock(r.end_at)} · ${r.city}, ${r.state}`));
    const who = el("p", null, [r.name, r.organization].filter(Boolean).join(", "));
    card.appendChild(who);
    const contact = el("p", "small");
    const mail = el("a", null, r.email);
    mail.href = `mailto:${encodeURIComponent(r.email).replace(/%40/g, "@")}`;
    contact.appendChild(mail);
    if (r.phone) {
      contact.appendChild(document.createTextNode(" · "));
      const tel = el("a", null, r.phone);
      tel.href = `tel:${r.phone.replace(/[^\d+]/g, "")}`;
      contact.appendChild(tel);
    }
    card.appendChild(contact);
    const lines = [
      ["Where", [r.venue, r.address].filter(Boolean).join(", ")],
      ["Kind", r.meeting_type],
      ["Expected", r.attendance],
      ["Topic", r.topic],
      ["Needs", r.needs],
      ["Notes", r.notes],
    ];
    for (const [k, v] of lines) if (v) card.appendChild(el("p", "desc", `${k}: ${v}`));
    if (!r.travel_ok && r.travel_note) card.appendChild(el("p", "notice", `They were told: ${r.travel_note}`)); // older requests only
    const bar = el("div", "toolbar");
    if (pending) {
      bar.appendChild(btn("Confirm", () => act(() => post(`/private/api/requests/${r.id}`, { status: "confirmed" }))));
      bar.appendChild(btn("Decline", () => act(() => post(`/private/api/requests/${r.id}`, { status: "declined" }))));
    } else {
      bar.appendChild(btn("Cancel visit", () => confirm("Cancel this visit on your schedule? It won't email them.") && act(() => post(`/private/api/requests/${r.id}`, { status: "cancelled" }))));
    }
    const g = el("a", "mini", "Add to Google Calendar");
    g.href = gcalLink(r);
    g.target = "_blank";
    g.rel = "noopener";
    bar.appendChild(g);
    card.appendChild(bar);
    if (pending) card.appendChild(el("p", "small", "Confirming only marks it here. Reply to them yourself."));
    return card;
  }
  function renderRequests() {
    const box = $("requests");
    box.textContent = "";
    $("requests-box").hidden = !data.pending.length;
    for (const r of data.pending) box.appendChild(requestCard(r, { pending: true }));
  }

  // ---- B&P months ----
  function renderTrips() {
    const box = $("trips");
    box.textContent = "";
    $("trips-box").hidden = !data.trips.length;
    for (const t of data.trips) {
      const card = el("form", "item");
      card.appendChild(el("strong", null, `${t.label} · ${dayLabel(t.anchor)}`));
      if (t.stay) card.appendChild(el("p", "small", `Staying at ${t.stay.name}.`));
      const state = el("select");
      state.setAttribute("aria-label", `${t.label} ${t.anchor} plan`);
      const opts = [["on", "Going (usual plan)"], ...Object.entries(t.options || {}).map(([k, o]) => [k, o.label || k]), ["off", "Not going this month"]];
      for (const [v, label] of opts) {
        const o = el("option", null, label);
        o.value = v;
        if (t.state === v) o.selected = true;
        state.appendChild(o);
      }
      state.addEventListener("change", () => act(() => post("/private/api/override", { key: `trip:${t.id}:${t.anchor}`, value: state.value === "on" ? null : state.value })));
      const row0 = el("div", "inline");
      row0.appendChild(state);
      card.appendChild(row0);

      const field = (label, value, ph) => {
        const l = el("label", null, label);
        const i = el("input");
        i.value = value || "";
        i.maxLength = 200;
        if (ph) i.placeholder = ph;
        l.appendChild(i);
        card.appendChild(l);
        return i;
      };
      const venueNote = t.venueChanges ? (t.venue ? "" : " (not yet announced)") : " (leave blank for the usual one)";
      const vName = field(`Venue${venueNote}`, t.venueChanges && t.venue ? t.venue.name : "", t.venueChanges ? "" : t.venue && t.venue.name);
      const vAddr = field("Venue address", t.venueChanges && t.venue ? t.venue.address : "", t.venueChanges ? "" : t.venue && t.venue.address);
      const speaker = field("Speaker", t.speaker);
      const topic = field("Topic", t.topic);
      const save = el("button", "mini", "Save details");
      save.type = "submit";
      card.appendChild(save);
      card.addEventListener("submit", (e) => {
        e.preventDefault();
        const value = { venue: { name: vName.value, address: vAddr.value }, speaker: speaker.value, topic: topic.value };
        const empty = !vName.value && !vAddr.value && !speaker.value && !topic.value;
        act(() => post("/private/api/override", { key: `details:${t.id}:${t.anchor}`, value: empty ? null : value }));
      });
      box.appendChild(card);
    }
  }

  // ---- Day by day ----
  const VIS = { public: "Public: full details", city: "Public: Busy, no details", hidden: "Not on the public calendar" };

  function settingsPanel(item) {
    const s = (data.settings && data.settings[item.series]) || {};
    const d = el("details");
    d.appendChild(el("summary", null, "Public view and blocking (every date of this event)"));
    const f = el("form");
    const vis = el("select");
    for (const [v, label] of [["", "Calendar default"], ["public", "Full details"], ["city", "Busy, no details"], ["hidden", "Hidden"]]) {
      const o = el("option", null, label);
      o.value = v;
      if ((s.visibility || "") === v) o.selected = true;
      vis.appendChild(o);
    }
    const lab = (text, input) => {
      const l = el("label", null, text);
      l.appendChild(input);
      f.appendChild(l);
      return input;
    };
    lab("On the public calendar", vis);
    const title = lab("Public title (full details only)", Object.assign(el("input"), { value: s.public_title || "", maxLength: 120 }));
    const tag = lab("Public tag", Object.assign(el("input"), { value: s.label || "", maxLength: 60 }));
    const city = lab('Town, if the location doesn\'t say ("City, ST")', Object.assign(el("input"), { value: s.city || "", maxLength: 80 }));
    const where = lab("Public venue and address", Object.assign(el("input"), { value: s.public_location || "", maxLength: 200, placeholder: item.location || "" }));
    const note = lab("Public note", Object.assign(el("textarea"), { value: s.public_note || "", maxLength: 500, rows: 2 }));
    const before = lab("Block this many minutes before it", Object.assign(el("input"), { type: "number", min: 0, max: 240, step: 5, value: s.block_before || "" }));
    const after = lab("Block this many minutes after it", Object.assign(el("input"), { type: "number", min: 0, max: 240, step: 5, value: s.block_after || "" }));
    const pstart = lab("Official start shown publicly", Object.assign(el("input"), { type: "time", value: s.public_start || "" }));
    const pend = lab("Official end shown publicly", Object.assign(el("input"), { type: "time", value: s.public_end || "" }));
    const yieldAt = lab("A visit starting before this time can take its place", Object.assign(el("input"), { type: "time", value: s.yield_before || "" }));
    const plink = lab("Link for the public title (https://)", Object.assign(el("input"), { type: "url", value: s.public_link || "", maxLength: 300 }));
    const blocks = el("select");
    for (const [v, label] of [["", "As on Google Calendar"], ["1", "Blocks visits"], ["0", "Doesn't block visits"]]) {
      const o = el("option", null, label);
      o.value = v;
      if ((s.blocks == null ? "" : String(s.blocks)) === v) o.selected = true;
      blocks.appendChild(o);
    }
    lab("Blocking", blocks);
    const tent = Object.assign(el("input"), { type: "checkbox", checked: !!s.tentative });
    const tl = el("label", "check");
    tl.appendChild(tent);
    tl.appendChild(document.createTextNode(" Time still to be confirmed"));
    f.appendChild(tl);
    const spk = Object.assign(el("input"), { type: "checkbox", checked: !!s.speakers });
    const sl = el("label", "check");
    sl.appendChild(spk);
    sl.appendChild(document.createTextNode(' Show speaker and topic ("to be announced" until set)'));
    f.appendChild(sl);
    const sv = el("button", "mini", "Save");
    sv.type = "submit";
    f.appendChild(sv);
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      act(() =>
        post("/private/api/settings", {
          series_id: item.series,
          visibility: vis.value || null,
          public_title: title.value,
          public_note: note.value,
          label: tag.value,
          tentative: tent.checked,
          show_desc: !!s.show_desc,
          blocks: blocks.value === "" ? null : blocks.value === "1",
          city: city.value,
          public_location: where.value,
          block_before: before.value,
          block_after: after.value,
          speakers: spk.checked,
          public_start: pstart.value,
          public_end: pend.value,
          public_link: plink.value,
          yield_before: yieldAt.value,
        }),
      );
    });
    d.appendChild(f);
    return d;
  }

  // Speaker and topic for this one date, plus a note only he sees.
  function infoPanel(item) {
    const i = item.info || {};
    const d = el("details");
    const bits = [];
    if (item.speakers) bits.push(i.speaker ? `Speaker: ${i.speaker}` : "Speaker to be announced");
    if (item.speakers && i.topic) bits.push(`Topic: ${i.topic}`);
    if (i.note) bits.push(i.note);
    d.appendChild(el("summary", null, bits.length ? bits.join(" · ") : "Speaker, topic and your note for this date"));
    const f = el("form");
    const lab = (text, input) => {
      const l = el("label", null, text);
      l.appendChild(input);
      f.appendChild(l);
      return input;
    };
    const speaker = lab("Speaker", Object.assign(el("input"), { value: i.speaker || "", maxLength: 120 }));
    const topic = lab("Topic", Object.assign(el("input"), { value: i.topic || "", maxLength: 200 }));
    const note = lab("Your note (private)", Object.assign(el("textarea"), { value: i.note || "", maxLength: 500, rows: 2 }));
    const sv = el("button", "mini", "Save");
    sv.type = "submit";
    f.appendChild(sv);
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const value = { speaker: speaker.value, topic: topic.value, note: note.value };
      const empty = !value.speaker.trim() && !value.topic.trim() && !value.note.trim();
      act(() => post("/private/api/override", { key: `info:${item.key}`, value: empty ? null : value }));
    });
    d.appendChild(f);
    return d;
  }

  function bringPanel(item) {
    const wrap = el("div");
    if (item.bring.length) {
      const ul = el("ul", "bring");
      for (const b of item.bring) {
        const li = el("li");
        const cb = Object.assign(el("input"), { type: "checkbox", checked: b.done });
        cb.setAttribute("aria-label", `Packed: ${b.text}`);
        cb.addEventListener("change", () => act(() => post("/private/api/bring", { action: cb.checked ? "done" : "undone", event_key: item.key, id: b.id })));
        li.appendChild(cb);
        li.appendChild(el("span", null, b.scope === "series" ? `${b.text} (every time)` : b.text));
        li.appendChild(btn("Remove", () => act(() => post("/private/api/bring", { action: "remove", id: b.id }))));
        ul.appendChild(li);
      }
      wrap.appendChild(ul);
    }
    const f = el("form", "inline");
    const input = Object.assign(el("input"), { placeholder: "Add something to bring", maxLength: 200 });
    input.setAttribute("aria-label", "Add something to bring");
    const scope = el("select");
    scope.style.width = "auto";
    const o1 = el("option", null, "This date");
    o1.value = "event";
    scope.appendChild(o1);
    if (item.series && item.series !== item.key) {
      const o2 = el("option", null, "Every time");
      o2.value = "series";
      scope.appendChild(o2);
    }
    f.appendChild(input);
    f.appendChild(scope);
    const add = el("button", "mini", "Add");
    add.type = "submit";
    f.appendChild(add);
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      const s = scope.value;
      act(() => post("/private/api/bring", { action: "add", scope: s, ref: s === "series" ? item.series : item.key, text: input.value }));
    });
    wrap.appendChild(f);
    if (data.kits.length) {
      const k = el("div", "inline");
      const sel = el("select");
      sel.setAttribute("aria-label", "Kit");
      for (const kit of data.kits) {
        const o = el("option", null, kit.name);
        o.value = kit.id;
        sel.appendChild(o);
      }
      k.appendChild(sel);
      k.appendChild(btn("Add kit (this date)", () => act(() => post("/private/api/bring", { action: "kit", kit_id: Number(sel.value), scope: "event", ref: item.key }))));
      wrap.appendChild(k);
    }
    return wrap;
  }

  function editEntry(item) {
    const f = $("entry").elements;
    const local = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(ms));
    const hm = (ms) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
    const s = (data.settings && data.settings[item.series]) || {};
    f.id.value = item.key;
    f.title.value = item.title;
    f.all_day.checked = item.kind === "allday";
    f.date.value = item.firstDay || local(item.start);
    f.end_date.value = item.kind === "allday" ? item.lastDay || "" : "";
    f.start.value = item.kind === "allday" ? "" : hm(item.start);
    f.end.value = item.kind === "allday" ? "" : hm(item.end);
    f.city.value = s.city || item.place || "";
    f.location.value = item.location || "";
    f.visibility.value = s.visibility || "city";
    f.public_title.value = s.public_title || "";
    f.label.value = s.label || "";
    f.tentative.checked = !!s.tentative;
    f.blocks.checked = s.blocks !== 0;
    f.description.value = item.description || "";
    $("entry-title").textContent = "Edit entry";
    syncAllDay();
    $("entry").scrollIntoView({ behavior: "smooth" });
  }

  function itemCard(item) {
    const off = item.skipped || item.absorbed || (item.hold && item.hold.open) || (!item.busy && item.kind !== "travel");
    const card = el("div", `item${item.kind === "travel" ? " travel" : ""}${off ? " off" : ""}`);
    if (item.kind === "travel") {
      card.appendChild(el("strong", null, `Drive ${item.leg.from} to ${item.leg.to}`));
      card.appendChild(el("p", "leg", `Leave about ${item.leg.leaveBy} · ${item.leg.text}`));
      return card;
    }
    if (item.leg && item.leg.text) {
      const l = item.leg;
      const msg = l.flexible
        ? `Drive ${l.from} to ${l.to}: ${l.text}`
        : `Leave ${l.from} by ${l.leaveBy} · ${l.text}${l.late ? ". You can't make this from the block before it." : ""}`;
      card.appendChild(el("p", `leg${l.late ? " late" : ""}`, msg));
    } else if (item.leg && item.leg.overlap) {
      card.appendChild(el("p", "leg late", "Overlaps the block before it."));
    }
    const head = el("div");
    head.appendChild(el("strong", null, item.title || "(no title)"));
    card.appendChild(head);
    const meta = [item.kind === "allday" ? (item.firstDay && item.lastDay && item.firstDay !== item.lastDay ? `${dayLabel(item.firstDay)} to ${dayLabel(item.lastDay)}` : "All day") : item.time];
    if (item.place) meta.push(item.place);
    card.appendChild(el("p", "meta", meta.join(" · ")));
    if (item.location && item.location !== item.place) card.appendChild(el("p", "small", item.location));
    const tags = el("div", "toolbar");
    if (item.kind === "assumed") tags.appendChild(el("span", "tag warn", "Assumed, not on your calendar"));
    if (item.tentative) tags.appendChild(el("span", "tag warn", "Time to be confirmed"));
    if (item.clash) tags.appendChild(el("span", "tag warn", `Clashes with ${item.clash}; route planned without it`));
    if (item.absorbed) tags.appendChild(el("span", "tag dim", "Inside the Wednesday hold"));
    if (item.skipped) tags.appendChild(el("span", "tag dim", "Skipped"));
    if (item.kind === "request") tags.appendChild(el("span", "tag ok", "Confirmed visit"));
    if (item.kind !== "hold") {
      const pub = VIS[item.visibility] || VIS.hidden;
      tags.appendChild(el("span", "tag dim", pub));
    }
    if (item.publicTime) tags.appendChild(el("span", "tag dim", `Shown ${item.publicTime}`));
    if (item.label) tags.appendChild(el("span", "tag ok", item.label));
    card.appendChild(tags);
    if (item.trip) {
      const t = item.trip;
      const bits = [];
      bits.push(t.venue ? `Venue: ${t.venue.name}${t.venue.address ? `, ${t.venue.address}` : ""}` : "Venue to be announced");
      bits.push(t.speaker ? `Speaker: ${t.speaker}` : "Speaker not set");
      if (t.topic) bits.push(`Topic: ${t.topic}`);
      card.appendChild(el("p", "small", bits.join(" · ")));
    }
    if (item.description) {
      const d = el("details");
      d.appendChild(el("summary", null, "Notes"));
      d.appendChild(el("p", "desc", item.description));
      card.appendChild(d);
    }

    const bar = el("div", "toolbar");
    if (item.hold) {
      bar.appendChild(
        btn(item.hold.open ? "Hold this evening again" : "Open this evening for visits", () =>
          act(() => post("/private/api/override", { key: `hold:${item.hold.id}:${item.date}`, value: item.hold.open ? null : "open" })),
        ),
      );
    }
    if ((item.kind === "event" || item.kind === "allday") && !item.editable) {
      bar.appendChild(btn(item.skipped ? "Count this one again" : "Skip this one", () => act(() => post("/private/api/override", { key: `skip:${item.key}`, value: item.skipped ? null : "1" }))));
    }
    if (item.editable) {
      bar.appendChild(btn("Edit", () => editEntry(item)));
      bar.appendChild(btn("Delete", () => confirm(`Delete "${item.title}"?`) && act(() => post("/private/api/entries", { action: "delete", id: item.key }))));
    }
    if (item.kind === "request" && item.request) {
      bar.appendChild(btn("Cancel visit", () => confirm("Cancel this visit on your schedule? It won't email them.") && act(() => post(`/private/api/requests/${item.request.id}`, { status: "cancelled" }))));
    }
    if (bar.childNodes.length) card.appendChild(bar);
    if (item.kind === "event" && item.info && (item.speakers || item.info.note || item.visibility === "public")) card.appendChild(infoPanel(item));
    if ((item.kind === "event" || item.kind === "allday") && item.series && !item.trip && !item.editable) card.appendChild(settingsPanel(item));
    if (item.kind !== "hold") {
      const d = el("details");
      d.open = item.bring.length > 0;
      const left = item.bring.filter((b) => !b.done).length;
      d.appendChild(el("summary", null, item.bring.length ? `What to bring (${left} of ${item.bring.length} not packed)` : "What to bring"));
      d.appendChild(bringPanel(item));
      card.appendChild(d);
    }
    return card;
  }

  // Where he sleeps that night, if not where the schedule assumes.
  function stayPanel(day) {
    const d = el("details");
    d.appendChild(el("summary", null, "Change where you sleep tonight"));
    const f = el("form", "inline");
    const town = Object.assign(el("input"), { placeholder: 'Town ("City, ST")', maxLength: 80, value: day.sleep.place || "" });
    town.setAttribute("aria-label", "Town");
    const name = Object.assign(el("input"), { placeholder: "Hotel (optional)", maxLength: 120, value: day.sleep.name || "" });
    name.setAttribute("aria-label", "Hotel");
    const save = el("button", "mini", "Save");
    save.type = "submit";
    f.append(town, name, save, btn("Back to the usual plan", () => act(() => post("/private/api/override", { key: `stay:${day.date}`, value: null }))));
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      act(() => post("/private/api/override", { key: `stay:${day.date}`, value: { place: town.value, name: name.value } }));
    });
    d.appendChild(f);
    return d;
  }

  function renderAgenda() {
    const box = $("agenda");
    box.textContent = "";
    for (const day of data.days) {
      const sec = el("section", "day");
      const h = el("header");
      h.appendChild(el("h3", null, dayLabel(day.date)));
      const where = [];
      if (day.wake.away) where.push(`Wake in ${day.wake.place}${day.wake.name ? ` (${day.wake.name})` : ""}`);
      if (day.sleep.place && day.sleep.place !== data.home) where.push(`Sleep in ${day.sleep.place}${day.sleep.name ? ` (${day.sleep.name})` : ""}`);
      if (day.closed) where.push("No visits (Sunday)");
      h.appendChild(el("span", "small", where.join(" · ")));
      sec.appendChild(h);
      sec.appendChild(stayPanel(day));
      if (!day.items.length) sec.appendChild(el("p", "small faint", "Nothing scheduled."));
      for (const item of day.items) sec.appendChild(itemCard({ ...item, date: day.date }));
      box.appendChild(sec);
    }
  }

  // ---- Kits ----
  function renderKits() {
    const box = $("kits");
    box.textContent = "";
    for (const k of data.kits) {
      const row = el("div", "inline");
      row.appendChild(el("span", null, `${k.name} (${k.items.split("\n").filter((s) => s.trim()).length} items)`));
      row.appendChild(
        btn("Edit", () => {
          const f = $("kit").elements;
          f.id.value = k.id;
          f.name.value = k.name;
          f.items.value = k.items;
        }),
      );
      row.appendChild(btn("Delete", () => confirm(`Delete the kit "${k.name}"?`) && act(() => post("/private/api/kits", { action: "delete", id: k.id }))));
      box.appendChild(row);
    }
  }
  $("kit").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.target;
    const f = form.elements;
    act(async () => {
      await post("/private/api/kits", { action: "save", id: f.id.value ? Number(f.id.value) : null, name: f.name.value, items: f.items.value });
      form.reset();
      f.id.value = "";
    });
  });

  // ---- Entries ----
  function syncAllDay() {
    $("e-times").hidden = $("e-allday").checked;
  }
  $("e-allday").addEventListener("change", syncAllDay);
  $("e-clear").addEventListener("click", () => {
    $("entry").reset();
    $("entry").elements.id.value = "";
    $("entry-title").textContent = "Add an entry";
    syncAllDay();
  });
  $("entry").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.target;
    const f = form.elements;
    act(async () => {
      await post("/private/api/entries", {
        action: "save",
        id: f.id.value || null,
        title: f.title.value,
        date: f.date.value,
        end_date: f.end_date.value || null,
        start: f.start.value,
        end: f.end.value,
        all_day: f.all_day.checked,
        city: f.city.value,
        location: f.location.value,
        description: f.description.value,
        visibility: f.visibility.value,
        public_title: f.public_title.value,
        label: f.label.value,
        tentative: f.tentative.checked,
        blocks: f.blocks.checked,
      });
      form.reset();
      f.id.value = "";
      $("entry-title").textContent = "Add an entry";
      syncAllDay();
    });
  });

  $("from").value = today();
  $("reload").addEventListener("click", load);
  load();
})();
