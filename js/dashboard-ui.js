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

  // Load workspace brands and posts supported by the TEST API.
  // Keep unsupported metrics unknown rather than showing invented zeroes.
  const dashboardMetrics = mainContent?.querySelectorAll(".metric-card") || [];
  const brandPanel = mainContent?.querySelector("#brands");
  const queuePanel = mainContent?.querySelector("#publishing-queue");
  const upcomingPanel = mainContent?.querySelector("#upcoming-posts");
  const isCalendarPage = Boolean(mainContent?.querySelector("#calendar-cells"));
  const previewBanner = mainContent?.querySelector(".preview-banner");
  const brandCta = mainContent?.querySelector(".dashboard-welcome .button-link");
  if (brandCta) {
    brandCta.href = "brand-management.html";
    brandCta.innerHTML = 'Manage brands <span aria-hidden="true">→</span>';
  }
  if (previewBanner && !isCalendarPage) {
    const message = previewBanner.querySelector("p");
    if (message) message.textContent = "Live brand, post and queue metrics are connected to the TEST API. Connected-account metrics will appear when their read API is available.";
  }
  if (brandPanel) {
    const status = brandPanel.querySelector(".panel-tag");
    if (status) status.textContent = "Loading…";
  }
  if (queuePanel) {
    const status = queuePanel.querySelector(".panel-tag");
    if (status) status.textContent = "Loading…";
  }
  const brandNamesById = new Map();
  const brandTimezonesById = new Map();
  const resolvePostTimeZone = (post) => {
    const postTz = String(post?.timezone || "").trim();
    if (postTz) return postTz;
    const brandTz = brandTimezonesById.get(String(post?.brand_id || ""));
    return String(brandTz || "Asia/Kolkata").trim() || "Asia/Kolkata";
  };
  const formatBrandStamp = (raw, timeZone) => {
    const value = String(raw || "").trim();
    if (!value) return "";
    const tz = String(timeZone || "Asia/Kolkata").trim() || "Asia/Kolkata";
    if (window.SMMTime && typeof window.SMMTime.formatZonedDateTime === "function") {
      return window.SMMTime.formatZonedDateTime(value, tz);
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    try {
      return new Intl.DateTimeFormat("en-IN", { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(parsed) + " (" + tz + ")";
    } catch (_) {
      return parsed.toLocaleString();
    }
  };
  try {
    const activeSession = window.SMMApi.readSession();
    if (activeSession?.token) {
      const brandResult = await window.SMMApi.listBrands(activeSession.token);
      if (brandResult?.ok && Array.isArray(brandResult.brands)) {
        const brands = brandResult.brands;
        brands.forEach((brand) => {
          if (brand?.brand_id && brand?.brand_name) {
            brandNamesById.set(String(brand.brand_id), String(brand.brand_name));
          }
          if (brand?.brand_id && brand?.timezone) {
            brandTimezonesById.set(String(brand.brand_id), String(brand.timezone));
          }
        });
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

  if (!isCalendarPage && (queuePanel || upcomingPanel || dashboardMetrics.length >= 4) &&
      typeof window.SMMApi.listPosts === "function") {
    const setQueueUnavailable = (noteText) => {
      if (!queuePanel) return;
      const status = queuePanel.querySelector(".panel-tag");
      if (status) status.textContent = "Unavailable";
      const note = queuePanel.querySelector(".panel-muted");
      if (note) note.textContent = noteText;
    };
    try {
      const activeSession = window.SMMApi.readSession();
      if (activeSession?.token) {
        const postResult = await window.SMMApi.listPosts(activeSession.token, { limit: 100 });
        if (!postResult?.ok) {
          if (["SESSION_INVALID", "SESSION_MISSING"].includes(postResult?.code)) {
            window.location.replace("login.html");
            return;
          }
          setQueueUnavailable(postResult?.message || "Your post list could not be loaded. Open Calendar to retry; no data has been changed.");
        } else {
          const posts = Array.isArray(postResult.posts) ? postResult.posts : [];
          const counts = { draft: 0, scheduled: 0, published: 0, failed: 0 };
          const scheduledPosts = [];
          posts.forEach((post) => {
            const status = String(post?.status || "draft").toLowerCase();
            if (Object.prototype.hasOwnProperty.call(counts, status)) {
              counts[status] += 1;
            }
            if (status === "scheduled") scheduledPosts.push(post);
          });
          if (dashboardMetrics[2]) {
            const value = dashboardMetrics[2].querySelector("strong");
            const foot = dashboardMetrics[2].querySelector(".metric-foot");
            if (value) value.textContent = String(counts.draft);
            if (foot) foot.textContent = counts.draft === 1 ? "1 draft post" : "Draft posts in workspace";
          }
          if (dashboardMetrics[3]) {
            const value = dashboardMetrics[3].querySelector("strong");
            const foot = dashboardMetrics[3].querySelector(".metric-foot");
            if (value) value.textContent = String(counts.scheduled);
            if (foot) foot.textContent = counts.scheduled === 1 ? "1 scheduled post" : "Upcoming publications";
          }
          if (queuePanel) {
            const status = queuePanel.querySelector(".panel-tag");
            if (status) status.textContent = posts.length + (posts.length === 1 ? " post" : " posts");
            const queueValues = queuePanel.querySelectorAll(".queue-overview-list strong");
            const orderedCounts = [counts.draft, counts.scheduled, counts.published, counts.failed];
            orderedCounts.forEach((count, idx) => {
              if (queueValues[idx]) queueValues[idx].textContent = String(count);
            });
            const note = queuePanel.querySelector(".panel-muted");
            if (note) note.textContent = "Live counts from your workspace post list.";
          }
          if (upcomingPanel) {
            const oldState = upcomingPanel.querySelector(".empty-state");
            scheduledPosts.sort((a, b) => {
              const aMs = Date.parse(String(a?.scheduled_at_utc || a?.scheduled_at || ""));
              const bMs = Date.parse(String(b?.scheduled_at_utc || b?.scheduled_at || ""));
              if (Number.isFinite(aMs) && Number.isFinite(bMs)) return aMs - bMs;
              return String(a?.scheduled_at_utc || a?.scheduled_at || "").localeCompare(String(b?.scheduled_at_utc || b?.scheduled_at || ""));
            });
            if (scheduledPosts.length && oldState) {
              const list = document.createElement("div");
              list.className = "dashboard-brand-list";
              scheduledPosts.slice(0, 4).forEach((post) => {
                const item = document.createElement("article");
                item.className = "brand-list-card";
                const heading = document.createElement("h3");
                const rawCaption = String(post?.caption || "").trim() || "(Untitled post)";
                heading.textContent = rawCaption.length > 60 ? rawCaption.slice(0, 59) + "…" : rawCaption;
                item.append(heading);
                const meta = document.createElement("p");
                meta.className = "panel-muted";
                const brandLabel = brandNamesById.get(String(post?.brand_id || "")) || "Workspace post";
                const rawTime = String(post?.scheduled_at_utc || post?.scheduled_at || "").trim();
                const timeLabel = rawTime ? formatBrandStamp(rawTime, resolvePostTimeZone(post)) : "Time not set";
                meta.textContent = brandLabel + " · " + timeLabel;
                item.append(meta);
                list.append(item);
              });
              const link = document.createElement("a");
              link.href = "content-planner.html";
              link.textContent = "View all in Calendar →";
              list.append(link);
              oldState.replaceWith(list);
            }
          }
        }
      }
    } catch (error) {
      setQueueUnavailable("Could not reach the TEST backend to load post metrics. Your session has been retained.");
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
  const calendarBrand = document.querySelector("#calendar-brand");
  const calendarStatus = document.querySelector("#calendar-status");
  const calendarEmptyNote = document.querySelector("#calendar-empty-note");
  const now = new Date();
  let displayedDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let calendarView = "month";
  let calendarPosts = [];
  let calendarPostsLoaded = false;
  let calendarPostsError = "";
  const dateKey = (date) => date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  const postDateKey = (post) => {
    const raw = String(post?.scheduled_at_utc || post?.scheduled_at || post?.published_at_utc || post?.published_at || post?.updated_at || post?.created_at || "").trim();
    if (!raw) return "";
    const tz = resolvePostTimeZone(post);
    if (window.SMMTime && typeof window.SMMTime.zonedDateKey === "function") {
      return window.SMMTime.zonedDateKey(raw, tz);
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      try {
        return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(parsed);
      } catch (_) {
        return dateKey(parsed);
      }
    }
    const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : "";
  };
  const filteredCalendarPosts = () => {
    const selectedBrand = String(calendarBrand?.value || "").trim();
    const selectedStatus = String(calendarStatus?.value || "").trim().toLowerCase();
    return calendarPosts.filter((post) => {
      if (selectedBrand && String(post?.brand_id || "") !== selectedBrand) return false;
      if (selectedStatus && String(post?.status || "").toLowerCase() !== selectedStatus) return false;
      return true;
    });
  };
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
    const postsByDate = new Map();
    filteredCalendarPosts().forEach((post) => {
      const key = postDateKey(post);
      if (!key) return;
      if (!postsByDate.has(key)) postsByDate.set(key, []);
      postsByDate.get(key).push(post);
    });
    const fragment = document.createDocumentFragment();
    let visiblePostsInView = 0;
    for (let i = 0; i < count; i += 1) {
      const date = new Date(firstDate);
      date.setDate(firstDate.getDate() + i);
      const inMonth = date.getMonth() === displayedDate.getMonth();
      const isToday = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
      const classes = ["calendar-cell", calendarView === "month" && !inMonth ? "is-muted" : "", isToday ? "is-today" : ""].filter(Boolean).join(" ");
      const key = dateKey(date);
      const label = date.toLocaleDateString("en-IN", {weekday:"long", day:"numeric", month:"long", year:"numeric"});
      const cell = document.createElement("a");
      cell.className = classes;
      cell.dataset.date = key;
      cell.href = "#calendar-post-composer";
      cell.dataset.calendarDate = key;
      cell.setAttribute("aria-label", "Create a post on " + label);
      if (isToday) cell.setAttribute("aria-current", "date");

      const dayNumber = document.createElement("span");
      dayNumber.textContent = String(date.getDate());
      cell.append(dayNumber);

      const dayPosts = postsByDate.get(key) || [];
      visiblePostsInView += dayPosts.length;
      dayPosts.slice(0, 2).forEach((post) => {
        const badge = document.createElement("span");
        const status = String(post?.status || "draft").toLowerCase();
        badge.className = "calendar-event" + (status === "scheduled" || status === "published" ? " calendar-event--blue" : "");
        const rawCaption = String(post?.caption || "").trim() || "(Untitled)";
        const preview = rawCaption.length > 28 ? rawCaption.slice(0, 27) + "…" : rawCaption;
        badge.textContent = status.toUpperCase() + ": " + preview;
        cell.append(badge);
      });
      if (dayPosts.length > 2) {
        const more = document.createElement("span");
        more.className = "calendar-event";
        more.textContent = "+" + (dayPosts.length - 2) + " more";
        cell.append(more);
      }

      const action = document.createElement("small");
      action.textContent = "＋ Create";
      cell.append(action);
      fragment.append(cell);
    }
    calendarCells.replaceChildren(fragment);
    calendarCells.classList.toggle("is-week-view", calendarView === "week");
    document.querySelectorAll("[data-calendar-view-toggle]").forEach((button) => {
      const active = button.dataset.calendarViewToggle === calendarView;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    if (calendarCard) calendarCard.dataset.view = calendarView;
    if (calendarEmptyNote) {
      if (calendarPostsError) {
        calendarEmptyNote.textContent = calendarPostsError;
      } else if (!calendarPostsLoaded) {
        calendarEmptyNote.textContent = "Loading posts from your workspace…";
      } else if (visiblePostsInView === 0) {
        calendarEmptyNote.textContent = "No posts match this view yet. Select a date to start creating content.";
      } else {
        calendarEmptyNote.textContent = "Showing " + visiblePostsInView + (visiblePostsInView === 1 ? " post" : " posts") + " in this view. Select any date to create a draft.";
      }
    }
  };
  const loadCalendarPosts = async () => {
    if (!calendarCells || !window.SMMApi || typeof window.SMMApi.listPosts !== "function") return;
    const activeSession = window.SMMApi.readSession?.();
    if (!activeSession?.token) return;
    calendarPostsError = "";
    renderCalendar();
    try {
      const result = await window.SMMApi.listPosts(activeSession.token, { limit: 100 });
      if (!result?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
          window.location.replace("login.html");
          return;
        }
        calendarPostsLoaded = true;
        calendarPostsError = result?.message || result?.code || "Could not load workspace posts.";
        renderCalendar();
        return;
      }
      calendarPosts = Array.isArray(result.posts) ? result.posts : [];
      calendarPostsLoaded = true;
      renderCalendar();
    } catch (error) {
      calendarPostsLoaded = true;
      calendarPostsError = "Could not reach the TEST backend to load posts. Your session has been retained.";
      renderCalendar();
    }
  };
  renderCalendar();
  calendarBrand?.addEventListener("change", renderCalendar);
  calendarStatus?.addEventListener("change", renderCalendar);
  if (calendarCells && typeof window.addEventListener === "function") {
    if (typeof window.__smmCalendarPostRefreshHandler === "function" &&
        typeof window.removeEventListener === "function") {
      window.removeEventListener("smm:post-created", window.__smmCalendarPostRefreshHandler);
      window.removeEventListener("smm:post-updated", window.__smmCalendarPostRefreshHandler);
      window.removeEventListener("smm:post-deleted", window.__smmCalendarPostRefreshHandler);
    }
    window.__smmCalendarPostRefreshHandler = () => {
      if (calendarCells.isConnected === false) return;
      loadCalendarPosts();
    };
    window.addEventListener("smm:post-created", window.__smmCalendarPostRefreshHandler);
    window.addEventListener("smm:post-updated", window.__smmCalendarPostRefreshHandler);
    window.addEventListener("smm:post-deleted", window.__smmCalendarPostRefreshHandler);
  }
  loadCalendarPosts();
  const resetCalendarComposer = () => {
    if (typeof window.CustomEvent === "function") {
      window.dispatchEvent(new window.CustomEvent("smm:calendar-composer-reset"));
    }
  };
  const hasRequestedPostId = typeof URLSearchParams === "function"
    ? Boolean(new URLSearchParams(window.location.search || "").get("post_id"))
    : /[?&]post_id=/.test(String(window.location.search || ""));
  if (window.location.hash === "#calendar-post-composer" || hasRequestedPostId) {
    const composer = document.querySelector("#calendar-post-composer");
    if (composer) { composer.hidden = false; window.setTimeout(() => composer.scrollIntoView({ behavior: "smooth", block: "start" }), 0); }
  }
  calendarCells?.addEventListener("click", (event) => {
    const dateLink = event.target.closest("[data-calendar-date]");
    if (!dateLink) return;
    event.preventDefault();
    resetCalendarComposer();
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
    resetCalendarComposer();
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
  const mediaGrid = document.querySelector(".media-library-grid");
  const resultsCount = document.querySelector("#media-results-count");
  const mediaFeedback = document.querySelector("#media-library-feedback");
  const uploadButton = document.querySelector("#media-upload-button");
  const uploadInput = document.querySelector("#media-upload-input");
  let empty = document.querySelector("#media-filter-empty");
  let liveMediaMode = false;

  const setMediaFeedback = (message, isError = false) => {
    if (!mediaFeedback) return;
    mediaFeedback.textContent = message;
    mediaFeedback.classList.toggle("is-error", Boolean(isError));
  };

  const formatMediaSize = (bytes) => {
    const size = Number(bytes) || 0;
    if (size >= 1024 * 1024) return (size / (1024 * 1024)).toFixed(1) + " MB";
    if (size >= 1024) return Math.round(size / 1024) + " KB";
    return size + " B";
  };

  if (mediaGrid) {
    if (!empty) {
      empty = document.createElement("p");
      empty.id = "media-filter-empty";
      empty.className = "panel-muted";
      empty.setAttribute("role", "status");
      empty.textContent = "No media matches your search. Try another name or file type.";
      empty.hidden = true;
      mediaGrid.insertAdjacentElement("afterend", empty);
    }

    const filterMedia = () => {
      const term = (search?.value || "").trim().toLocaleLowerCase();
      const type = mediaType?.value || "All files";
      const currentItems = [...mediaGrid.querySelectorAll(".media-library-item")];
      let visibleCount = 0;

      currentItems.forEach((item) => {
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
        const noun = liveMediaMode
          ? (visibleCount === 1 ? " media item shown" : " media items shown")
          : (visibleCount === 1 ? " sample item shown" : " sample items shown");
        resultsCount.textContent = visibleCount + noun;
      }
    };

    const renderLiveMedia = (items) => {
      liveMediaMode = true;
      mediaGrid.replaceChildren();
      const banner = document.querySelector(".preview-banner");
      if (banner) banner.hidden = true;

      if (!items.length) {
        const emptyCard = document.createElement("article");
        emptyCard.className = "media-library-item media-library-item--empty";
        emptyCard.dataset.mediaType = "empty";
        const iconWrap = document.createElement("div");
        iconWrap.className = "media-file-preview";
        const iconSpan = document.createElement("span");
        iconSpan.textContent = "+";
        iconWrap.appendChild(iconSpan);
        const title = document.createElement("strong");
        title.textContent = "No media uploaded yet";
        const note = document.createElement("small");
        note.textContent = "Use Upload media to add an image or video.";
        emptyCard.append(iconWrap, title, note);
        mediaGrid.appendChild(emptyCard);
        filterMedia();
        return;
      }

      items.forEach((item) => {
        const card = document.createElement("article");
        card.className = "media-library-item";
        const kind = String(item.media_type || "other").toLowerCase();
        card.dataset.mediaType = kind;

        const preview = document.createElement("div");
        preview.className = "media-file-preview" +
          (kind === "image" ? " media-file-preview--image" : kind === "video" ? " media-file-preview--video" : "");
        const icon = document.createElement("span");
        icon.textContent = kind === "image" ? "▧" : kind === "video" ? "▷" : "▤";
        preview.appendChild(icon);

        const title = document.createElement("strong");
        title.textContent = String(item.file_name || "Untitled media");

        const meta = document.createElement("small");
        const typeLabel = kind === "image" ? "Image" : kind === "video" ? "Video" : "Media";
        meta.textContent = typeLabel + " · " + formatMediaSize(item.size_bytes);

        card.append(preview, title, meta);

        const status = String(item.status || "available").toLowerCase();
        const retention = String(item.retention_status || "normal").toLowerCase();
        const isProtected = status === "published" || retention === "protected";
        if (isProtected) {
          const badge = document.createElement("small");
          badge.className = "panel-muted";
          badge.textContent = status === "published" ? "Published · Protected" : "Protected";
          card.appendChild(badge);
        }
        if (item.media_id && !isProtected && typeof window.SMMApi?.deleteMedia === "function") {
          const actions = document.createElement("div");
          actions.className = "media-item-actions";
          const deleteBtn = document.createElement("button");
          deleteBtn.type = "button";
          deleteBtn.className = "text-button";
          deleteBtn.textContent = "Delete";
          deleteBtn.setAttribute("data-media-delete", String(item.media_id));

          deleteBtn.addEventListener("click", () => {
            if (deleteBtn.dataset.confirming === "true") return;
            deleteBtn.dataset.confirming = "true";
            deleteBtn.hidden = true;

            const confirmBtn = document.createElement("button");
            confirmBtn.type = "button";
            confirmBtn.className = "text-button";
            confirmBtn.textContent = "Confirm permanent delete";
            confirmBtn.setAttribute("data-media-confirm-delete", String(item.media_id));

            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "text-button";
            cancelBtn.textContent = "Cancel";

            const resetDeletePrompt = () => {
              confirmBtn.remove();
              cancelBtn.remove();
              deleteBtn.hidden = false;
              delete deleteBtn.dataset.confirming;
            };

            setMediaFeedback("Click Confirm permanent delete to remove this file from your library. Media attached to drafts or posts cannot be deleted until detached.");

            cancelBtn.addEventListener("click", () => {
              resetDeletePrompt();
              setMediaFeedback("Deletion cancelled. The file remains in your library.");
            });

            confirmBtn.addEventListener("click", async () => {
              const session = window.SMMApi?.readSession?.();
              if (!session?.token) {
                setMediaFeedback("Your session is missing. Please sign in again.", true);
                window.location.assign("login.html");
                return;
              }
              confirmBtn.disabled = true;
              cancelBtn.disabled = true;
              setMediaFeedback("Deleting media…");
              try {
                const res = await window.SMMApi.deleteMedia(session.token, String(item.media_id));
                if (!res?.ok) {
                  if (["SESSION_INVALID", "SESSION_MISSING"].includes(res?.code)) {
                    setMediaFeedback("Your session has expired. Please sign in again.", true);
                    window.location.assign("login.html");
                    return;
                  }
                  const deleteErrors = {
                    MEDIA_IN_USE: "This media is still attached to a draft or post. Detach it from all posts before deleting.",
                    MEDIA_PROTECTED: "This media is published or protected and cannot be deleted.",
                    MEDIA_NOT_FOUND: "This media item was already removed or could not be found.",
                    MEDIA_FOLDER_MISMATCH: "This media file cannot be deleted from your workspace folder.",
                    TRY_AGAIN: "Workspace is busy. Please try deleting again."
                  };
                  setMediaFeedback(deleteErrors[res?.code] || res?.message || res?.code || "Could not delete media.", true);
                  resetDeletePrompt();
                  return;
                }
                setMediaFeedback("Media permanently deleted from your library.");
                if (typeof window.CustomEvent === "function") {
                  window.dispatchEvent(new window.CustomEvent("smm:media-updated", {
                    detail: { action: "deleted", media_id: String(item.media_id) }
                  }));
                }
                await loadLiveMedia();
              } catch (_) {
                setMediaFeedback("Could not delete media. Please try again.", true);
                resetDeletePrompt();
              }
            });

            actions.append(confirmBtn, cancelBtn);
          });

          actions.appendChild(deleteBtn);
          card.appendChild(actions);
        }

        mediaGrid.appendChild(card);
      });

      filterMedia();
    };

    const loadLiveMedia = async () => {
      const session = window.SMMApi?.readSession?.();
      if (!session?.token || typeof window.SMMApi?.listMedia !== "function") return;
      try {
        const result = await window.SMMApi.listMedia(session.token, { limit: 100 });
        if (result?.ok && Array.isArray(result.media)) {
          renderLiveMedia(result.media);
        } else if (result?.code) {
          if (["SESSION_INVALID", "SESSION_MISSING"].includes(result.code)) {
            setMediaFeedback("Your session has expired. Please sign in again.", true);
            window.location.assign("login.html");
            return;
          }
          setMediaFeedback(result.message || result.code || "Could not load media library.", true);
        }
      } catch (_) {
        setMediaFeedback("Could not load media library right now.", true);
      }
    };

    const ALLOWED_UPLOAD_TYPES = new Set([
      "image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm"
    ]);
    const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

    uploadButton?.addEventListener("click", () => {
      const session = window.SMMApi?.readSession?.();
      if (!session?.token || typeof window.SMMApi?.uploadMedia !== "function") {
        setMediaFeedback("Sign in to upload media.", true);
        return;
      }
      uploadInput?.click();
    });

    uploadInput?.addEventListener("change", () => {
      const file = uploadInput.files?.[0];
      uploadInput.value = "";
      if (!file) return;
      const mimeType = String(file.type || "").toLowerCase();
      if (!ALLOWED_UPLOAD_TYPES.has(mimeType)) {
        setMediaFeedback("Unsupported file type. Use JPEG, PNG, WebP, GIF, MP4, or WebM.", true);
        return;
      }
      if (!file.size) {
        setMediaFeedback("Selected file is empty.", true);
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        setMediaFeedback("File exceeds the 8 MB upload limit.", true);
        return;
      }
      const session = window.SMMApi?.readSession?.();
      if (!session?.token || typeof window.SMMApi?.uploadMedia !== "function") {
        setMediaFeedback("Sign in to upload media.", true);
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        if (uploadButton) uploadButton.disabled = true;
        setMediaFeedback("Uploading " + file.name + "…");
        try {
          const result = await window.SMMApi.uploadMedia(session.token, {
            file_name: file.name,
            mime_type: mimeType,
            base64_data: String(reader.result || "")
          });
          if (!result?.ok) {
            if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
              setMediaFeedback("Your session has expired. Please sign in again.", true);
              window.location.assign("login.html");
              return;
            }
            const uploadErrors = {
              INVALID_MEDIA_UPLOAD: "Invalid media file or filename.",
              MEDIA_SIZE_LIMIT: "File exceeds the 8 MB upload limit.",
              MEDIA_CONTENT_TYPE_MISMATCH: "File contents do not match the selected file type.",
              MEDIA_FOLDER_NOT_READY: "Your workspace media folder is not ready yet.",
              MEDIA_RECORD_WRITE_FAILED: "Could not save media record. The upload was rolled back.",
              USER_RESOURCES_NOT_READY: "Your workspace storage is not ready yet.",
              TRY_AGAIN: "Workspace is busy. Please try uploading again."
            };
            setMediaFeedback(uploadErrors[result?.code] || result?.message || result?.code || "Upload failed.", true);
            return;
          }
          setMediaFeedback("Uploaded " + file.name + ".");
          if (typeof window.CustomEvent === "function") {
            window.dispatchEvent(new window.CustomEvent("smm:media-updated", {
              detail: { action: "uploaded", media: result.media || null }
            }));
          }
          await loadLiveMedia();
        } catch (_) {
          setMediaFeedback("Upload failed. Please try again.", true);
        } finally {
          if (uploadButton) uploadButton.disabled = false;
        }
      };
      reader.onerror = () => {
        setMediaFeedback("Could not read the selected file.", true);
      };
      reader.readAsDataURL(file);
    });

    search?.addEventListener("input", filterMedia);
    mediaType?.addEventListener("change", filterMedia);

    document.querySelector("[data-reset-media-filters]")?.addEventListener("click", () => {
      if (search) search.value = "";
      if (mediaType) mediaType.value = "All files";
      filterMedia();
      search?.focus();
    });

    filterMedia();
    loadLiveMedia();
  }

};
document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.dashboard);
