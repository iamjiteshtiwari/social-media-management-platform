"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const feedback = document.querySelector("#meta-connection-feedback");
  const brandSelect = document.querySelector("#meta-brand-select");
  const pageSelect = document.querySelector("#meta-page-select");
  const startButtons = [...document.querySelectorAll("[data-meta-connect-start]")];
  const refreshButton = document.querySelector("[data-meta-refresh-pages]");
  const connectButton = document.querySelector("[data-meta-connect-page]");

  const announce = (message, isError = false) => {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", Boolean(isError));
  };

  const setOptions = (select, items, placeholder, valueKey, labelKey) => {
    if (!select) return;
    select.replaceChildren();
    const first = document.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    select.appendChild(first);
    items.forEach((item) => {
      const option = document.createElement("option");
      option.value = String(item[valueKey] || "");
      option.textContent = String(item[labelKey] || item[valueKey] || "");
      select.appendChild(option);
    });
  };

  const session = window.SMMApi && window.SMMApi.readSession();
  if (!session || !session.token) {
    announce("Please sign in first to connect a Facebook Page.", true);
    if (brandSelect) setOptions(brandSelect, [], "Sign in to load brands", "id", "name");
    [...startButtons, refreshButton, connectButton].forEach((button) => {
      if (button) button.disabled = true;
    });
    return;
  }

  const sessionToken = session.token;

  async function loadBrands() {
    const result = await window.SMMApi.listBrands(sessionToken);
    if (!result.ok) throw new Error(result.code || "BRANDS_UNAVAILABLE");
    const brands = Array.isArray(result.brands) ? result.brands : [];
    setOptions(brandSelect, brands, brands.length ? "Choose a brand" : "No active brands found", "brand_id", "brand_name");
    if (!brands.length) announce("Create an active brand before connecting a Facebook Page.", true);
  }

  async function loadPages() {
    announce("Loading Facebook Pages…");
    const result = await window.SMMApi.listMetaPendingPages(sessionToken);
    if (!result.ok) throw new Error(result.code || "PAGES_UNAVAILABLE");
    const pages = Array.isArray(result.pages) ? result.pages : [];
    setOptions(pageSelect, pages, pages.length ? "Choose a Facebook Page" : "No pending Pages found", "page_id", "page_name");
    announce(pages.length
      ? pages.length + " Facebook Page(s) found. Choose a brand and Page."
      : "No pending Pages found. Connect Facebook first, then refresh this list.");
  }

  async function initialize() {
    try {
      const valid = await window.SMMApi.getSession();
      if (!valid.ok) {
        announce("Your SMM session has expired. Please sign in again.", true);
        return;
      }
      await loadBrands();
      await loadPages();
    } catch (error) {
      announce("The TEST backend is not ready for this connection flow yet. " +
        "The backend update must be imported and deployed before using these controls.", true);
    }
  }

  startButtons.forEach((startButton) => startButton.addEventListener("click", async () => {
    try {
      startButtons.forEach((button) => { button.disabled = true; });
      announce("Preparing secure Facebook authorization…");
      const result = await window.SMMApi.startMetaOAuth(sessionToken);
      if (!result.ok || !result.authorization_url) throw new Error(result.code || "OAUTH_START_FAILED");
      window.location.assign(result.authorization_url);
    } catch (error) {
      announce("Facebook authorization could not start. Confirm the updated TEST backend is deployed and Meta settings are configured.", true);
      startButtons.forEach((button) => { button.disabled = false; });
    }
  }));

  refreshButton?.addEventListener("click", async () => {
    try {
      refreshButton.disabled = true;
      await loadPages();
    } catch (error) {
      announce("Could not load Facebook Pages. Complete Facebook authorization first, then try again.", true);
    } finally {
      refreshButton.disabled = false;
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
      connectButton.disabled = true;
      const result = await window.SMMApi.connectMetaPage(sessionToken, brandId, pageId);
      if (!result.ok) throw new Error(result.code || "PAGE_CONNECT_FAILED");
      announce("Facebook Page connected to the selected brand.");
      await loadPages();
    } catch (error) {
      announce("The Page could not be connected. Check that it is still available and belongs to this account.", true);
    } finally {
      connectButton.disabled = false;
    }
  });

  initialize();
});
