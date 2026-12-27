(function () {
  "use strict";

  let currentToken = null;
  let currentService = null;

  document.addEventListener("DOMContentLoaded", () => {
    const loginView = document.getElementById("login-view");
    const cabinetView = document.getElementById("cabinet-view");
    const loginForm = document.getElementById("login-form");
    const loginError = document.getElementById("login-error");
    const globalError = document.getElementById("cabinet-error");

    const editForm = document.getElementById("edit-form");
    const editError = document.getElementById("edit-error");

    const statusMap = {
      pending: { text: "Ожидает модерации", cls: "st-pending" },
      approved: { text: "Опубликован", cls: "st-approved" },
      hidden: { text: "Скрыт с публикации", cls: "st-hidden" },
      rejected: { text: "Отклонён", cls: "st-rejected" },
    };

    function showGlobalError(msg) {
      globalError.textContent = msg;
      globalError.hidden = false;
      globalError.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function clearGlobalError() {
      globalError.hidden = true;
    }

    /* ---------- Копирование ---------- */
    document.querySelectorAll("[data-copy-target]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const el = document.getElementById(btn.dataset.copyTarget);
        if (!el) return;
        await VP.copy(el.textContent);
        btn.classList.add("done");
        setTimeout(() => btn.classList.remove("done"), 1200);
      });
    });

    /* ---------- Загрузка по токену ---------- */
    async function loadByToken(token) {
      clearGlobalError();
      const res = await fetch(
        VP.api.replace(/\/+$/, "") +
          "/api/manage?token=" +
          encodeURIComponent(token),
        { cache: "no-store" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Заявка не найдена");

      currentToken = token;
      currentService = data;
      VP.setManageToken(token);
      renderCabinet(data);
    }

    /* ---------- Отрисовка кабинета ---------- */
    function renderCabinet(s) {
      loginView.hidden = true;
      cabinetView.hidden = false;
      document.getElementById("deleted-box").hidden = true;

      document.getElementById("m-site").textContent = s.site || "—";
      document.getElementById("m-category").textContent = s.category || "—";

      const st = statusMap[s.status] || { text: s.status, cls: "st-pending" };
      const badge = document.getElementById("m-status-badge");
      badge.textContent = st.text;
      badge.className = "status-badge " + st.cls;

      document.getElementById("m-meta").innerHTML =
        '<span class="cat">' +
        escapeHtml(s.category || "") +
        "</span> " +
        '<span class="status-badge ' +
        st.cls +
        '">' +
        escapeHtml(st.text) +
        "</span>";

      document.getElementById("m-commission").textContent =
        (s.commission ?? "—") + "%";
      document.getElementById("m-clicks").textContent = String(s.clicks ?? 0);
      document.getElementById("m-created").textContent = (
        s.created_at || ""
      ).slice(0, 10);

      const shortEl = document.getElementById("m-short");
      const fullEl = document.getElementById("m-full");
      const shortOpen = document.getElementById("m-short-open");

      shortEl.textContent = s.shortUrl || "";
      fullEl.textContent = s.fullUrl || "";
      if (shortOpen) shortOpen.href = s.shortUrl || "#";

      /* Алерт статуса */
      const alertBox = document.getElementById("m-status-alert");
      alertBox.hidden = false;
      alertBox.className = "alert";

      if (s.status === "pending") {
        alertBox.classList.add("alert--warn");
        alertBox.innerHTML =
          "<strong>На модерации.</strong> Сайт появится в каталоге после проверки. Короткая ссылка пока не работает.";
      } else if (s.status === "approved") {
        alertBox.classList.add("alert--good");
        alertBox.innerHTML =
          "<strong>Опубликован.</strong> Сайт отображается в каталоге, короткая ссылка работает.";
      } else if (s.status === "hidden") {
        alertBox.classList.add("alert--warn");
        alertBox.innerHTML =
          "<strong>Скрыт с публикации.</strong> Короткая ссылка временно не работает. Вы можете вернуть сайт в каталог кнопкой ниже.";
      } else if (s.status === "rejected") {
        alertBox.classList.add("alert--danger");
        alertBox.innerHTML =
          "<strong>Отклонён.</strong> Причина: " +
          escapeHtml(s.reject_reason || "не указана") +
          ". Вы можете исправить данные и отправить повторно на модерацию.";
      }

      /* Кнопки видимости */
      const btnHide = document.getElementById("btn-hide");
      const btnPublish = document.getElementById("btn-publish");
      btnHide.hidden = s.status !== "approved";
      btnPublish.hidden = s.status !== "hidden";

      /* Заполняем форму редактирования */
      document.getElementById("edit-site").value = s.site || "";
      document.getElementById("edit-category").value = s.category || "Другое";
      document.getElementById("edit-commission").value = s.commission || 10;
      document.getElementById("edit-landing").value = s.landing_url || "";
      document.getElementById("edit-pay").value = s.pay_url || "";
      editForm.hidden = true;
      editError.hidden = true;
    }

    /* ---------- Вход по email + паролю ---------- */
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      loginError.hidden = true;
      clearGlobalError();

      const email = document.getElementById("login-email").value.trim();
      const password = document.getElementById("login-password").value;
      if (!email || !password) return;

      try {
        const res = await fetch(
          VP.api.replace(/\/+$/, "") + "/api/manage/login",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
          },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Неверный email или пароль");

        VP.setManageToken(data.token);
        currentToken = data.token;
        currentService = data.service;
        await loadByToken(data.token);
      } catch (err) {
        loginError.textContent = err.message || "Ошибка входа";
        loginError.hidden = false;
      }
    });

    /* ---------- Выход ---------- */
    document.getElementById("btn-logout").addEventListener("click", () => {
      VP.clearManageToken();
      currentToken = null;
      currentService = null;
      cabinetView.hidden = true;
      loginView.hidden = false;
      document.getElementById("login-password").value = "";
      history.replaceState(null, "", location.pathname);
    });

    /* ---------- Скрыть / Опубликовать ---------- */
    async function patchManage(body) {
      const res = await fetch(
        VP.api.replace(/\/+$/, "") +
          "/api/manage?token=" +
          encodeURIComponent(currentToken),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Ошибка обновления");
      return data;
    }

    document.getElementById("btn-hide").addEventListener("click", async () => {
      try {
        await patchManage({ action: "hide" });
        await loadByToken(currentToken);
      } catch (err) {
        showGlobalError(err.message);
      }
    });

    document
      .getElementById("btn-publish")
      .addEventListener("click", async () => {
        try {
          await patchManage({ action: "publish" });
          await loadByToken(currentToken);
        } catch (err) {
          showGlobalError(err.message);
        }
      });

    /* ---------- Редактирование ---------- */
    document.getElementById("btn-edit-toggle").addEventListener("click", () => {
      editForm.hidden = !editForm.hidden;
      editError.hidden = true;
    });

    document.getElementById("edit-cancel").addEventListener("click", () => {
      editForm.hidden = true;
      if (currentService) renderCabinet(currentService);
    });

    editForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      editError.hidden = true;

      const payload = {
        action: "update",
        site: document.getElementById("edit-site").value.trim(),
        category: document.getElementById("edit-category").value,
        commission: Number(document.getElementById("edit-commission").value),
        landingUrl: document.getElementById("edit-landing").value.trim(),
        payUrl: document.getElementById("edit-pay").value.trim(),
      };

      try {
        const data = await patchManage(payload);
        await loadByToken(currentToken);
        if (data.status === "pending") {
          showGlobalError(
            "Данные сохранены. Так как изменились ссылки или комиссия, заявка отправлена на повторную модерацию.",
          );
        }
      } catch (err) {
        editError.textContent = err.message || "Не удалось сохранить";
        editError.hidden = false;
      }
    });

    /* ---------- Удаление ---------- */
    const deleteStartWrap = document.getElementById("delete-start-wrap");
    const deleteConfirmBox = document.getElementById("delete-confirm-box");

    document.getElementById("delete-start").addEventListener("click", () => {
      deleteStartWrap.hidden = true;
      deleteConfirmBox.hidden = false;
    });

    document.getElementById("delete-cancel").addEventListener("click", () => {
      deleteStartWrap.hidden = false;
      deleteConfirmBox.hidden = true;
    });

    document
      .getElementById("delete-yes")
      .addEventListener("click", async () => {
        try {
          const res = await fetch(
            VP.api.replace(/\/+$/, "") +
              "/api/manage?token=" +
              encodeURIComponent(currentToken),
            { method: "DELETE" },
          );
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Не удалось удалить");

          VP.clearManageToken();
          currentToken = null;
          currentService = null;
          cabinetView.hidden = true;
          loginView.hidden = true;
          document.getElementById("deleted-box").hidden = false;
          history.replaceState(null, "", location.pathname);
        } catch (err) {
          showGlobalError(err.message);
        }
      });

    /* ---------- Автостарт ---------- */
    async function start() {
      const params = new URLSearchParams(location.search);
      const urlToken = (params.get("token") || "").trim();

      if (urlToken) {
        VP.setManageToken(urlToken);
        history.replaceState(null, "", location.pathname);
        try {
          await loadByToken(urlToken);
          return;
        } catch {
          VP.clearManageToken();
        }
      }

      const stored = VP.getManageToken();
      if (stored) {
        try {
          await loadByToken(stored);
          return;
        } catch {
          VP.clearManageToken();
        }
      }

      loginView.hidden = false;
      cabinetView.hidden = true;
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

    start();
  });
})();
