window.VP = window.VP || {};

/* ⚠️ ЗАМЕНИ на URL своего воркера (вида https://....workers.dev) */
VP.api = "https://vechny-potok-api.vechny-potok.workers.dev";

/* Техническая метка реферала (не меняем) */
VP.ref = "vp";

/* ---------- Ссылки ---------- */

VP.shortLink = function (id) {
  return VP.api.replace(/\/+$/, "") + "/go?id=" + encodeURIComponent(id);
};

VP.withRef = function (base, subid) {
  if (!base) return "";
  const sep = base.includes("?") ? "&" : "?";
  return base + sep + "ref=" + VP.ref + "&subid=" + encodeURIComponent(subid);
};

/* ---------- Копирование в буфер ---------- */

VP.copy = async function (text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } catch {}
    ta.remove();
    return true;
  }
};

/* ---------- Админ-сессия (токен в localStorage) ---------- */

VP.getAdminToken = function () {
  try {
    return localStorage.getItem("vp_admin_token") || null;
  } catch {
    return null;
  }
};

VP.setAdminToken = function (token) {
  try {
    localStorage.setItem("vp_admin_token", token);
  } catch {}
};

VP.clearAdminToken = function () {
  try {
    localStorage.removeItem("vp_admin_token");
  } catch {}
};

/* ---------- Универсальный fetch с авторизацией ---------- */

VP.apiFetch = async function (path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});

  if (opts.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const token = VP.getAdminToken();
  if (token && !headers["Authorization"]) {
    headers["Authorization"] = "Bearer " + token;
  }

  const res = await fetch(VP.api.replace(/\/+$/, "") + path, {
    ...opts,
    headers,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const msg = data && data.error ? data.error : "Ошибка " + res.status;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
};
