(function () {
  "use strict";

  let allServices = [];
  let currentQuery = "";

  function shortLinkFor(id) {
    return VP.api.replace(/\/+$/, "") + "/go?id=" + encodeURIComponent(id);
  }

  function fullLinkFor(s) {
    const base = s.pay_url || s.payUrl || "";
    if (!base) return "";
    return VP.withRef(base, s.id);
  }

  function visibleServices() {
    if (!currentQuery) return allServices;
    const q = currentQuery.toLowerCase();
    return allServices.filter(function (s) {
      return (
        (s.site || "").toLowerCase().includes(q) ||
        (s.category || "").toLowerCase().includes(q)
      );
    });
  }

  function iconCopy() {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="1"/><path d="M5 15V5h10"/></svg>';
  }
  function iconCheck() {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 12l5 5L20 7"/></svg>';
  }

  function makeLinkCell(url) {
    const td = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.className = "link-cell";

    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.className = "url";
    try {
      const u = new URL(url);
      a.textContent = u.host + (u.pathname !== "/" ? u.pathname : "");
    } catch {
      a.textContent = url;
    }

    const btn = document.createElement("button");
    btn.className = "icon-btn";
    btn.type = "button";
    btn.title = "Скопировать";
    btn.innerHTML = iconCopy();
    btn.addEventListener("click", async function () {
      await VP.copy(url);
      btn.innerHTML = iconCheck();
      btn.classList.add("done");
      setTimeout(function () {
        btn.innerHTML = iconCopy();
        btn.classList.remove("done");
      }, 1200);
    });

    wrap.append(a, btn);
    td.append(wrap);
    return td;
  }

  function makeRow(s) {
    const tr = document.createElement("tr");

    const tdTitle = document.createElement("td");
    const rowTitle = document.createElement("div");
    rowTitle.className = "row-title";
    const name = document.createElement("span");
    name.className = "site-name";
    name.textContent = s.site || "";
    rowTitle.append(name);

    if (s.category) {
      const cat = document.createElement("span");
      cat.className = "cat";
      cat.textContent = s.category;
      rowTitle.append(cat);
    }
    tdTitle.append(rowTitle);

    const tdShort = makeLinkCell(shortLinkFor(s.id));
    const tdFull = makeLinkCell(fullLinkFor(s));

    const tdComm = document.createElement("td");
    tdComm.className = "commission";
    tdComm.innerHTML = "<b>" + (s.commission || 0) + "</b><small>%</small>";

    tr.append(tdTitle, tdShort, tdFull, tdComm);
    return tr;
  }

  function updateCounters(count) {
    const meta = document.getElementById("table-meta");
    if (meta)
      meta.textContent = "Показано " + count + " из " + allServices.length;
    const stat = document.getElementById("stat-count");
    if (stat) stat.textContent = String(allServices.length);
  }

  function drawTable() {
    const body = document.getElementById("services-body");
    if (!body) return;
    body.replaceChildren();
    const list = visibleServices();
    updateCounters(list.length);

    if (!list.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 4;
      td.className = "empty";
      td.textContent = allServices.length
        ? "Ничего не нашлось."
        : "Пока ни один сайт не подтверждён. Станьте первым — «Добавить сайт».";
      tr.append(td);
      body.append(tr);
      return;
    }
    list.forEach(function (s) {
      body.append(makeRow(s));
    });
  }

  async function start() {
    const stat = document.getElementById("stat-count");
    if (stat) stat.textContent = "0";

    try {
      const res = await fetch(VP.api.replace(/\/+$/, "") + "/api/services", {
        cache: "no-cache",
      });
      if (!res.ok) throw new Error("catalog_unavailable");
      const data = await res.json();
      allServices = (data || []).sort(function (a, b) {
        return (b.commission || 0) - (a.commission || 0);
      });
    } catch (e) {
      allServices = [];
      const body = document.getElementById("services-body");
      if (body)
        body.innerHTML =
          '<tr><td colspan="4" class="empty">Каталог временно недоступен.</td></tr>';
      updateCounters(0);
      return;
    }

    drawTable();

    const search = document.getElementById("search");
    if (search) {
      search.addEventListener("input", function (e) {
        currentQuery = e.target.value.trim();
        drawTable();
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
