const form       = document.getElementById("partner-form");
const statusBox  = document.getElementById("status");
const resultBox  = document.getElementById("result");
const waitingBox = document.getElementById("waiting");

startConsentCountdown({
  checkboxId: "agree",
  submitId: "submit",
  timerId: "timer"
});

/* Автовывод статуса, если вернулись с ?verify=ok/bad/missing */
(function checkReturn() {
  const status = new URLSearchParams(location.search).get("verify");
  if (!status) return;
  const map = {
    ok:      "Почта подтверждена. Сайт появился в каталоге.",
    bad:     "Ссылка недействительна или уже использована.",
    missing: "В ссылке нет токена."
  };
  statusBox.textContent = map[status] || "";
  statusBox.classList.toggle("ok", status === "ok");
})();

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.checkValidity()) return form.reportValidity();

  const data = new FormData(form);
  const payload = {
    site:       String(data.get("site")).trim(),
    category:   String(data.get("category")).trim(),
    landingUrl: normalizeUrl(data.get("landingUrl")),
    payUrl:     normalizeUrl(data.get("payUrl")),
    commission: Number(data.get("commission")),
    email:      String(data.get("email")).trim().toLowerCase()
  };

  if (window.turnstile) {
    payload.turnstileToken =
      form.querySelector("[name='cf-turnstile-response']")?.value || "";
  }

  statusBox.textContent = "Отправляем…";
  statusBox.classList.remove("ok");

  try {
    const response = await fetch(VP.api + "/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json();

    if (!response.ok) {
      statusBox.textContent = describeError(result);
      return;
    }

    showResult(result);
    showWaiting(payload.email);
    form.querySelectorAll("input").forEach((i) => { i.value = ""; });
    form.querySelector("#commission").value = "10";
    form.querySelector("#agree").checked = false;
    form.querySelector("#submit").disabled = true;

    if (window.turnstile) window.turnstile.reset();

    statusBox.textContent = "";
  } catch (err) {
    statusBox.textContent = "Сеть недоступна. Попробуйте позже.";
  }
});

function describeError(err) {
  switch (err && err.error) {
    case "already_registered": return "Такой сайт или email уже зарегистрирован.";
    case "bad_commission":     return "Комиссия должна быть от 5 до 50%.";
    case "bad_email":          return "Проверьте адрес почты.";
    case "bad_url":            return "Ссылки должны начинаться с https://";
    case "missing_fields":     return "Заполните все поля.";
    case "rate_limited":       return "Слишком много попыток. Попробуйте позже.";
    case "turnstile_failed":   return "Проверка от бота не пройдена.";
    default:                   return "Не удалось отправить заявку.";
  }
}

function showResult(result) {
  resultBox.hidden = false;

  resultBox.querySelector("[data-field='id']").textContent      = result.id;
  resultBox.querySelector("[data-field='short']").textContent   = result.shortLink;
  resultBox.querySelector("[data-field='full']").textContent    = result.fullLink;
  resultBox.querySelector("[data-field='snippet']").textContent =
    `<a href="${result.fullLink}" rel="noopener">Купить</a>`;

  resultBox.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.onclick = () => copyFrom(btn);
  });

  resultBox.scrollIntoView({ behavior: "smooth", block: "start" });
}

function showWaiting(email) {
  waitingBox.hidden = false;
  waitingBox.querySelector("[data-email]").textContent = email;
}

async function copyFrom(button) {
  const field = button.dataset.copy;
  const value = document.querySelector(`[data-field='${field}']`).textContent;
  if (!value) return;

  await VP.copy(value);

  const label = button.textContent;
  button.textContent = "Скопировано";
  button.disabled = true;
  setTimeout(() => { button.textContent = label; button.disabled = false; }, 1400);
}

function normalizeUrl(v) {
  const t = String(v || "").trim();
  return /^https?:\/\//i.test(t) ? t : "https://" + t;
}