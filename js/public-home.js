"use strict";
document.addEventListener("DOMContentLoaded", async () => {
  if (!window.SMMApi?.readSession?.()) return;
  try {
    const result = await window.SMMApi.getSession();
    if (result?.ok) window.location.replace("dashboard.html");
  } catch (_) {
    // Keep the public page available during temporary API/network failures.
  }
});