const waitSeconds = 10;

function startConsentCountdown(options) {
  const checkbox = document.getElementById(options.checkboxId);
  const submitButton = document.getElementById(options.submitId);
  const timerLabel = document.getElementById(options.timerId);

  let secondsLeft = waitSeconds;

  checkbox.disabled = true;
  submitButton.disabled = true;
  updateLabel();

  const tick = setInterval(() => {
    secondsLeft -= 1;
    if (secondsLeft <= 0) {
      clearInterval(tick);
      timerLabel.textContent = "Соглашение доступно для подтверждения.";
      timerLabel.classList.add("ready");
      checkbox.disabled = false;
      return;
    }
    updateLabel();
  }, 1000);

  function updateLabel() {
    timerLabel.textContent =
      "Прочитайте соглашение. Осталось " + secondsLeft + " сек.";
  }

  checkbox.addEventListener("change", () => {
    submitButton.disabled = !checkbox.checked;
  });
}