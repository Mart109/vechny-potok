window.VP = window.VP || {};

const isLocal =
  location.hostname === "localhost" || location.hostname === "127.0.0.1";

VP.api = isLocal
  ? "http://localhost:8787"
  : "https://vechny-potok-api.vechny-potok.workers.dev";

VP.ref = "vp";

VP.shortLink = function (id) {
  return VP.api.replace(/\/+$/, "") + "/go?id=" + encodeURIComponent(id);
};

VP.withRef = function (base, subid) {
  if (!base) return "";
  const sep = base.includes("?") ? "&" : "?";
  return base + sep + "ref=" + VP.ref + "&subid=" + encodeURIComponent(subid);
};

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

VP.getAdminToken = function () {
  try {
    return localStorage.getItem("vp_admin_token") || null;
  } catch {
    return null;
  }
};
VP.setAdminToken = function (t) {
  try {
    localStorage.setItem("vp_admin_token", t);
  } catch {}
};
VP.clearAdminToken = function () {
  try {
    localStorage.removeItem("vp_admin_token");
  } catch {}
};

VP.getManageToken = function () {
  try {
    return localStorage.getItem("vp_manage_token") || null;
  } catch {
    return null;
  }
};
VP.setManageToken = function (t) {
  try {
    localStorage.setItem("vp_manage_token", t);
  } catch {}
};
VP.clearManageToken = function () {
  try {
    localStorage.removeItem("vp_manage_token");
  } catch {}
};

VP.apiFetch = async function (path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});
  if (opts.body && !headers["Content-Type"])
    headers["Content-Type"] = "application/json";
  const token = VP.getAdminToken();
  if (token && !headers["Authorization"])
    headers["Authorization"] = "Bearer " + token;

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
