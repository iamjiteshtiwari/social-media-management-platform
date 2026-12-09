"use strict";
window.SMMPageInitializers = window.SMMPageInitializers || {};
window.SMMPageInitializers.metaAccounts = function () {
  const root = document.querySelector("#main-content");
  if (!root || root.dataset.metaAccountsInitialized === "true") return;
  root.dataset.metaAccountsInitialized = "true";

  const feedback = root.querySelector("#meta-connection-feedback");
  const brandSelect = root.querySelector("#meta-brand-select");
  const pageSelect = root.querySelector("#meta-page-select");
  const startButtons = [...root.querySelectorAll("[data-meta-connect-start]")];
  const refreshButton = root.querySelector("[data-meta-refresh-pages]");
  const connectButton = root.querySelector("[data-meta-connect-page]");
  const brandCount = root.querySelector("#meta-brand-count");
  const brandCountNote = root.querySelector("#meta-brand-count-note");
  const connectedCount = root.querySelector("#meta-connected-count");
  const integrationStatus = root.querySelector("#facebook-integration-status");

  const announce = (message, isError = false) => {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", Boolean(isError));
  };
  const setBusy = (button, busy, busyText) => {
    if (!button) return;
    if (busy) {
      button.dataset.originalText = button.textContent;
      button.disabled = true;
      if (busyText) button.textContent = busyText;
    } else {
      button.disabled = false;
      if (button.dataset.originalText) {
        button.textContent = button.dataset.originalText;
        delete button.dataset.originalText;
      }
    }
  };
  const setOptions = (select, items, placeholder, valueKey, labelKey) => {
    if (!select) return;
    const previousValue = select.value;
    select.replaceChildren();
    const first = document.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    select.appendChild(first);
    items.forEach((item) => {
      const id = item && item[valueKey] != null ? String(item[valueKey]) : "";
      if (!id) return;
      const option = document.createElement("option");
      option.value = id;
      option.textContent = String(item[labelKey] || id);
      select.appendChild(option);
    });
    if (previousValue && [...select.options].some((option) => option.value === previousValue)) {
      select.value = previousValue;
    }
  };
  const updateConnectAvailability = () => {
    if (connectButton) {
      connectButton.disabled = !brandSelect?.value || !pageSelect?.value;
    }
  };
  brandSelect?.addEventListener("change", updateConnectAvailability);
  pageSelect?.addEventListener("change", updateConnectAvailability);
  updateConnectAvailability();

  const getSessionToken = () => window.SMMApi?.readSession()?.token || "";
  const showSessionExpired = () => {
    announce("Your session is no longer valid. Please sign in again.", true);
    window.location.assign("login.html");
  };
  const handleApiFailure = (result, fallback) => {
    if (result?.code === "SESSION_INVALID" || result?.code === "SESSION_MISSING") {
      showSessionExpired();
      return;
    }
    announce(result?.message || result?.code || fallback, true);
  };

  async function loadBrands() {
    const token = getSessionToken();
    if (!token) return showSessionExpired();
    const result = await window.SMMApi.listBrands(token);
    if (!result?.ok) {
      setOptions(brandSelect, [], "Brands unavailable — retry", "brand_id", "brand_name");
      if (brandCount) brandCount.textContent = "—";
      if (brandCountNote) brandCountNote.textContent = "Could not load brands";
      handleApiFailure(result, "Could not load your brands. Please retry.");
      throw new Error(result?.code || "BRANDS_UNAVAILABLE");
    }
    const brands = Array.isArray(result.brands) ? result.brands : [];
    setOptions(brandSelect, brands, brands.length ? "Choose a brand" : "No active brands found", "brand_id", "brand_name");
    updateConnectAvailability();
    if (brandCount) brandCount.textContent = String(brands.length);
    if (brandCountNote) brandCountNote.textContent = brands.length ? "Active brands in your workspace" : "Create a brand before connecting a Page";
    if (!brands.length) announce("No active brands found. Create a brand first, then connect a Facebook Page.", true);
    return brands;
  }

  async function loadPages() {
    const token = getSessionToken();
    if (!token) return showSessionExpired();
    announce("Loading Facebook Pages…");
    const result = await window.SMMApi.listMetaPendingPages(token);
    if (!result?.ok) {
      handleApiFailure(result, "Could not load Facebook Pages. Please retry.");
      throw new Error(result?.code || "PAGES_UNAVAILABLE");
    }
    const pages = Array.isArray(result.pages) ? result.pages : [];
    setOptions(pageSelect, pages, pages.length ? "Choose a Facebook Page" : "No pending Pages found", "page_id", "page_name");
    updateConnectAvailability();
    announce(pages.length
      ? pages.length + " Facebook Page(s) available. Choose a brand and Page."
      : "No pending Pages found. Connect Facebook first, then refresh this list.");
    return pages;
  }

  async function initialize() {
    if (!window.SMMApi) {
      announce("The SMM API client did not load. Refresh this page and try again.", true);
      return;
    }
    const token = getSessionToken();
    if (!token) {
      announce("Please sign in first to connect a Facebook Page.", true);
      setOptions(brandSelect, [], "Sign in to load brands", "brand_id", "brand_name");
      startButtons.concat([refreshButton, connectButton]).filter(Boolean).forEach((button) => { button.disabled = true; });
      return;
    }
    try {
      const session = await window.SMMApi.getSession();
      if (!session?.ok) {
        if (session?.code === "SESSION_INVALID" || session?.code === "SESSION_MISSING") return showSessionExpired();
        handleApiFailure(session, "Could not verify your session. Please retry.");
        return;
      }
      if (integrationStatus) integrationStatus.textContent = "TEST flow ready";
      await loadBrands();
      await loadPages();
    } catch (error) {
      // Keep the session and controls available after transient network failures.
      setOptions(brandSelect, [], "Brands unavailable — retry", "brand_id", "brand_name");
      setOptions(pageSelect, [], "Pages unavailable — retry", "page_id", "page_name");
      if (brandCount) brandCount.textContent = "—";
      if (brandCountNote) brandCountNote.textContent = "Backend request failed";
      announce("Could not load workspace data from the TEST backend. Your sign-in is kept; retry after checking the backend.", true);
    }
  }

  startButtons.forEach((button) => button.addEventListener("click", async () => {
    try {
      setBusy(button, true, "Opening Facebook…");
      const token = getSessionToken();
      if (!token) return showSessionExpired();
      announce("Preparing secure Facebook authorization…");
      const result = await window.SMMApi.startMetaOAuth(token);
      if (!result?.ok || !result.authorization_url) {
        handleApiFailure(result, "Facebook authorization could not start.");
        return;
      }
      // Only navigate to the provider URL returned by our authenticated backend.
      const authUrl = new URL(result.authorization_url);
      if (authUrl.protocol !== "https:" || !/(^|\.)facebook\.com$/i.test(authUrl.hostname)) {
        throw new Error("UNTRUSTED_AUTHORIZATION_URL");
      }
      window.location.assign(authUrl.href);
    } catch (error) {
      announce("Facebook authorization could not start. Check the TEST backend deployment and Meta app configuration.", true);
      setBusy(button, false);
    }
  }));

  refreshButton?.addEventListener("click", async () => {
    try {
      setBusy(refreshButton, true, "Refreshing…");
      await loadPages();
    } catch (error) {
      setOptions(pageSelect, [], "Pages unavailable — retry", "page_id", "page_name");
      // loadPages has already displayed the specific failure.
    } finally {
      setBusy(refreshButton, false);
    }
  });

  connectButton?.addEventListener("click", async () => {
    const brandId = brandSelect?.value || "";
    const pageId = pageSelect?.value || "";
    if (!brandId || !pageId) {
      announce("Choose both a brand and a Facebook Page.", true);
      return;
    }
    try {
      setBusy(connectButton, true, "Connecting…");
      const token = getSessionToken();
      if (!token) return showSessionExpired();
      const result = await window.SMMApi.connectMetaPage(token, brandId, pageId);
      if (!result?.ok) {
        handleApiFailure(result, "The Facebook Page could not be connected.");
        return;
      }
      announce("Facebook Page connected to the selected brand.");
      if (connectedCount) connectedCount.textContent = "—";
      await loadPages();
    } catch (error) {
      announce("The Page connection request could not be completed. Your session is retained; please retry.", true);
    } finally {
      setBusy(connectButton, false);
    }
  });

  initialize();
};
document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.metaAccounts);