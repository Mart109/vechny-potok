(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const loginScreen = document.getElementById("admin-login");
    const app = document.getElementById("admin-app");
    const loginForm = document.getElementById("admin-login-form");
    const loginError = document.getElementById("login-error");
    const logoutBtn = document.getElementById("admin-logout");
    const body = document.getElementById("admin-body");
    const searchInput = document.getElementById("admin-search");
    const errorBox = document.getElementById("admin-error");
    const filterTabs = document.getElementById("filter-tabs");

    let allRows = [];
    let currentStatus = "all";

    if (VP.getAdminToken()) showApp();

    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      loginError.hidden = true;
      const key = document.getElementById("admin-key").value.trim();
      if (!key) return;

      try {
        const res = await fetch(
          VP.api.replace(/\/+$/, "") + "/api/admin/login",
          {
            method: "POST",
            headers: { "X-Admin-Key": key },
          },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Неверный ключ");
        VP.setAdminToken(data.token);
        showApp();
      } catch (err) {
        loginError.textContent = err.message;
        loginError.hidden = false;
      }
    });

    logoutBtn.addEventListener("click", async () => {
      try {
        await VP.apiFetch("/api/admin/logout", { method: "POST" });
      } catch {}
      VP.clearAdminToken();
      location.reload();
    });

    searchInput.addEventListener("input", renderFiltered);

    filterTabs.addEventListener("click", (e) => {
      const tab = e.target.closest(".tab");
      if (!tab) return;
      currentStatus = tab.dataset.status || "all";
      filterTabs
        .querySelectorAll(".tab")
        .forEach((t) => t.classList.toggle("is-active", t === tab));
      renderFiltered();
    });

    async function showApp() {
      loginScreen.hidden = true;
      app.hidden = false;
      await loadAll();
    }

    async function loadAll() {
      errorBox.hidden = true;
      try {
        const [stats, rows] = await Promise.all([
          VP.apiFetch("/api/admin/stats"),
          VP.apiFetch("/api/admin/services"),
        ]);
        allRows = rows || [];
        setStats(stats);
        renderFiltered();
      } catch (err) {
        if (err.status === 401) {
          VP.clearAdminToken();
          location.reload();
          return;
        }
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    }

    function renderFiltered() {
      const q = searchInput.value.trim().toLowerCase();
      let list = allRows;

      if (currentStatus !== "all") {
        list = list.filter((r) => r.status === currentStatus);
      }
      if (q) {
        list = list.filter(
          (r) =>
            (r.site || "").toLowerCase().includes(q) ||
            (r.category || "").toLowerCase().includes(q) ||
            (r.email || "").toLowerCase().includes(q),
        );
      }

      document.getElementById("admin-meta").textContent =
        "Показано " + list.length + " из " + allRows.length;

      drawRows(list);
    }

    function setStats(s) {
      document.getElementById("stat-total").textContent = s.total ?? 0;
      document.getElementById("stat-pending").textContent = s.pending ?? 0;
      document.getElementById("stat-approved").textContent = s.approved ?? 0;
      document.getElementById("stat-clicks").textContent = s.clicks ?? 0;
    }

    function drawRows(rows) {
      body.replaceChildren();
      if (!rows.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 6;
        td.className = "empty";
        td.textContent = "Заявок нет.";
        tr.append(td);
        body.append(tr);
        return;
      }
      rows.forEach((r) => body.append(makeRow(r)));
    }

    function makeRow(r) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${escapeHtml(r.site)}</strong><br><span style="color:var(--muted);font-size:12px">${escapeHtml(r.category)}</span></td>
        <td>${escapeHtml(r.email)}</td>
        <td>${r.commission}%</td>
        <td>${r.clicks}</td>
        <td>${badge(r.status)}</td>
        <td class="admin-actions"></td>
      `;

      const actions = tr.querySelector(".admin-actions");

      if (r.status === "pending" || r.status === "rejected") {
        actions.append(
          btn("Одобрить", "btn--primary", () => patch(r.id, "approve")),
          btn("Отклонить", "btn--ghost", () => rejectRow(r)),
          btn("Удалить", "btn--danger", () => removeRow(r)),
        );
      } else if (r.status === "approved") {
        actions.append(
          btn("Скрыть", "btn--ghost", () => patch(r.id, "hide")),
          btn("Удалить", "btn--danger", () => removeRow(r)),
        );
      } else if (r.status === "hidden") {
        actions.append(
          btn("Одобрить", "btn--primary", () => patch(r.id, "approve")),
          btn("Удалить", "btn--danger", () => removeRow(r)),
        );
      }

      return tr;
    }

    function btn(text, cls, onClick) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn--sm " + cls;
      b.textContent = text;
      b.addEventListener("click", onClick);
      return b;
    }

    async function patch(id, action) {
      try {
        await VP.apiFetch("/api/admin/services/" + encodeURIComponent(id), {
          method: "PATCH",
          body: JSON.stringify({ action }),
        });
        await loadAll();
      } catch (err) {
        alert(err.message);
      }
    }

    async function rejectRow(r) {
      const reason = prompt(
        "Причина отклонения:",
        "Не соответствует правилам каталога",
      );
      if (reason === null) return;
      try {
        await VP.apiFetch("/api/admin/services/" + encodeURIComponent(r.id), {
          method: "PATCH",
          body: JSON.stringify({
            action: "reject",
            reason: reason.trim() || "Не соответствует правилам каталога",
          }),
        });
        await loadAll();
      } catch (err) {
        alert(err.message);
      }
    }

    async function removeRow(r) {
      const ok = confirm("Удалить заявку «" + r.site + "» навсегда?");
      if (!ok) return;
      try {
        await VP.apiFetch("/api/admin/services/" + encodeURIComponent(r.id), {
          method: "DELETE",
        });
        await loadAll();
      } catch (err) {
        alert(err.message);
      }
    }

    function badge(status) {
      const map = {
        pending: ["Ожидает", "st-pending"],
        approved: ["Опубликован", "st-approved"],
        hidden: ["Скрыт", "st-hidden"],
        rejected: ["Отклонён", "st-rejected"],
      };
      const [label, cls] = map[status] || [status, "st-pending"];
      return '<span class="status-badge ' + cls + '">' + label + "</span>";
    }

    function escapeHtml(s) {
      return String(s).replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      );
    }
  });
})();
