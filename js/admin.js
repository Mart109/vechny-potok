document.addEventListener("DOMContentLoaded", () => {
  const loginScreen = document.getElementById("admin-login");
  const app = document.getElementById("admin-app");
  const loginForm = document.getElementById("admin-login-form");
  const loginError = document.getElementById("login-error");
  const logoutBtn = document.getElementById("admin-logout");
  const body = document.getElementById("admin-body");
  const searchInput = document.getElementById("admin-search");

  let allRows = [];

  /* --- Проверка токена при загрузке --- */
  if (VP.getAdminToken()) {
    showApp();
  }

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.hidden = true;
    const key = document.getElementById("admin-key").value.trim();
    if (!key) return;

    try {
      const res = await fetch(VP.api + "/api/admin/login", {
        method: "POST",
        headers: { "X-Admin-Key": key },
      });
      if (!res.ok) throw new Error("Неверный ключ");
      const data = await res.json();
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

  searchInput.addEventListener("input", () => {
    const q = searchInput.value.trim().toLowerCase();
    const list = q
      ? allRows.filter(
          (r) =>
            r.site.toLowerCase().includes(q) ||
            r.category.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q),
        )
      : allRows;
    drawRows(list);
  });

  async function showApp() {
    loginScreen.hidden = true;
    app.hidden = false;
    await loadAll();
  }

  async function loadAll() {
    try {
      const [stats, rows] = await Promise.all([
        VP.apiFetch("/api/admin/stats"),
        VP.apiFetch("/api/admin/services"),
      ]);
      allRows = rows;
      setStats(stats);
      drawRows(rows);
    } catch (err) {
      if (err.status === 401) {
        VP.clearAdminToken();
        location.reload();
        return;
      }
      document.getElementById("admin-error").textContent = err.message;
      document.getElementById("admin-error").hidden = false;
    }
  }

  function setStats(s) {
    document.getElementById("stat-total").textContent = s.total;
    document.getElementById("stat-pending").textContent = s.pending;
    document.getElementById("stat-approved").textContent = s.approved;
    document.getElementById("stat-clicks").textContent = s.clicks;
    document.getElementById("admin-meta").textContent =
      `Всего ${s.total} заявок · ${s.pending} на модерации`;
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
    if (r.status === "verified" || r.status === "pending") {
      const approve = btn("Одобрить", "btn--primary", () =>
        patch(r.id, "approve"),
      );
      const reject = btn("Отклонить", "btn--ghost", () =>
        patch(r.id, "reject"),
      );
      actions.append(approve, reject);
    } else if (r.status === "approved") {
      const reject = btn("Снять", "btn--ghost", () => patch(r.id, "reject"));
      actions.append(reject);
    } else if (r.status === "rejected" && r.reject_reason) {
      const span = document.createElement("span");
      span.style.cssText = "color:var(--muted);font-size:12px";
      span.textContent = r.reject_reason;
      actions.append(span);
    }

    return tr;
  }

  function btn(text, cls, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn " + cls;
    b.style.cssText =
      "height:32px;padding:0 12px;font-size:12px;margin-right:6px";
    b.textContent = text;
    b.addEventListener("click", onClick);
    return b;
  }

  async function patch(id, action) {
    try {
      await VP.apiFetch(`/api/admin/services/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      await loadAll();
    } catch (err) {
      alert(err.message);
    }
  }

  function badge(status) {
    const map = {
      pending: ["Ожидает", "var(--warn-soft)", "var(--warn)"],
      verified: ["На модерации", "var(--primary-soft)", "var(--primary)"],
      approved: ["Опубликован", "var(--good-soft)", "var(--good)"],
      rejected: ["Отклонён", "var(--danger-soft)", "var(--danger)"],
    };
    const [label, bg, color] = map[status] || [
      status,
      "var(--surface-2)",
      "var(--muted)",
    ];
    return `<span style="display:inline-block;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;background:${bg};color:${color}">${label}</span>`;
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
