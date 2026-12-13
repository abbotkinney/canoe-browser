(() => {
  const checkbox = document.getElementById("terms");
  const button = document.getElementById("continue");
  const feedback = document.getElementById("feedback");
  checkbox.addEventListener("change", () => { button.disabled = !checkbox.checked; });
  button.addEventListener("click", () => {
    // Fail closed until the openNDS ThemeSpec adapter is installed.
    button.disabled = true;
    feedback.textContent = "The portal preview is not connected to openNDS. No network access was granted.";
    document.getElementById("gatewayState").textContent = "Gateway adapter not installed";
    document.getElementById("statePill").textContent = "NOT CONNECTED";
  });
})();