"use strict";
(() => {
  const root = document.documentElement;
  root.classList.add("smm-auth-check");
  const goToLogin = () => {
    try { window.SMMApi?.clearSession?.(); } catch (_) {}
    const next = encodeURIComponent(location.pathname.split("/").pop() || "dashboard.html");
    location.replace("login.html?next=" + next);
  };
  root.addEventListener("smm:session-cleared", () => {
    goToLogin();
  });
  document.addEventListener("DOMContentLoaded", async () => {
    const session = window.SMMApi?.readSession?.();
    if (!session) { goToLogin(); return; }
    try {
      const result = await window.SMMApi.getSession();
      if (result?.ok) {
        root.classList.remove("smm-auth-check");
        document.documentElement.dispatchEvent(new CustomEvent("smm:session-verified"));
        return;
      }
      if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
        goToLogin();
        return;
      }
      throw new Error("SESSION_VERIFICATION_UNAVAILABLE");
    } catch (_) {
      root.classList.remove("smm-auth-check");
      const main = document.querySelector("#main-content");
      if (main) {
        const notice = document.createElement("section");
        notice.className = "panel-section auth-connection-notice";
        notice.setAttribute("role", "alert");
        notice.innerHTML = '<h1>Could not verify your session</h1><p>Your saved sign-in has been kept. Please check your connection and try again.</p><button class="button-primary" type="button">Retry verification</button><p><a href="index.html">Return to public home</a></p>';
        notice.querySelector("button").addEventListener("click", () => location.reload());
        main.replaceChildren(notice);
      }
    }
  }, { once: true });
})();