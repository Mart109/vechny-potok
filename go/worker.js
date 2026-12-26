const LOCAL_ORIGINS = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://localhost:8788",
  "http://127.0.0.1:8788",
];

/* ---------- Helpers ---------- */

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

function withCors(response, env, origin) {
  const headers = new Headers(response.headers);
  corsHeaders(env, origin).forEach((value, key) => headers.set(key, value));
  headers.set("X-Content-Type-Options", "nosniff");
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

function safeId(site) {
  return (
    String(site)
      .toLowerCase()
      .replace(/[^a-z0-9а-яё]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || randomToken(6)
  );
}

function isValidEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

function isValidUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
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

/* ---------- Rate limiting (in-memory per isolate) ---------- */

const RATE = new Map();
function rateLimit(key, max = 10, windowMs = 60_000) {
  const now = Date.now();
  let entry = RATE.get(key);
  if (!entry || now > entry.reset) {
    entry = { count: 0, reset: now + windowMs };
  }
  entry.count += 1;
  RATE.set(key, entry);
  return entry.count <= max;
}

/* ---------- Admin sessions (D1) ---------- */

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
    } catch {}
    return null;
  }

  return token;
}

/* ---------- Resend ---------- */

async function sendVerifyEmail(env, apiOrigin, to, site, token) {
  if (!env.RESEND_API_KEY) {
    console.log("RESEND_API_KEY missing, email skipped");
    return;
  }

  const brand = env.SITE_NAME || "Ввысь";
  const verifyUrl =
    apiOrigin + "/api/verify?token=" + encodeURIComponent(token);

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;color:#0f172a">
      <h2 style="margin:0 0 8px;font-size:22px">Подтвердите почту</h2>
      <p style="color:#475569;line-height:1.6;margin:0 0 16px">
        Вы добавили <b>${escapeHtml(site)}</b> в каталог «${escapeHtml(brand)}».
        Нажмите кнопку ниже — после этого заявка уйдёт на модерацию.
      </p>
      <p style="margin:24px 0">
        <a href="${verifyUrl}"
           style="display:inline-block;background:#2563eb;color:#ffffff;padding:12px 24px;
                  border-radius:8px;text-decoration:none;font-weight:600">
          Подтвердить почту
        </a>
      </p>
      <p style="color:#94a3b8;font-size:12px;line-height:1.5;margin:0">
        Если кнопка не работает — скопируйте ссылку:<br>
        <span style="word-break:break-all">${verifyUrl}</span>
      </p>
    </div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${brand} <${env.FROM_EMAIL || "onboarding@resend.dev"}>`,
      to: [to],
      subject: `Подтвердите почту — ${brand}`,
      html,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("resend_failed", res.status, text);
  }
}

/* ============================================================
   PUBLIC HANDLERS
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
  if (!rateLimit("reg:" + ip, 5, 10 * 60_000)) {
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

  if (site.length < 2 || site.length > 80)
    return error("Название: 2–80 символов");
  if (!category) return error("Укажите категорию");
  if (!isValidUrl(landingUrl)) return error("Некорректный URL лендинга");
  if (!isValidUrl(payUrl)) return error("Некорректный URL оплаты");
  if (!Number.isInteger(commission) || commission < 5 || commission > 50) {
    return error("Доля: целое число от 5 до 50");
  }
  if (!isValidEmail(email)) return error("Некорректный email");

  const id = safeId(site);
  const exists = await env.DB.prepare("SELECT id FROM services WHERE id = ?")
    .bind(id)
    .first();
  if (exists) {
    return error("Сайт с таким названием уже есть. Измените название.", 409);
  }

  const verifyToken = randomToken(24);

  await env.DB.prepare(
    `INSERT INTO services
     (id, site, category, landing_url, pay_url, commission, email, status, verify_token)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  )
    .bind(
      id,
      site,
      category,
      landingUrl,
      payUrl,
      commission,
      email,
      verifyToken,
    )
    .run();

  const apiOrigin = url.origin;

  try {
    await sendVerifyEmail(env, apiOrigin, email, site, verifyToken);
  } catch (e) {
    console.error("send_email_error", e);
  }

  const shortUrl = apiOrigin + "/go?id=" + encodeURIComponent(id);
  const fullUrl =
    payUrl +
    (payUrl.includes("?") ? "&" : "?") +
    "ref=vp&subid=" +
    encodeURIComponent(id);

  return json({ id, shortUrl, fullUrl }, 201);
}

async function handleVerify(env, token) {
  const back = siteOrigin(env) + "/partner.html";

  if (!token) {
    return Response.redirect(back + "?verify=invalid", 302);
  }

  const row = await env.DB.prepare(
    "SELECT id, status FROM services WHERE verify_token = ?",
  )
    .bind(token)
    .first();

  if (!row) {
    return Response.redirect(back + "?verify=invalid", 302);
  }

  if (row.status === "pending") {
    await env.DB.prepare(
      "UPDATE services SET status = 'verified', verified_at = datetime('now'), verify_token = NULL WHERE id = ?",
    )
      .bind(row.id)
      .run();
  }

  return Response.redirect(back + "?verify=ok", 302);
}

async function handleGo(request, env, url) {
  const id = url.searchParams.get("id") || "";
  if (!id) return new Response("Not found", { status: 404 });

  const row = await env.DB.prepare(
    "SELECT landing_url, status FROM services WHERE id = ?",
  )
    .bind(id)
    .first();

  if (!row || row.status !== "approved") {
    return new Response("Ссылка недоступна", { status: 410 });
  }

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

  const dest = new URL(row.landing_url);
  dest.searchParams.set("ref", "vp");
  dest.searchParams.set("subid", id);
  return Response.redirect(dest.toString(), 302);
}

/* ============================================================
   ADMIN HANDLERS
   ============================================================ */

async function handleAdminLogin(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!rateLimit("login:" + ip, 5, 5 * 60_000)) {
    return error("Слишком много попыток входа", 429);
  }

  if (!env.ADMIN_KEY) {
    return error("ADMIN_KEY не настроен на сервере", 500);
  }

  const key = request.headers.get("X-Admin-Key") || "";
  if (key !== env.ADMIN_KEY) {
    return error("Неверный ключ", 401);
  }

  try {
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?")
      .bind(nowIso())
      .run();
  } catch {}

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
    "SELECT COUNT(*) AS c FROM services WHERE status IN ('pending','verified')",
  ).first();
  const approved = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM services WHERE status = 'approved'",
  ).first();
  const clicks = await env.DB.prepare(
    "SELECT COALESCE(SUM(clicks), 0) AS c FROM services",
  ).first();

  return json({
    total: total ? total.c : 0,
    pending: pending ? pending.c : 0,
    approved: approved ? approved.c : 0,
    clicks: clicks ? clicks.c : 0,
  });
}

async function handleAdminServices(env, url) {
  const status = url.searchParams.get("status");
  const q = (url.searchParams.get("q") || "").trim();

  let sql = `SELECT id, site, category, landing_url, pay_url, commission, email,
                    status, clicks, created_at, verified_at, approved_at, reject_reason
             FROM services WHERE 1=1`;
  const params = [];

  if (
    status &&
    ["pending", "verified", "approved", "rejected"].includes(status)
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

  const { results } = await env.DB.prepare(sql)
    .bind(...params)
    .all();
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

  return error("Действие: approve или reject", 400);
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

    const respond = (res) => withCors(res, env, origin);

    try {
      /* ---- public ---- */

      if (url.pathname === "/api/services" && method === "GET") {
        return respond(await handleServicesGet(env));
      }

      if (url.pathname === "/api/services" && method === "POST") {
        return respond(await handleServicesPost(request, env, url));
      }

      if (url.pathname === "/api/verify" && method === "GET") {
        return await handleVerify(env, url.searchParams.get("token"));
      }

      if (url.pathname === "/go" && method === "GET") {
        return await handleGo(request, env, url);
      }

      /* ---- admin login ---- */

      if (url.pathname === "/api/admin/login" && method === "POST") {
        return respond(await handleAdminLogin(request, env));
      }

      /* ---- admin protected ---- */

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
