"use strict";
window.SMMPageInitializers = window.SMMPageInitializers || {};
window.SMMPageInitializers.dashboard = async function () {
  const mainContent = document.querySelector("#main-content");
  if (mainContent) mainContent.hidden = true;

  if (!window.SMMApi) {
    window.location.replace("login.html");
    return;
  }

  const showSessionCheckError = () => {
    let panel = document.querySelector("#session-check-error");
    if (!panel) {
      panel = document.createElement("section");
      panel.id = "session-check-error";
      panel.setAttribute("role", "alert");
      panel.setAttribute("aria-live", "assertive");
      panel.style.maxWidth = "560px";
      panel.style.margin = "48px auto";
      panel.style.padding = "24px";
      panel.style.border = "1px solid #d6dbe3";
      panel.style.borderRadius = "12px";
      panel.style.background = "#ffffff";
      panel.style.color = "#182230";

      const heading = document.createElement("h1");
      heading.textContent = "Unable to verify your session";
      heading.style.marginTop = "0";

      const message = document.createElement("p");
      message.textContent = "The service may be temporarily unavailable. Your sign-in has been kept. Please try again.";
      
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Retry connection";
      retry.addEventListener("click", () => window.location.reload());

      panel.append(heading, message, retry);
      document.body.append(panel);
    }
    panel.hidden = false;
  };

  let sessionResult;
  try {
    sessionResult = await window.SMMApi.getSession();
  } catch (error) {
    // Network, HTTP, or malformed-response errors do not prove that the
    // server-side session is invalid. Keep the credential and offer retry.
    showSessionCheckError();
    return;
  }

  if (!sessionResult || !sessionResult.ok) {
    if (!sessionResult || sessionResult.code === "SESSION_MISSING" ||
        sessionResult.code === "SESSION_INVALID") {
      window.location.replace("login.html");
      return;
    }
    showSessionCheckError();
    return;
  }

  if (mainContent) mainContent.hidden = false;

  // Load the one workspace resource currently supported by the TEST API.
  // Keep unsupported metrics unknown rather than showing invented zeroes.
  const dashboardMetrics = mainContent?.querySelectorAll(".metric-card") || [];
  const brandPanel = mainContent?.querySelector("#brands");
  const previewBanner = mainContent?.querySelector(".preview-banner");
  const brandCta = mainContent?.querySelector(".dashboard-welcome .button-link");
  if (brandCta) {
    brandCta.href = "brand-management.html";
    brandCta.innerHTML = 'Manage brands <span aria-hidden="true">→</span>';
  }
  if (previewBanner) {
    const message = previewBanner.querySelector("p");
    if (message) message.textContent = "Live workspace data is shown where the TEST API supports it. Connected-account, post and publishing metrics will appear when their read APIs are available.";
  }
  if (brandPanel) {
    const status = brandPanel.querySelector(".panel-tag");
    if (status) status.textContent = "Loading…";
  }
  try {
    const activeSession = window.SMMApi.readSession();
    if (activeSession?.token) {
      const brandResult = await window.SMMApi.listBrands(activeSession.token);
      if (brandResult?.ok && Array.isArray(brandResult.brands)) {
        const brands = brandResult.brands;
        if (dashboardMetrics[0]) {
          const value = dashboardMetrics[0].querySelector("strong");
          const foot = dashboardMetrics[0].querySelector(".metric-foot");
          if (value) value.textContent = String(brands.length);
          if (foot) foot.textContent = brands.length === 1 ? "1 brand in your workspace" : "Brands in your workspace";
        }
        if (brandPanel) {
          const status = brandPanel.querySelector(".panel-tag");
          const oldState = brandPanel.querySelector(".empty-state");
          const list = document.createElement("div");
          list.className = "dashboard-brand-list";
          if (!brands.length) {
            const empty = document.createElement("div");
            empty.className = "empty-state";
            const heading = document.createElement("h3");
            heading.textContent = "Create your first brand";
            const copy = document.createElement("p");
            copy.textContent = "A brand keeps its social accounts, content and media organized in one workspace.";
            const link = document.createElement("a");
            link.href = "brand-management.html";
            link.textContent = "Create a brand →";
            empty.append(heading, copy, link);
            list.append(empty);
          } else {
            brands.forEach((brand) => {
              const item = document.createElement("article");
              item.className = "brand-list-card";
              const heading = document.createElement("h3");
              heading.textContent = brand.brand_name || "Untitled brand";
              item.append(heading);
              if (brand.description) {
                const description = document.createElement("p");
                description.textContent = brand.description;
                item.append(description);
              }
              const details = document.createElement("p");
              details.className = "panel-muted";
              details.textContent = "Timezone: " + (brand.timezone || "Not specified");
              item.append(details);
              list.append(item);
            });
            const manage = document.createElement("a");
            manage.href = "brand-management.html";
            manage.textContent = "Manage all brands →";
            list.append(manage);
          }
          oldState?.replaceWith(list);
          if (status) status.textContent = brands.length + (brands.length === 1 ? " brand" : " brands");
        }
      } else if (brandPanel) {
        const status = brandPanel.querySelector(".panel-tag");
        if (status) status.textContent = "Unavailable";
        const empty = brandPanel.querySelector(".empty-state");
        if (empty) {
          const copy = empty.querySelector("p");
          if (copy) copy.textContent = "Your brand list could not be loaded. Open Brands to retry; no data has been changed.";
          const link = empty.querySelector("a");
          if (link) { link.href = "brand-management.html"; link.textContent = "Open brand management →"; }
        }
      }
    }
  } catch (error) {
    if (brandPanel) {
      const status = brandPanel.querySelector(".panel-tag");
      if (status) status.textContent = "Unavailable";
      const copy = brandPanel.querySelector(".empty-state p");
      if (copy) copy.textContent = "Could not reach the TEST backend. Open Brands to retry; no data has been changed.";
      const link = brandPanel.querySelector(".empty-state a");
      if (link) { link.href = "brand-management.html"; link.textContent = "Open brand management →"; }
    }
  }

  const logoutLink = document.querySelector("[data-smm-logout]");
  if (logoutLink && !logoutLink.dataset.bound) {
    logoutLink.dataset.bound = "true";
    logoutLink.addEventListener("click", async (event) => {
      event.preventDefault();
      logoutLink.setAttribute("aria-disabled", "true");
      try {
        await window.SMMApi.logout();
      } finally {
        window.location.replace("login.html");
      }
    });
  }

  document.querySelectorAll("[data-current-year]").forEach((node) => { node.textContent = String(new Date().getFullYear()); });
  const menuButton = document.querySelector(".menu-toggle");
  const nav = document.querySelector("#workspace-navigation");
  const closeCurrentMenu = (restoreFocus = false) => {
    const currentButton = document.querySelector(".menu-toggle");
    const currentNav = document.querySelector("#workspace-navigation");
    if (!currentButton || !currentNav) return;
    currentButton.setAttribute("aria-expanded", "false");
    currentButton.setAttribute("aria-label", "Open workspace menu");
    currentNav.classList.remove("is-open");
    if (restoreFocus) currentButton.focus();
  };

  if (menuButton && nav) {
    menuButton.addEventListener("click", () => {
      const open = menuButton.getAttribute("aria-expanded") === "true";
      menuButton.setAttribute("aria-expanded", String(!open));
      menuButton.setAttribute("aria-label", open ? "Open workspace menu" : "Close workspace menu");
      nav.classList.toggle("is-open", !open);
    });
    nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => closeCurrentMenu()));
  }

  // Bind global menu listeners once; resolve current DOM nodes at event time.
  if (!window.__smmDashboardMenuListeners) {
    document.addEventListener("click", (event) => {
      const currentButton = document.querySelector(".menu-toggle");
      const currentNav = document.querySelector("#workspace-navigation");
      if (currentButton && currentNav && currentNav.classList.contains("is-open") &&
          !currentNav.contains(event.target) && !currentButton.contains(event.target)) closeCurrentMenu();
    });
    document.addEventListener("keydown", (event) => {
      const currentNav = document.querySelector("#workspace-navigation");
      if (event.key === "Escape" && currentNav && currentNav.classList.contains("is-open")) closeCurrentMenu(true);
    });
    window.addEventListener("resize", () => {
      if (window.matchMedia("(min-width: 761px)").matches) closeCurrentMenu();
    });
    window.__smmDashboardMenuListeners = true;
  }

  const announce = (message) => {
    let region = document.querySelector("#preview-action-feedback");
    if (!region) {
      region = document.createElement("p");
      region.id = "preview-action-feedback";
      region.className = "preview-action-feedback";
      region.setAttribute("role", "status");
      region.setAttribute("aria-live", "polite");
      const main = document.querySelector("#main-content");
      if (main) main.append(region);
    }
    region.textContent = message;
  };
  document.querySelectorAll("[data-preview-action]").forEach((button) => {
    button.addEventListener("click", () => announce(button.dataset.previewAction + " is a visual prototype. Nothing was uploaded, created or saved."));
  });

  const monthHeading = document.querySelector("#calendar-month");
  const calendarCells = document.querySelector("#calendar-cells");
  const now = new Date();
  let displayedMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const renderMonth = () => {
    if (!monthHeading || !calendarCells) return;
    monthHeading.textContent = displayedMonth.toLocaleDateString("en-IN", {month:"long", year:"numeric"});
    const year = displayedMonth.getFullYear();
    const month = displayedMonth.getMonth();
    const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
    const today = new Date();
    const html = [];
    for (let i = 0; i < cellCount; i += 1) {
      const date = new Date(year, month, i - firstWeekday + 1);
      const inMonth = date.getMonth() === month;
      const day = date.getDate();
      const isToday = inMonth && date.getFullYear() === today.getFullYear() &&
        date.getMonth() === today.getMonth() && day === today.getDate();
      const classes = ["calendar-cell", inMonth ? "" : "is-muted", isToday ? "is-today" : ""].filter(Boolean).join(" ");
      html.push('<div class="' + classes + '"' +
        (inMonth ? ' data-date="' + year + '-' + String(month + 1).padStart(2, "0") + '-' + String(day).padStart(2, "0") + '"' : '') +
        (isToday ? ' aria-current="date"' : '') + '><span>' + day + '</span></div>');
    }
    calendarCells.innerHTML = html.join("");
  };
  renderMonth();
  document.querySelectorAll("[data-calendar-shift]").forEach((button) => button.addEventListener("click", () => {
    displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + Number(button.dataset.calendarShift), 1);
    renderMonth();
  }));
  const todayButton = document.querySelector("[data-calendar-today]");
  if (todayButton) todayButton.addEventListener("click", () => {
    displayedMonth = new Date();
    renderMonth();
    announce("Calendar moved to the current month. Any visible entries are illustrative sample content.");
  });
  const search = document.querySelector("#media-search");
  const mediaType = document.querySelector("#media-type");
  const mediaItems = [...document.querySelectorAll(".media-library-item")];
  const filterMedia = () => {
    const term = (search?.value || "").trim().toLowerCase();
    const type = mediaType?.value || "All files";
    mediaItems.forEach((item) => {
      const matchesText = item.textContent.toLowerCase().includes(term);
      const itemType = item.dataset.mediaType || "other";
      const matchesType = type === "All files" || (type === "Images" && itemType === "image") || (type === "Videos" && itemType === "video") || (type === "Documents" && itemType === "document");
      item.hidden = !(matchesText && matchesType);
    });
    if (search?.value || (mediaType && mediaType.value !== "All files")) announce("Filtered illustrative media items only. No media service is connected.");
  };
  if (search) search.addEventListener("input", filterMedia);
  if (mediaType) mediaType.addEventListener("change", filterMedia);

  const mediaGrid = document.querySelector(".media-library-grid");
  if (mediaGrid && mediaItems.length) {
    let empty = document.querySelector("#media-filter-empty");
    if (!empty) {
      empty = document.createElement("p");
      empty.id = "media-filter-empty";
      empty.className = "panel-muted";
      empty.setAttribute("role", "status");
      empty.textContent = "No media items match these filters.";
      empty.hidden = true;
      mediaGrid.insertAdjacentElement("afterend", empty);
    }
    const updateMediaEmptyState = () => {
      empty.hidden = mediaItems.some((item) => !item.hidden);
    };
    const previousFilterMedia = filterMedia;
    const filterMediaWithEmptyState = () => { previousFilterMedia(); updateMediaEmptyState(); };
    if (search) {
      search.removeEventListener("input", filterMedia);
      search.addEventListener("input", filterMediaWithEmptyState);
    }
    if (mediaType) {
      mediaType.removeEventListener("change", filterMedia);
      mediaType.addEventListener("change", filterMediaWithEmptyState);
    }
    updateMediaEmptyState();
  }
  const resetMediaFilters = document.querySelector("[data-reset-media-filters]");
  if (resetMediaFilters) resetMediaFilters.addEventListener("click", () => {
    if (search) search.value = "";
    if (mediaType) mediaType.value = "All files";
    filterMedia();
    const empty = document.querySelector("#media-filter-empty");
    if (empty) empty.hidden = true;
    announce("Media search and type filters have been reset. Sample items only.");
  });
};
document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.dashboard);
