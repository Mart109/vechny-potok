/* ─────────────────────────────────────────────────────────────
   Вечный поток — API
   POST /api/register           регистрация партнёра
   GET  /api/verify?token=...   подтверждение почты
   GET  /api/links?id=...       ссылки для партнёра
   GET  /api/resend?email=...   повторное письмо
   GET  /api/services           каталог (только verified)
   GET  /go?id=...              короткая ссылка + лог клика
   GET  /api/admin/stats        сводка (заголовок X-Admin-Key)
   GET  /api/admin/partners     список заявок
   GET  /api/admin/clicks       последние клики
   ───────────────────────────────────────────────────────────── */

const RATE = {
  register: { window: 3600, max: 5 },
  resend:   { window: 3600, max: 3 },
  go:       { window: 60,   max: 60 }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    try {
      switch (routeKey(url.pathname, request.method)) {
        case "POST /api/register":      return await register(request, env, cors);
        case "GET /api/verify":         return await verify(url, env);
        case "GET /api/links":          return await links(url, env, cors);
        case "GET /api/resend":         return await resend(url, env, cors);
        case "GET /api/services":       return await services(env, cors);
        case "GET /go":                 return await go(request, url, env);
        case "GET /api/admin/stats":    return await adminStats(request, env, cors);
        case "GET /api/admin/partners": return await adminPartners(request, env, cors);
        case "GET /api/admin/clicks":   return await adminClicks(request, env, cors);
        default:                        return json({ error: "not_found" }, 404, cors);
      }
    } catch (err) {
      console.error("worker_error", err && err.stack || err);
      return json({ error: "server_error" }, 500, cors);
    }
  }
};

/* ————— Регистрация ————— */

async function register(request, env, cors) {
  const ip = clientIp(request);
  const limit = await checkRate(env, ip, "register");
  if (!limit.ok) return json({ error: "rate_limited", retry: limit.retry }, 429, cors);

  const body = await request.json().catch(() => null);
  if (!body) return json({ error: "bad_json" }, 400, cors);

  const site      = str(body.site);
  const category  = str(body.category);
  const landing   = normUrl(body.landingUrl);
  const pay       = normUrl(body.payUrl);
  const email     = str(body.email).toLowerCase();
  const commission = Number(body.commission);

  if (!site || !category || !landing || !pay || !email) {
    return json({ error: "missing_fields" }, 400, cors);
  }
  if (!isEmail(email)) return json({ error: "bad_email" }, 400, cors);
  if (!isUrl(landing) || !isUrl(pay)) return json({ error: "bad_url" }, 400, cors);
  if (!Number.isFinite(commission) || commission < 5 || commission > 50) {
    return json({ error: "bad_commission", min: 5, max: 50 }, 400, cors);
  }

  if (env.TURNSTILE_SECRET) {
    const ok = await checkTurnstile(env, body.turnstileToken, ip);
    if (!ok) return json({ error: "turnstile_failed" }, 400, cors);
  }

  const id = makeId(site);
  const token = randomToken();

  const exists = await env.DB
    .prepare("SELECT id FROM partners WHERE id = ? OR email = ?")
    .bind(id, email)
    .first();
  if (exists) return json({ error: "already_registered" }, 409, cors);

  await env.DB.prepare(
    `INSERT INTO partners
       (id, site, category, landing_url, pay_url, commission, email, verify_token)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, site, category, landing, pay, commission, email, token).run();

  await sendVerification(env, { email, site, token });

  return json({
    id,
    site,
    shortLink: shortLink(env, id),
    fullLink:  withRef(pay, id),
    message:   "Проверьте почту"
  }, 201, cors);
}

/* ————— Подтверждение почты ————— */

async function verify(url, env) {
  const token = url.searchParams.get("token");
  const siteOrigin = env.SITE_ORIGIN;

  if (!token) {
    return Response.redirect(`${siteOrigin}/partner.html?verify=missing`, 302);
  }

  const row = await env.DB
    .prepare("SELECT id FROM partners WHERE verify_token = ? AND verified = 0")
    .bind(token)
    .first();

  if (!row) {
    return Response.redirect(`${siteOrigin}/partner.html?verify=bad`, 302);
  }

  await env.DB.prepare(
    `UPDATE partners
        SET verified = 1,
            verified_at = datetime('now'),
            verify_token = NULL
      WHERE id = ?`
  ).bind(row.id).run();

  return Response.redirect(`${siteOrigin}/partner.html?verify=ok`, 302);
}

/* ————— Ссылки партнёра ————— */

async function links(url, env, cors) {
  const id = url.searchParams.get("id");
  if (!id) return json({ error: "no_id" }, 400, cors);

  const p = await env.DB
    .prepare("SELECT id, site, pay_url, verified FROM partners WHERE id = ?")
    .bind(id)
    .first();

  if (!p) return json({ error: "not_found" }, 404, cors);

  return json({
    id:        p.id,
    site:      p.site,
    shortLink: shortLink(env, p.id),
    fullLink:  withRef(p.pay_url, p.id),
    verified:  !!p.verified
  }, 200, cors);
}

/* ————— Повторное письмо ————— */

async function resend(url, env, cors) {
  const ip = clientIpFromQuery(url);
  const limit = await checkRate(env, ip, "resend");
  if (!limit.ok) return json({ error: "rate_limited", retry: limit.retry }, 429, cors);

  const email = (url.searchParams.get("email") || "").toLowerCase();
  if (!isEmail(email)) return json({ error: "bad_email" }, 400, cors);

  const p = await env.DB
    .prepare("SELECT id, site, verify_token, verified FROM partners WHERE email = ?")
    .bind(email)
    .first();

  // Не раскрываем существование — всегда 200.
  if (!p || p.verified) return json({ ok: true }, 200, cors);

  let token = p.verify_token;
  if (!token) {
    token = randomToken();
    await env.DB.prepare("UPDATE partners SET verify_token = ? WHERE id = ?")
      .bind(token, p.id).run();
  }

  await sendVerification(env, { email, site: p.site, token });
  return json({ ok: true }, 200, cors);
}

/* ————— Каталог ————— */

async function services(env, cors) {
  const { results } = await env.DB.prepare(
    `SELECT id, category, site, landing_url, pay_url, commission
       FROM partners
      WHERE verified = 1
      ORDER BY created_at DESC`
  ).all();

  return json(results.map((p) => ({
    id:         p.id,
    category:   p.category,
    site:       p.site,
    landingUrl: p.landing_url,
    payUrl:     p.pay_url,
    commission: p.commission
  })), 200, cors);
}

/* ————— Короткая ссылка ————— */

async function go(request, url, env) {
  const id = url.searchParams.get("id");
  const home = `${env.SITE_ORIGIN}/index.html`;
  if (!id) return Response.redirect(home, 302);

  const ip = clientIp(request);
  const limit = await checkRate(env, ip, "go");
  if (!limit.ok) return Response.redirect(home, 302);

  const p = await env.DB
    .prepare("SELECT id, landing_url FROM partners WHERE id = ? AND verified = 1")
    .bind(id)
    .first();

  if (!p) return Response.redirect(home, 302);

  const subid = randomToken(10);
  await env.DB.prepare(
    "INSERT INTO clicks (partner_id, subid, ip, ua) VALUES (?, ?, ?, ?)"
  ).bind(p.id, subid, ip, request.headers.get("user-agent") || "").run();

  return Response.redirect(withRef(p.landing_url, p.id, subid), 302);
}

/* ————— Админка ————— */

async function adminStats(request, env, cors) {
  if (!requireAdmin(request, env)) return json({ error: "forbidden" }, 403, cors);

  const [partners, verified, clicks, clicksToday] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM partners").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM partners WHERE verified = 1").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM clicks").first(),
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM clicks WHERE created_at >= datetime('now','-1 day')"
    ).first()
  ]);

  return json({
    partners: partners.n,
    verified: verified.n,
    clicks:   clicks.n,
    clicksToday: clicksToday.n
  }, 200, cors);
}

async function adminPartners(request, env, cors) {
  if (!requireAdmin(request, env)) return json({ error: "forbidden" }, 403, cors);

  const { results } = await env.DB.prepare(
    `SELECT p.id, p.site, p.category, p.email, p.commission,
            p.verified, p.created_at, p.verified_at,
            (SELECT COUNT(*) FROM clicks c WHERE c.partner_id = p.id) AS clicks
       FROM partners p
      ORDER BY p.created_at DESC`
  ).all();

  return json(results, 200, cors);
}

async function adminClicks(request, env, cors) {
  if (!requireAdmin(request, env)) return json({ error: "forbidden" }, 403, cors);

  const { results } = await env.DB.prepare(
    `SELECT c.id, c.partner_id, c.subid, c.ip, c.ua, c.created_at, p.site
       FROM clicks c
       LEFT JOIN partners p ON p.id = c.partner_id
      ORDER BY c.id DESC
      LIMIT 200`
  ).all();

  return json(results, 200, cors);
}

function requireAdmin(request, env) {
  if (!env.ADMIN_KEY) return false;
  const given = request.headers.get("X-Admin-Key") || "";
  return timingSafeEqual(given, env.ADMIN_KEY);
}

/* ————— Rate limiting ————— */

async function checkRate(env, ip, action) {
  const cfg = RATE[action];
  if (!cfg || !ip) return { ok: true };

  const window = Math.floor(Date.now() / 1000 / cfg.window) * cfg.window;

  await env.DB.prepare(
    `INSERT INTO rate_limits (ip, action, window_start, count)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(ip, action, window_start)
     DO UPDATE SET count = count + 1`
  ).bind(ip, action, window).run();

  const row = await env.DB.prepare(
    "SELECT count FROM rate_limits WHERE ip = ? AND action = ? AND window_start = ?"
  ).bind(ip, action, window).first();

  if (row && row.count > cfg.max) {
    const retry = window + cfg.window - Math.floor(Date.now() / 1000);
    return { ok: false, retry };
  }
  return { ok: true };
}

/* ————— Turnstile ————— */

async function checkTurnstile(env, token, ip) {
  if (!token) return false;
  const body = new FormData();
  body.append("secret",   env.TURNSTILE_SECRET);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);

  const res = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body }
  );
  const data = await res.json().catch(() => ({}));
  return !!data.success;
}

/* ————— Письмо ————— */

async function sendVerification(env, { email, site, token }) {
  const link = `${env.SITE_ORIGIN}/api/verify?token=${token}`;

  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e3e8ef;background:#fff;color:#0a1020">
    <div style="padding:22px 26px;background:#1a4fd6;color:#fff">
      <div style="font-size:13px;letter-spacing:1px;text-transform:uppercase;opacity:.85">${escapeHtml(env.SITE_NAME)}</div>
      <div style="font-size:20px;font-weight:700;margin-top:4px">Подтвердите почту</div>
    </div>
    <div style="padding:26px">
      <p style="margin:0 0 14px">Здравствуйте!</p>
      <p style="margin:0 0 14px">
        Вы зарегистрировали сайт <strong>${escapeHtml(site)}</strong>
        в каталоге ${escapeHtml(env.SITE_NAME)}.
      </p>
      <p style="margin:0 0 22px">
        Подтвердите почту, чтобы сайт появился в каталоге и начал принимать клиентов.
      </p>
      <p style="margin:26px 0">
        <a href="${link}"
           style="display:inline-block;background:#1a4fd6;color:#fff;
                  padding:12px 22px;text-decoration:none;font-weight:600">
          Подтвердить почту
        </a>
      </p>
      <p style="color:#5b6577;font-size:13px;margin:22px 0 0">
        Если кнопка не работает — скопируйте ссылку:<br>
        <span style="word-break:break-all">${link}</span>
      </p>
    </div>
    <div style="padding:16px 26px;background:#f6f8fb;color:#5b6577;font-size:12px">
      Письмо отправлено автоматически. Отвечать не нужно.
    </div>
  </div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from:    `${env.SITE_NAME} <${env.FROM_EMAIL}>`,
      to:      [email],
      subject: `Подтвердите почту — ${env.SITE_NAME}`,
      html
    })
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("resend_failed", res.status, text);
  }
}

/* ————— Утилиты ————— */

function routeKey(pathname, method) {
  return `${method} ${pathname}`;
}

function withRef(base, id, subid) {
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}ref=vp&subid=${encodeURIComponent(subid || id)}`;
}

function shortLink(env, id) {
  return `${env.SITE_ORIGIN}/go?id=${encodeURIComponent(id)}`;
}

function makeId(text) {
  const map = {
    а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",
    и:"i",й:"y",к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",
    с:"s",т:"t",у:"u",ф:"f",х:"h",ц:"ts",ч:"ch",ш:"sh",щ:"sch",
    ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya"
  };
  const latin = String(text).toLowerCase()
    .split("").map((c) => map[c] ?? c).join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const suffix = Date.now().toString(36).slice(-4);
  return latin ? `${latin}-${suffix}` : `site-${suffix}`;
}

function randomToken(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function str(v) { return typeof v === "string" ? v.trim() : ""; }

function normUrl(v) {
  const t = str(v);
  return /^https?:\/\//i.test(t) ? t : "https://" + t;
}

function isUrl(v) { return /^https?:\/\/[^\s]+\.[^\s]+/i.test(v); }
function isEmail(v) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v); }

function clientIp(request) {
  return request.headers.get("cf-connecting-ip") || "";
}

function clientIpFromQuery(url) {
  // Резервный вариант для /api/resend, когда запрос идёт без CF-заголовков.
  return url.searchParams.get("ip") || "";
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
}

function json(data, status, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extra }
  });
}

function corsHeaders(request) {
  const allowed = [
    "https://vechny-potok.pages.dev",
    "https://vechny-potok.ru",
    "http://localhost:8080",
    "http://127.0.0.1:8080"
  ];
  const origin = request.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin":  allowed.includes(origin) ? origin : allowed[0],
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key",
    "Access-Control-Max-Age":       "86400",
    "Vary":                         "Origin"
  };
}