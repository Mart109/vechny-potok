(function () {
  "use strict";

  function init() {
    const form = document.getElementById("partner-form");
    if (!form) return;

    const submitBtn = document.getElementById("submit-btn");
    const consent = document.getElementById("consent");
    const consentBox = document.getElementById("consent-box");
    const countEl = document.getElementById("consent-count");
    const timerEl = document.getElementById("consent-timer");
    const errorBox = document.getElementById("form-error");

    let left = 10;
    if (consent) consent.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
    if (countEl) countEl.textContent = "10";

    const tick = setInterval(function () {
      left -= 1;
      if (countEl) countEl.textContent = left > 0 ? String(left) : "0";
      if (left <= 0) {
        clearInterval(tick);
        if (consent) consent.disabled = false;
        if (consentBox) consentBox.classList.add("is-ready");
        if (timerEl) timerEl.innerHTML = "Теперь можно поставить галочку.";
      }
    }, 1000);

    if (consent) {
      consent.addEventListener("change", function () {
        if (submitBtn) submitBtn.disabled = !consent.checked;
      });
    }

    document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const el = document.getElementById(btn.dataset.copyTarget);
        if (!el) return;
        await VP.copy(el.textContent);
        btn.classList.add("done");
        setTimeout(function () {
          btn.classList.remove("done");
        }, 1200);
      });
    });

    function showError(msg) {
      if (!errorBox) return;
      errorBox.textContent = msg;
      errorBox.hidden = false;
      errorBox.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (errorBox) errorBox.hidden = true;
      if (submitBtn) submitBtn.disabled = true;

      const fd = new FormData(form);
      const payload = {
        site: String(fd.get("site") || "").trim(),
        category: fd.get("category"),
        commission: Number(fd.get("commission")),
        landingUrl: String(fd.get("landingUrl") || "").trim(),
        payUrl: String(fd.get("payUrl") || "").trim(),
        email: String(fd.get("email") || "").trim(),
        password: String(fd.get("password") || ""),
      };

      if (
        !payload.site ||
        !payload.category ||
        !payload.landingUrl ||
        !payload.payUrl ||
        !payload.email
      ) {
        showError("Заполните все поля.");
        if (submitBtn) submitBtn.disabled = !consent.checked;
        return;
      }

      if (payload.password.length < 6) {
        showError("Пароль должен содержать минимум 6 символов.");
        if (submitBtn) submitBtn.disabled = !consent.checked;
        return;
      }

      if (
        !Number.isInteger(payload.commission) ||
        payload.commission < 5 ||
        payload.commission > 50
      ) {
        showError("Комиссия: целое число от 5 до 50.");
        if (submitBtn) submitBtn.disabled = !consent.checked;
        return;
      }

      try {
        const res = await fetch(VP.api.replace(/\/+$/, "") + "/api/services", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const text = await res.text();
        let data = {};
        try {
          data = text ? JSON.parse(text) : {};
        } catch {}
        if (!res.ok) throw new Error(data.error || "Ошибка " + res.status);

        form.hidden = true;

        document.getElementById("result-short").textContent =
          data.shortUrl || "";
        document.getElementById("result-full").textContent = data.fullUrl || "";
        const manageEl = document.getElementById("result-manage");
        if (manageEl) manageEl.textContent = data.manageUrl || "";

        document.getElementById("result").hidden = false;
        document.getElementById("result-alert").hidden = false;
      } catch (err) {
        showError(err.message || "Не удалось отправить заявку.");
        if (submitBtn) submitBtn.disabled = !consent.checked;
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
