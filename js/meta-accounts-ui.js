"use strict";
window.SMMPageInitializers = window.SMMPageInitializers || {};
window.SMMPageInitializers.metaAccounts = function () {
  const root = document.querySelector("#main-content");
  if (!root || root.dataset.metaAccountsInitialized === "true") return;
  root.dataset.metaAccountsInitialized = "true";

  const feedback = root.querySelector("#meta-connection-feedback");
  const pageTypeSelect = root.querySelector("#meta-page-type-select");
  const brandSelect = root.querySelector("#meta-brand-select");
  const pageSelect = root.querySelector("#meta-page-select");
  const instagramBrandSelect = root.querySelector("#meta-instagram-brand-select");
  const instagramSelect = root.querySelector("#meta-instagram-select");
  const startButtons = [...root.querySelectorAll("[data-meta-connect-start]")];
  const refreshButton = root.querySelector("[data-meta-refresh-pages]");
  const connectButton = root.querySelector("[data-meta-connect-page]");
  const refreshInstagramButton = root.querySelector("[data-meta-refresh-instagram]");
  const connectInstagramButton = root.querySelector("[data-meta-connect-instagram]");
  const brandCount = root.querySelector("#meta-brand-count");
  const brandCountNote = root.querySelector("#meta-brand-count-note");
  const connectedCount = root.querySelector("#meta-connected-count");
  const connectedCountNote = root.querySelector("#meta-connected-count-note");
  const connectedList = root.querySelector("#meta-connected-list");
  const connectedEmpty = root.querySelector("#meta-connected-empty");
  const integrationStatus = root.querySelector("#facebook-integration-status");
  const brandNamesById = new Map();
  let lastConnections = null;
  let userChangedPageType = false;
  let didSyncSavedPageType = false;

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
      const selectedOpt = pageSelect && pageSelect.options
        ? [...pageSelect.options].find((o) => o.value === pageSelect.value)
        : null;
      const isIneligible = selectedOpt?.dataset?.eligible === "false";
      connectButton.disabled = !brandSelect?.value || !pageSelect?.value || isIneligible;
    }
    if (connectInstagramButton) {
      connectInstagramButton.disabled = !instagramBrandSelect?.value || !instagramSelect?.value;
    }
  };
  pageTypeSelect?.addEventListener("change", async () => {
    userChangedPageType = true;
    try {
      await loadPages();
    } catch (error) {
      // loadPages already announced the failure.
    }
  });
  brandSelect?.addEventListener("change", updateConnectAvailability);
  pageSelect?.addEventListener("change", updateConnectAvailability);
  instagramBrandSelect?.addEventListener("change", updateConnectAvailability);
  instagramSelect?.addEventListener("change", updateConnectAvailability);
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

  function applyBrandsList(brands, options = {}) {
    const list = Array.isArray(brands) ? brands : [];
    brandNamesById.clear();
    list.forEach((brand) => {
      if (brand?.brand_id && brand?.brand_name) {
        brandNamesById.set(String(brand.brand_id), String(brand.brand_name));
      }
    });
    setOptions(brandSelect, list, list.length ? "Choose a brand" : "No active brands found", "brand_id", "brand_name");
    setOptions(instagramBrandSelect, list, list.length ? "Choose a brand" : "No active brands found", "brand_id", "brand_name");
    updateConnectAvailability();
    if (brandCount) brandCount.textContent = String(list.length);
    if (brandCountNote) brandCountNote.textContent = list.length ? "Active brands in your workspace" : "Create a brand before connecting a Page";
    if (!list.length && options.announceEmpty !== false) {
      announce("No active brands found. Create a brand first, then connect a Facebook Page.", true);
    }
    if (Array.isArray(lastConnections)) {
      renderConnections(lastConnections);
    }
    return list;
  }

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
    return applyBrandsList(result.brands);
  }

  function formatPendingPageLabel(page) {
    const name = String(page?.page_name || page?.page_id || "");
    const ownership = String(page?.ownership_type || "simple").toLowerCase();
    const scopeLabel = ownership === "business_portfolio"
      ? (page?.business_name ? "Business Portfolio: " + page.business_name : "Business Portfolio")
      : "Simple Page";
    let label = name + " [" + scopeLabel + "]";
    if (page?.publishing_eligible === false) {
      const reason = page?.publishing_eligibility_message || page?.publishing_eligibility_reason || "Ineligible";
      label += " — Unavailable (" + reason + ")";
    }
    return label;
  }

  async function loadPages() {
    const token = getSessionToken();
    if (!token) return showSessionExpired();
    announce("Loading Facebook Pages…");
    const selectedPageType = pageTypeSelect?.value ? String(pageTypeSelect.value) : "";
    const result = selectedPageType
      ? (typeof window.SMMApi.request === "function"
          ? await window.SMMApi.request("listMetaPendingPages", { sessionToken: token, page_type: selectedPageType })
          : await window.SMMApi.listMetaPendingPages(token, { page_type: selectedPageType }))
      : await window.SMMApi.listMetaPendingPages(token);
    if (!result?.ok) {
      handleApiFailure(result, "Could not load Facebook Pages. Please retry.");
      throw new Error(result?.code || "PAGES_UNAVAILABLE");
    }
    const savedPageType = String(result.saved_page_type || "").trim().toLowerCase();
    if (!userChangedPageType && !didSyncSavedPageType && pageTypeSelect &&
        (savedPageType === "simple" || savedPageType === "business_portfolio") &&
        pageTypeSelect.value !== savedPageType) {
      didSyncSavedPageType = true;
      pageTypeSelect.value = savedPageType;
      return loadPages();
    }
    didSyncSavedPageType = true;
    const pages = (Array.isArray(result.pages) ? result.pages : []).map((page) => ({
      ...page,
      display_label: formatPendingPageLabel(page)
    }));
    setOptions(pageSelect, pages, pages.length ? "Choose a Facebook Page" : "No pending Pages found", "page_id", "display_label");
    if (pageSelect && pageSelect.options) {
      pages.forEach((page) => {
        const opt = [...pageSelect.options].find((o) => o.value === String(page.page_id || ""));
        if (opt && opt.dataset) {
          opt.dataset.eligible = page.publishing_eligible === false ? "false" : "true";
        }
      });
    }
    updateConnectAvailability();
    if (selectedPageType === "business_portfolio" && result.has_business_management === false) {
      announce("Business Portfolio discovery requires the business_management permission from Meta. Reconnect Facebook if granted in Meta Config.", true);
      return pages;
    }
    const ineligibleCount = pages.filter((p) => p.publishing_eligible === false).length;
    if (pages.length) {
      announce(
        pages.length + " Facebook Page(s) available" +
        (ineligibleCount ? " (" + ineligibleCount + " unavailable due to missing token or permissions)" : "") +
        ". Choose a brand and Page."
      );
    } else {
      announce("No pending Pages found for this Page type. Connect Facebook first, then refresh this list.");
    }
    return pages;
  }

  async function loadInstagramAccounts() {
    const token = getSessionToken();
    if (!token) return showSessionExpired();
    const result = await window.SMMApi.listMetaPendingInstagramAccounts(token);
    if (!result?.ok) {
      handleApiFailure(result, "Could not load Instagram accounts. Please retry.");
      throw new Error(result?.code || "INSTAGRAM_ACCOUNTS_UNAVAILABLE");
    }
    const accounts = (Array.isArray(result.accounts) ? result.accounts : []).map((account) => ({
      ...account,
      display_name: account.display_name || (account.username ? "@" + account.username : account.ig_user_id)
    }));
    setOptions(instagramSelect, accounts, accounts.length ? "Choose an Instagram account" : "No pending Instagram accounts", "ig_user_id", "display_name");
    updateConnectAvailability();
    return accounts;
  }

  async function disconnectConnection(button, conn) {
    if (typeof window.SMMApi?.disconnectSocialConnection !== "function") {
      announce("Disconnect is unavailable right now. Refresh and try again.", true);
      return;
    }
    if (button.dataset.confirming !== "true") {
      button.dataset.confirming = "true";
      button.textContent = "Confirm disconnect?";
      announce("Click Confirm disconnect? again to remove this connection.");
      return;
    }
    try {
      setBusy(button, true, "Disconnecting…");
      const token = getSessionToken();
      if (!token) return showSessionExpired();
      const result = await window.SMMApi.disconnectSocialConnection(
        token,
        String(conn?.social_connection_id || "")
      );
      if (!result?.ok) {
        handleApiFailure(result, "This profile could not be disconnected.");
        return;
      }
      announce("Profile disconnected.");
      await loadConnections();
    } catch (error) {
      announce("The disconnect request could not be completed. Please retry.", true);
    } finally {
      delete button.dataset.confirming;
      delete button.dataset.originalText;
      button.textContent = "Disconnect";
      button.disabled = false;
    }
  }

  function renderConnections(connections) {
    lastConnections = Array.isArray(connections) ? connections : [];
    if (!connectedList) return;
    connectedList.replaceChildren();
    lastConnections.forEach((conn) => {
      const card = document.createElement("article");
      card.className = "integration-card";

      const platform = String(conn?.platform || "facebook").toLowerCase();
      const mark = document.createElement("span");
      mark.className = "platform-mark" + (platform === "facebook" ? " platform-mark--facebook" : "");
      mark.textContent = platform === "facebook" ? "f" : platform.slice(0, 1).toUpperCase();

      const info = document.createElement("div");
      const title = document.createElement("h3");
      title.textContent = String(conn?.account_display_name || conn?.platform_account_id || "Connected Page");
      const meta = document.createElement("p");
      const brandLabel = brandNamesById.get(String(conn?.brand_id || "")) || String(conn?.brand_id || "Workspace brand");
      const platformLabel = platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : "Social";
      meta.textContent = platformLabel + " · Brand: " + brandLabel;
      info.append(title, meta);

      const rawStatus = String(conn?.connection_status || "connected").toLowerCase();
      const pill = document.createElement("span");
      pill.className = "status-pill " + (rawStatus === "connected" ? "status-pill--green" : (rawStatus === "error" || rawStatus === "expired" ? "status-pill--red" : ""));
      pill.textContent = rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1);

      card.append(mark, info, pill);

      if (rawStatus === "connected" && conn?.social_connection_id) {
        const disconnectButton = document.createElement("button");
        disconnectButton.type = "button";
        disconnectButton.className = "button-secondary";
        disconnectButton.setAttribute("data-meta-disconnect", String(conn.social_connection_id));
        disconnectButton.textContent = "Disconnect";
        disconnectButton.addEventListener("click", () => {
          disconnectConnection(disconnectButton, conn);
        });
        card.appendChild(disconnectButton);
      }
      connectedList.appendChild(card);
    });
    if (connectedEmpty) connectedEmpty.hidden = lastConnections.length > 0;
  }

  async function loadConnections() {
    if (typeof window.SMMApi?.listSocialConnections !== "function") return [];
    const token = getSessionToken();
    if (!token) return showSessionExpired();
    try {
      const result = await window.SMMApi.listSocialConnections(token);
      if (!result?.ok) {
        if (result?.code === "SESSION_INVALID" || result?.code === "SESSION_MISSING") {
          showSessionExpired();
          return [];
        }
        if (connectedCount) connectedCount.textContent = "—";
        if (connectedCountNote) connectedCountNote.textContent = "Could not load connected profiles";
        return [];
      }
      const connections = Array.isArray(result.connections) ? result.connections : [];
      if (connectedCount) connectedCount.textContent = String(connections.length);
      if (connectedCountNote) {
        connectedCountNote.textContent = connections.length
          ? (connections.length === 1 ? "1 connected social profile" : connections.length + " connected social profiles")
          : "No connected profiles yet";
      }
      renderConnections(connections);
      return connections;
    } catch (error) {
      if (connectedCount) connectedCount.textContent = "—";
      if (connectedCountNote) connectedCountNote.textContent = "Could not load connected profiles";
      return [];
    }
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
      if (integrationStatus) integrationStatus.textContent = "Production flow ready";
      await loadBrands();
      await loadConnections();
      await loadPages();
      await loadInstagramAccounts();
    } catch (error) {
      // Keep the session and controls available after transient network failures.
      setOptions(brandSelect, [], "Brands unavailable — retry", "brand_id", "brand_name");
      setOptions(pageSelect, [], "Pages unavailable — retry", "page_id", "page_name");
      setOptions(instagramSelect, [], "Instagram accounts unavailable — retry", "ig_user_id", "display_name");
      if (brandCount) brandCount.textContent = "—";
      if (brandCountNote) brandCountNote.textContent = "Backend request failed";
      announce("Could not load workspace data from the backend. Your sign-in is kept; retry after checking the backend.", true);
    }
  }

  startButtons.forEach((button) => button.addEventListener("click", async () => {
    try {
      setBusy(button, true, "Opening Facebook…");
      const token = getSessionToken();
      if (!token) return showSessionExpired();
      announce("Preparing secure Facebook authorization…");
      const selectedPageType = pageTypeSelect?.value ? String(pageTypeSelect.value) : "";
      const result = selectedPageType
        ? (typeof window.SMMApi.request === "function"
            ? await window.SMMApi.request("startMetaOAuth", { sessionToken: token, page_type: selectedPageType })
            : await window.SMMApi.startMetaOAuth(token, { page_type: selectedPageType }))
        : await window.SMMApi.startMetaOAuth(token);
      if (!result?.ok || !result.authorization_url) {
        handleApiFailure(result, "Facebook authorization could not start.");
        return;
      }
      // Only navigate to the provider URL returned by our authenticated backend.
      // The backend builds exactly https://www.facebook.com/dialog/oauth?...,
      // so require that exact host instead of any facebook.com subdomain.
      const authUrl = new URL(result.authorization_url);
      if (authUrl.protocol !== "https:" || authUrl.hostname.toLowerCase() !== "www.facebook.com") {
        throw new Error("UNTRUSTED_AUTHORIZATION_URL");
      }
      window.location.assign(authUrl.href);
    } catch (error) {
      announce("Facebook authorization could not start. Check the backend deployment and Meta app configuration.", true);
    } finally {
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

  refreshInstagramButton?.addEventListener("click", async () => {
    try {
      setBusy(refreshInstagramButton, true, "Refreshing…");
      await loadInstagramAccounts();
      announce("Instagram accounts refreshed.");
    } catch (error) {
      setOptions(instagramSelect, [], "Instagram accounts unavailable — retry", "ig_user_id", "display_name");
    } finally {
      setBusy(refreshInstagramButton, false);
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
      await loadConnections();
      await loadPages();
    } catch (error) {
      announce("The Page connection request could not be completed. Your session is retained; please retry.", true);
    } finally {
      setBusy(connectButton, false);
    }
  });

  connectInstagramButton?.addEventListener("click", async () => {
    const brandId = instagramBrandSelect?.value || "";
    const igUserId = instagramSelect?.value || "";
    if (!brandId || !igUserId) {
      announce("Choose both a brand and an Instagram account.", true);
      return;
    }
    try {
      setBusy(connectInstagramButton, true, "Connecting…");
      const token = getSessionToken();
      if (!token) return showSessionExpired();
      const result = await window.SMMApi.connectMetaInstagramAccount(token, brandId, igUserId);
      if (!result?.ok) {
        handleApiFailure(result, "The Instagram account could not be connected.");
        return;
      }
      announce("Instagram account connected to the selected brand.");
      await loadConnections();
      await loadInstagramAccounts();
    } catch (error) {
      announce("The Instagram connection request could not be completed. Please retry.", true);
    } finally {
      setBusy(connectInstagramButton, false);
    }
  });

  if (typeof window.addEventListener === "function") {
    if (typeof window.__smmMetaBrandsUpdatedHandler === "function" && typeof window.removeEventListener === "function") {
      window.removeEventListener("smm:brands-updated", window.__smmMetaBrandsUpdatedHandler);
    }
    window.__smmMetaBrandsUpdatedHandler = (event) => {
      if (root.isConnected === false) return;
      const brands = event?.detail?.brands;
      if (Array.isArray(brands)) {
        applyBrandsList(brands, { announceEmpty: false });
      }
    };
    window.addEventListener("smm:brands-updated", window.__smmMetaBrandsUpdatedHandler);
  }

  initialize();
};
document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.metaAccounts);
