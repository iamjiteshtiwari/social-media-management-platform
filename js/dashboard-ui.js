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
        const calendarBrand = mainContent?.querySelector("#calendar-brand");
        if (calendarBrand) {
          calendarBrand.replaceChildren(new Option("All brands", ""));
          brands.forEach((brand) => {
            if (!brand?.brand_id || !brand?.brand_name) return;
            calendarBrand.add(new Option(brand.brand_name, String(brand.brand_id)));
          });
        }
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
  const calendarCard = document.querySelector(".calendar-card");
  const now = new Date();
  let displayedDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let calendarView = "month";
  const dateKey = (date) => date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  const startOfWeek = (date) => {
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return start;
  };
  const renderCalendar = () => {
    if (!monthHeading || !calendarCells) return;
    const today = new Date();
    let firstDate;
    let count;
    if (calendarView === "week") {
      firstDate = startOfWeek(displayedDate);
      count = 7;
      const lastDate = new Date(firstDate);
      lastDate.setDate(lastDate.getDate() + 6);
      monthHeading.textContent = firstDate.toLocaleDateString("en-IN", {day:"numeric", month:"short"}) + " – " + lastDate.toLocaleDateString("en-IN", {day:"numeric", month:"short", year:"numeric"});
    } else {
      const year = displayedDate.getFullYear();
      const month = displayedDate.getMonth();
      firstDate = new Date(year, month, 1);
      firstDate.setDate(firstDate.getDate() - ((firstDate.getDay() + 6) % 7));
      count = Math.ceil((((new Date(year, month + 1, 0).getDate()) + ((new Date(year, month, 1).getDay() + 6) % 7)) / 7)) * 7;
      monthHeading.textContent = displayedDate.toLocaleDateString("en-IN", {month:"long", year:"numeric"});
    }
    const html = [];
    for (let i = 0; i < count; i += 1) {
      const date = new Date(firstDate);
      date.setDate(firstDate.getDate() + i);
      const inMonth = date.getMonth() === displayedDate.getMonth();
      const isToday = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
      const classes = ["calendar-cell", calendarView === "month" && !inMonth ? "is-muted" : "", isToday ? "is-today" : ""].filter(Boolean).join(" ");
      const key = dateKey(date);
      const label = date.toLocaleDateString("en-IN", {weekday:"long", day:"numeric", month:"long", year:"numeric"});
      html.push('<a class="' + classes + '" data-date="' + key + '" href="#calendar-post-composer" data-calendar-date="' + key + '" aria-label="Create a post on ' + label + '"' + (isToday ? ' aria-current="date"' : '') + '><span>' + date.getDate() + '</span><small>＋ Create</small></a>');
    }
    calendarCells.innerHTML = html.join("");
    calendarCells.classList.toggle("is-week-view", calendarView === "week");
    document.querySelectorAll("[data-calendar-view-toggle]").forEach((button) => {
      const active = button.dataset.calendarViewToggle === calendarView;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    if (calendarCard) calendarCard.dataset.view = calendarView;
  };
  renderCalendar();
  if (window.location.hash === "#calendar-post-composer") {
    const composer = document.querySelector("#calendar-post-composer");
    if (composer) { composer.hidden = false; window.setTimeout(() => composer.scrollIntoView({ behavior: "smooth", block: "start" }), 0); }
  }
  calendarCells?.addEventListener("click", (event) => {
    const dateLink = event.target.closest("[data-calendar-date]");
    if (!dateLink) return;
    event.preventDefault();
    const composer = document.querySelector("#calendar-post-composer");
    const schedule = document.querySelector("#post-schedule");
    if (schedule) schedule.value = dateLink.dataset.calendarDate + "T09:00";
    if (composer) {
      composer.hidden = false;
      composer.scrollIntoView({ behavior: "smooth", block: "start" });
      document.querySelector("#post-caption")?.focus({ preventScroll: true });
    }
  });
  document.querySelectorAll("[data-open-calendar-composer]").forEach((button) => button.addEventListener("click", () => {
    const composer = document.querySelector("#calendar-post-composer");
    if (composer) {
      composer.hidden = false;
      composer.scrollIntoView({ behavior: "smooth", block: "start" });
      document.querySelector("#post-caption")?.focus({ preventScroll: true });
    }
  }));
  document.querySelector("[data-close-calendar-composer]")?.addEventListener("click", () => {
    const composer = document.querySelector("#calendar-post-composer");
    if (composer) composer.hidden = true;
  });
  document.querySelectorAll("[data-calendar-view-toggle]").forEach((button) => button.addEventListener("click", () => {
    calendarView = button.dataset.calendarViewToggle === "week" ? "week" : "month";
    renderCalendar();
  }));
  document.querySelectorAll("[data-calendar-shift]").forEach((button) => button.addEventListener("click", () => {
    if (calendarView === "week") displayedDate.setDate(displayedDate.getDate() + (Number(button.dataset.calendarShift) * 7));
    else displayedDate = new Date(displayedDate.getFullYear(), displayedDate.getMonth() + Number(button.dataset.calendarShift), 1);
    renderCalendar();
  }));
  const todayButton = document.querySelector("[data-calendar-today]");
  if (todayButton) todayButton.addEventListener("click", () => {
    displayedDate = new Date();
    renderCalendar();
  });
  const search = document.querySelector("#media-search");
  const mediaType = document.querySelector("#media-type");
  const mediaItems = [...document.querySelectorAll(".media-library-item")];
  const mediaGrid = document.querySelector(".media-library-grid");
  const resultsCount = document.querySelector("#media-results-count");
  let empty = document.querySelector("#media-filter-empty");

  if (mediaGrid && mediaItems.length) {
    if (!empty) {
      empty = document.createElement("p");
      empty.id = "media-filter-empty";
      empty.className = "panel-muted";
      empty.setAttribute("role", "status");
      empty.textContent = "No sample media matches your search. Try another name or file type.";
      empty.hidden = true;
      mediaGrid.insertAdjacentElement("afterend", empty);
    }

    const filterMedia = () => {
      const term = (search?.value || "").trim().toLocaleLowerCase();
      const type = mediaType?.value || "All files";
      let visibleCount = 0;

      mediaItems.forEach((item) => {
        const matchesText = item.textContent.toLocaleLowerCase().includes(term);
        const itemType = item.dataset.mediaType || "other";
        const matchesType = type === "All files" ||
          (type === "Images" && itemType === "image") ||
          (type === "Videos" && itemType === "video") ||
          (type === "Documents" && itemType === "document");
        const visible = matchesText && matchesType;
        item.hidden = !visible;
        if (visible) visibleCount += 1;
      });

      if (empty) empty.hidden = visibleCount > 0;
      if (resultsCount) {
        resultsCount.textContent = visibleCount + (visibleCount === 1 ? " sample item shown" : " sample items shown");
      }
    };

    search?.addEventListener("input", filterMedia);
    mediaType?.addEventListener("change", filterMedia);

    document.querySelector("[data-reset-media-filters]")?.addEventListener("click", () => {
      if (search) search.value = "";
      if (mediaType) mediaType.value = "All files";
      filterMedia();
      search?.focus();
    });

    filterMedia();
  }

};
document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.dashboard);
