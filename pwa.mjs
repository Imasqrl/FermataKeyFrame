const isIpad = /iPad/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const hint = document.getElementById("installHint");
const status = document.getElementById("offlineStatus");

if (isIpad || isStandalone) {
  hint.hidden = false;
  if (isStandalone) {
    document.getElementById("installTitle").textContent = "Your practice app";
    document.getElementById("installInstructions").textContent = "Choose videos or MP3s from Files. Save projects to Files to keep your work.";
  }
}

if (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  if ("serviceWorker" in navigator && window.isSecureContext) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController) document.getElementById("updateNotice").hidden = false;
      hadController = true;
    });
    document.getElementById("refreshApp").addEventListener("click", () => location.reload());
    navigator.serviceWorker.register("./service-worker.js").then(async () => {
      let timeout;
      try {
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error("Service worker did not become ready.")), 60000);
          })
        ]);
      } finally {
        clearTimeout(timeout);
      }
      status.textContent = "Offline access ready on this device.";
    }).catch(error => {
      status.textContent = "Offline setup failed. Reopen while online.";
      console.error("Offline setup failed:", error);
    });
  } else {
    status.textContent = "Offline access is unavailable in this browser.";
  }
} else {
  status.textContent = "Offline access requires a secure HTTPS address.";
}
