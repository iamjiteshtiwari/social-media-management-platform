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
    const html = [];
    for (let i = 0; i < cellCount; i += 1) {
      const date = new Date(year, month, i - firstWeekday + 1);
      const inMonth = date.getMonth() === month;
      const day = date.getDate();
      const event = inMonth && year === 2026 && month === 9 && day === 8
        ? '<small class="calendar-event">Draft preview</small>'
        : inMonth && year === 2026 && month === 9 && day === 15
          ? '<small class="calendar-event calendar-event--blue">Planned post</small>'
          : "";
      html.push('<div class="calendar-cell' + (inMonth ? '' : ' is-muted') + '"><span>' + day + '</span>' + event + '</div>');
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
