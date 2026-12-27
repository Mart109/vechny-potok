const LOCAL_ORIGINS = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://localhost:8788",
  "http://127.0.0.1:8788",
];

function siteOrigin(env) {
  return String(env.SITE_ORIGIN || "https://vechny-potok.pages.dev").replace(
    /\/+$/,
    "",
  );
}

function allowedOrigins(env) {
  return [siteOrigin(env), ...LOCAL_ORIGINS];
}

function corsHeaders(env, origin) {
  const h = new Headers();
  if (origin && allowedOrigins(env).includes(origin)) {
    h.set("Access-Control-Allow-Origin", origin);
    h.set("Access-Control-Allow-Credentials", "true");
    h.set("Vary", "Origin");
  }
  h.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  h.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Admin-Key",
  );
  h.set("Access-Control-Max-Age", "86400");
  return h;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function error(message, status = 400) {
  return json({ error: message }, status);
}

function withCors(response, env, origin, noStore = false) {
  const headers = new Headers(response.headers);
  corsHeaders(env, origin).forEach((value, key) => headers.set(key, value));
  headers.set("X-Content-Type-Options", "nosniff");
  if (noStore) headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function nowIso() {
  return new Date().toISOString();
}

function randomToken(len = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: hexToBytes(saltHex),
      iterations: 10000,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function safeId(site) {
  const translit = {
    а: "a",
    б: "b",
    в: "v",
    г: "g",
    д: "d",
    е: "e",
    ё: "e",
    ж: "zh",
    з: "z",
    и: "i",
    й: "y",
    к: "k",
    л: "l",
    м: "m",
    н: "n",
    о: "o",
    п: "p",
    р: "r",
    с: "s",
    т: "t",
    у: "u",
    ф: "f",
    х: "h",
    ц: "ts",
    ч: "ch",
    ш: "sh",
    щ: "sch",
    ъ: "",
    ы: "y",
    ь: "",
    э: "e",
    ю: "yu",
    я: "ya",
  };

  const base = String(site)
    .toLowerCase()
    .split("")
    .map((ch) => (translit[ch] !== undefined ? translit[ch] : ch))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return base || "site-" + randomToken(4);
}

function isValidEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e));
}

function isValidUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const RATE = new Map();
function rateLimit(key, max = 10, windowMs = 60000) {
  const now = Date.now();
  let entry = RATE.get(key);
  if (!entry || now > entry.reset) {
    entry = { count: 0, reset: now + windowMs };
  }
  entry.count += 1;
  RATE.set(key, entry);
  return entry.count <= max;
}

async function requireAdmin(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;

  const row = await env.DB.prepare(
    "SELECT token, expires_at FROM sessions WHERE token = ?",
  )
    .bind(token)
    .first();

  if (!row) return null;

  if (new Date(row.expires_at).getTime() < Date.now()) {
    try {
      await env.DB.prepare("DELETE FROM sessions WHERE token = ?")
        .bind(token)
        .run();
    } catch (e) {
      console.error("session_cleanup_failed", e);
    }
    return null;
  }
  return token;
}

function sanitizeService(row) {
  return {
    id: row.id,
    site: row.site,
    category: row.category,
    landing_url: row.landing_url,
    pay_url: row.pay_url,
    commission: row.commission,
    email: row.email,
    status: row.status,
    clicks: row.clicks,
    created_at: row.created_at,
    approved_at: row.approved_at || null,
    reject_reason: row.reject_reason || null,
  };
}

function buildLinks(row, apiOrigin, frontOrigin) {
  const shortUrl = apiOrigin + "/go?id=" + encodeURIComponent(row.id);
  const fullUrl =
    row.pay_url +
    (row.pay_url.includes("?") ? "&" : "?") +
    "ref=vp&subid=" +
    encodeURIComponent(row.id);
  const manageUrl = row.manage_token
    ? frontOrigin + "/manage.html?token=" + encodeURIComponent(row.manage_token)
    : "";
  return { shortUrl, fullUrl, manageUrl };
}

/* ============================================================
   PUBLIC
   ============================================================ */

async function handleServicesGet(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, site, category, landing_url, pay_url, commission, clicks
     FROM services
     WHERE status = 'approved'
     ORDER BY commission DESC, clicks DESC`,
  ).all();
  return json(results || []);
}

async function handleServicesPost(request, env, url) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!rateLimit("reg:" + ip, 5, 10 * 60000)) {
    return error("Слишком много попыток. Попробуйте позже.", 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return error("Некорректный JSON", 400);
  }

  const site = String(body.site || "").trim();
  const category = String(body.category || "").trim();
  const commission = Number(body.commission);
  const landingUrl = String(body.landingUrl || "").trim();
  const payUrl = String(body.payUrl || "").trim();
  const email = String(body.email || "")
    .trim()
    .toLowerCase();
  const password = String(body.password || "");

  if (site.length < 2 || site.length > 80)
    return error("Название: 2–80 символов");
  if (!category) return error("Укажите категорию");
  if (!isValidUrl(landingUrl)) return error("Некорректный URL лендинга");
  if (!isValidUrl(payUrl)) return error("Некорректный URL оплаты");
  if (!Number.isInteger(commission) || commission < 5 || commission > 50) {
    return error("Комиссия: целое число от 5 до 50");
  }
  if (!isValidEmail(email)) return error("Некорректный email");
  if (password.length < 6) return error("Пароль: минимум 6 символов");

  let id = safeId(site);
  const exists = await env.DB.prepare("SELECT id FROM services WHERE id = ?")
    .bind(id)
    .first();
  if (exists) id = id + "-" + randomToken(3);

  const manageToken = randomToken(24);
  const salt = randomToken(16);
  const hash = await hashPassword(password, salt);

  await env.DB.prepare(
    `INSERT INTO services
     (id, site, category, landing_url, pay_url, commission, email,
      password_hash, password_salt, status, manage_token)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  )
    .bind(
      id,
      site,
      category,
      landingUrl,
      payUrl,
      commission,
      email,
      hash,
      salt,
      manageToken,
    )
    .run();

  const reqOrigin = request.headers.get("Origin");
  const frontOrigin =
    reqOrigin && allowedOrigins(env).includes(reqOrigin)
      ? reqOrigin
      : siteOrigin(env);

  const links = buildLinks(
    { id, pay_url: payUrl, manage_token: manageToken },
    url.origin,
    frontOrigin,
  );

  return json({ id, ...links }, 201);
}

async function handleGo(request, env, url) {
  const id = url.searchParams.get("id") || "";
  if (!id) return new Response("Not found", { status: 404 });

  const row = await env.DB.prepare(
    "SELECT landing_url, status FROM services WHERE id = ?",
  )
    .bind(id)
    .first();

  if (!row) return new Response("Ссылка недоступна", { status: 410 });
  if (row.status === "hidden")
    return new Response("Сайт временно скрыт", { status: 410 });
  if (row.status !== "approved")
    return new Response("Ссылка недоступна", { status: 410 });

  const ip = request.headers.get("CF-Connecting-IP") || "";
  const ua = (request.headers.get("User-Agent") || "").slice(0, 300);

  try {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE services SET clicks = clicks + 1 WHERE id = ?",
      ).bind(id),
      env.DB.prepare(
        "INSERT INTO clicks (service_id, ip, user_agent) VALUES (?, ?, ?)",
      ).bind(id, ip, ua),
    ]);
  } catch (e) {
    console.error("click_log_failed", e);
  }

  try {
    const dest = new URL(row.landing_url);
    dest.searchParams.set("ref", "vp");
    dest.searchParams.set("subid", id);
    return Response.redirect(dest.toString(), 302);
  } catch {
    return new Response("Некорректный URL лендинга", { status: 500 });
  }
}

/* ============================================================
   PARTNER CABINET
   ============================================================ */

async function handleManageLogin(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!rateLimit("mlogin:" + ip, 10, 5 * 60000)) {
    return error("Слишком много попыток. Попробуйте через 5 минут.", 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return error("Некорректный JSON", 400);
  }

  const email = String(body.email || "")
    .trim()
    .toLowerCase();
  const password = String(body.password || "");
  if (!email || !password) return error("Укажите email и пароль");

  const { results } = await env.DB.prepare(
    `SELECT * FROM services WHERE email = ? ORDER BY created_at DESC LIMIT 20`,
  )
    .bind(email)
    .all();

  for (const row of results || []) {
    if (!row.password_hash || !row.password_salt) continue;
    const hash = await hashPassword(password, row.password_salt);
    if (timingSafeEqual(hash, row.password_hash)) {
      return json({ token: row.manage_token, service: sanitizeService(row) });
    }
  }
  return error("Неверный email или пароль", 401);
}

async function handleManageGet(request, env, url) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!rateLimit("manage:" + ip, 40, 60000))
    return error("Слишком много запросов", 429);

  const token = (url.searchParams.get("token") || "").trim();
  if (!token) return error("Токен не указан", 400);

  const row = await env.DB.prepare(
    "SELECT * FROM services WHERE manage_token = ?",
  )
    .bind(token)
    .first();

  if (!row) return error("Заявка не найдена или удалена", 404);

  const reqOrigin = request.headers.get("Origin");
  const frontOrigin =
    reqOrigin && allowedOrigins(env).includes(reqOrigin)
      ? reqOrigin
      : siteOrigin(env);

  return json({
    ...sanitizeService(row),
    ...buildLinks(row, url.origin, frontOrigin),
  });
}

async function handleManagePatch(request, env, url) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!rateLimit("mpatch:" + ip, 30, 60000))
    return error("Слишком много запросов", 429);

  const token = (url.searchParams.get("token") || "").trim();
  if (!token) return error("Токен не указан", 400);

  const row = await env.DB.prepare(
    "SELECT * FROM services WHERE manage_token = ?",
  )
    .bind(token)
    .first();
  if (!row) return error("Заявка не найдена", 404);

  let body;
  try {
    body = await request.json();
  } catch {
    return error("Некорректный JSON", 400);
  }
  const action = body.action;

  if (action === "hide") {
    if (row.status === "approved") {
      await env.DB.prepare("UPDATE services SET status = 'hidden' WHERE id = ?")
        .bind(row.id)
        .run();
    }
    return json({ ok: true, status: "hidden" });
  }

  if (action === "publish") {
    if (row.status !== "hidden") {
      return error(
        "Сейчас сайт нельзя опубликовать: статус " + row.status,
        400,
      );
    }
    await env.DB.prepare("UPDATE services SET status = 'approved' WHERE id = ?")
      .bind(row.id)
      .run();
    return json({ ok: true, status: "approved" });
  }

  if (action === "update") {
    const site = String(body.site || "").trim();
    const category = String(body.category || "").trim();
    const commission = Number(body.commission);
    const landingUrl = String(body.landingUrl || "").trim();
    const payUrl = String(body.payUrl || "").trim();

    if (site.length < 2 || site.length > 80)
      return error("Название: 2–80 символов");
    if (!category) return error("Укажите категорию");
    if (!isValidUrl(landingUrl)) return error("Некорректный URL лендинга");
    if (!isValidUrl(payUrl)) return error("Некорректный URL оплаты");
    if (!Number.isInteger(commission) || commission < 5 || commission > 50) {
      return error("Комиссия: целое число от 5 до 50");
    }

    const criticalChanged =
      landingUrl !== row.landing_url ||
      payUrl !== row.pay_url ||
      commission !== row.commission;

    let newStatus = row.status;
    let approvedAt = row.approved_at;
    let rejectReason = row.reject_reason;

    if (
      criticalChanged &&
      (row.status === "approved" || row.status === "hidden")
    ) {
      newStatus = "pending";
      approvedAt = null;
      rejectReason = null;
    }

    await env.DB.prepare(
      `UPDATE services
       SET site = ?, category = ?, commission = ?, landing_url = ?, pay_url = ?,
           status = ?, approved_at = ?, reject_reason = ?
       WHERE id = ?`,
    )
      .bind(
        site,
        category,
        commission,
        landingUrl,
        payUrl,
        newStatus,
        approvedAt,
        rejectReason,
        row.id,
      )
      .run();

    return json({ ok: true, status: newStatus });
  }

  return error("Неизвестное действие", 400);
}

async function handleManageDelete(request, env, url) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!rateLimit("mdel:" + ip, 10, 60000))
    return error("Слишком много запросов", 429);

  const token = (url.searchParams.get("token") || "").trim();
  if (!token) return error("Токен не указан", 400);

  const row = await env.DB.prepare(
    "SELECT id FROM services WHERE manage_token = ?",
  )
    .bind(token)
    .first();
  if (!row) return error("Заявка не найдена или уже удалена", 404);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM clicks WHERE service_id = ?").bind(row.id),
    env.DB.prepare("DELETE FROM services WHERE id = ?").bind(row.id),
  ]);

  return json({ ok: true });
}

/* ============================================================
   ADMIN
   ============================================================ */

async function handleAdminLogin(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!rateLimit("login:" + ip, 5, 5 * 60000)) {
    return error("Слишком много попыток входа", 429);
  }
  if (!env.ADMIN_KEY) return error("ADMIN_KEY не настроен на сервере", 500);

  const key = request.headers.get("X-Admin-Key") || "";
  if (key !== env.ADMIN_KEY) return error("Неверный ключ", 401);

  try {
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?")
      .bind(nowIso())
      .run();
  } catch (e) {}

  const token = randomToken(48);
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  await env.DB.prepare("INSERT INTO sessions (token, expires_at) VALUES (?, ?)")
    .bind(token, expires)
    .run();

  return json({ token, expires_at: expires });
}

async function handleAdminStats(env) {
  const total = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM services",
  ).first();
  const pending = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM services WHERE status = 'pending'",
  ).first();
  const approved = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM services WHERE status = 'approved'",
  ).first();
  const hidden = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM services WHERE status = 'hidden'",
  ).first();
  const clicks = await env.DB.prepare(
    "SELECT COALESCE(SUM(clicks), 0) AS c FROM services",
  ).first();

  return json({
    total: total ? total.c : 0,
    pending: pending ? pending.c : 0,
    approved: approved ? approved.c : 0,
    hidden: hidden ? hidden.c : 0,
    clicks: clicks ? clicks.c : 0,
  });
}

async function handleAdminServices(env, url) {
  const status = url.searchParams.get("status");
  const q = (url.searchParams.get("q") || "").trim();

  let sql = `SELECT id, site, category, landing_url, pay_url, commission, email,
                    status, clicks, created_at, approved_at, reject_reason, manage_token
             FROM services WHERE 1=1`;
  const params = [];

  if (
    status &&
    ["pending", "approved", "hidden", "rejected"].includes(status)
  ) {
    sql += " AND status = ?";
    params.push(status);
  }
  if (q) {
    sql += " AND (site LIKE ? OR category LIKE ? OR email LIKE ?)";
    const like = "%" + q + "%";
    params.push(like, like, like);
  }
  sql += " ORDER BY created_at DESC LIMIT 500";

  const stmt = params.length
    ? env.DB.prepare(sql).bind(...params)
    : env.DB.prepare(sql);
  const { results } = await stmt.all();
  return json(results || []);
}

async function handleAdminPatch(request, env, id) {
  if (!id) return error("Не указан id", 400);
  let body;
  try {
    body = await request.json();
  } catch {
    return error("Некорректный JSON", 400);
  }
  const action = body.action;

  const row = await env.DB.prepare("SELECT status FROM services WHERE id = ?")
    .bind(id)
    .first();
  if (!row) return error("Заявка не найдена", 404);

  if (action === "approve") {
    await env.DB.prepare(
      "UPDATE services SET status = 'approved', approved_at = datetime('now'), reject_reason = NULL WHERE id = ?",
    )
      .bind(id)
      .run();
    return json({ ok: true });
  }
  if (action === "reject") {
    const reason = String(
      body.reason || "Не соответствует правилам каталога",
    ).slice(0, 200);
    await env.DB.prepare(
      "UPDATE services SET status = 'rejected', reject_reason = ? WHERE id = ?",
    )
      .bind(reason, id)
      .run();
    return json({ ok: true });
  }
  if (action === "hide") {
    await env.DB.prepare("UPDATE services SET status = 'hidden' WHERE id = ?")
      .bind(id)
      .run();
    return json({ ok: true });
  }
  return error("Действие: approve, reject или hide", 400);
}

async function handleAdminDelete(env, id) {
  if (!id) return error("Не указан id", 400);
  const row = await env.DB.prepare("SELECT id FROM services WHERE id = ?")
    .bind(id)
    .first();
  if (!row) return error("Заявка не найдена", 404);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM clicks WHERE service_id = ?").bind(id),
    env.DB.prepare("DELETE FROM services WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}

/* ============================================================
   ROUTER
   ============================================================ */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const method = request.method;

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(env, origin),
      });
    }

    const isPrivate =
      url.pathname.startsWith("/api/manage") ||
      url.pathname.startsWith("/api/admin");
    const respond = (res) => withCors(res, env, origin, isPrivate);

    try {
      if (url.pathname === "/api/services" && method === "GET") {
        return respond(await handleServicesGet(env));
      }
      if (url.pathname === "/api/services" && method === "POST") {
        return respond(await handleServicesPost(request, env, url));
      }
      if (url.pathname === "/go" && method === "GET") {
        return await handleGo(request, env, url);
      }

      /* Cabinet */
      if (url.pathname === "/api/manage/login" && method === "POST") {
        return respond(await handleManageLogin(request, env));
      }
      if (url.pathname === "/api/manage" && method === "GET") {
        return respond(await handleManageGet(request, env, url));
      }
      if (url.pathname === "/api/manage" && method === "PATCH") {
        return respond(await handleManagePatch(request, env, url));
      }
      if (url.pathname === "/api/manage" && method === "DELETE") {
        return respond(await handleManageDelete(request, env, url));
      }

      /* Admin */
      if (url.pathname === "/api/admin/login" && method === "POST") {
        return respond(await handleAdminLogin(request, env));
      }

      if (url.pathname.startsWith("/api/admin/")) {
        const token = await requireAdmin(request, env);
        if (!token) return respond(error("Unauthorized", 401));

        if (url.pathname === "/api/admin/stats" && method === "GET") {
          return respond(await handleAdminStats(env));
        }
        if (url.pathname === "/api/admin/services" && method === "GET") {
          return respond(await handleAdminServices(env, url));
        }
        if (
          url.pathname.startsWith("/api/admin/services/") &&
          method === "PATCH"
        ) {
          const id = decodeURIComponent(url.pathname.split("/").pop() || "");
          return respond(await handleAdminPatch(request, env, id));
        }
        if (
          url.pathname.startsWith("/api/admin/services/") &&
          method === "DELETE"
        ) {
          const id = decodeURIComponent(url.pathname.split("/").pop() || "");
          return respond(await handleAdminDelete(env, id));
        }
        if (url.pathname === "/api/admin/logout" && method === "POST") {
          await env.DB.prepare("DELETE FROM sessions WHERE token = ?")
            .bind(token)
            .run();
          return respond(json({ ok: true }));
        }
      }

      return respond(error("Not found", 404));
    } catch (e) {
      console.error("unhandled", e);
      return respond(error("Внутренняя ошибка", 500));
    }
  },
};
