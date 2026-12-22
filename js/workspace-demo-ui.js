"use strict";
window.SMMPageInitializers = window.SMMPageInitializers || {};
window.SMMPageInitializers.workspaceDemo = async function () {
  document.querySelectorAll("[data-current-year]").forEach((node) => { node.textContent = String(new Date().getFullYear()); });
  const feedback = document.querySelector("#workspace-feedback");
  const announce = (message) => { if (feedback) feedback.textContent = message; };
  document.querySelectorAll("[data-demo-notice]").forEach((button) => button.addEventListener("click", () => announce(button.dataset.demoNotice)));

  const queueRowsBody = document.querySelector("#queue-rows");
  const queueTabs = [...document.querySelectorAll("[data-queue-filter]")];
  const queueSearch = document.querySelector("#queue-search");
  const queueEmpty = document.querySelector("#queue-empty");
  const queueResultsCount = document.querySelector("#queue-results-count");
  let usingLiveQueue = false;
  const getQueueRows = () => [...(queueRowsBody ? queueRowsBody.querySelectorAll("[data-queue-status]") : document.querySelectorAll("[data-queue-status]"))];
  const filterQueue = () => {
    const active = document.querySelector("[data-queue-filter].is-active")?.dataset.queueFilter || "all";
    const term = (queueSearch?.value || "").trim().toLowerCase();
    let visible = 0;
    getQueueRows().forEach((row) => {
      const matchesStatus = active === "all" || row.dataset.queueStatus === active;
      const matchesText = row.textContent.toLowerCase().includes(term);
      row.hidden = !(matchesStatus && matchesText);
      if (!row.hidden) visible += 1;
    });
    if (queueEmpty) queueEmpty.hidden = visible > 0;
    if (queueResultsCount) {
      const noun = usingLiveQueue ? (visible === 1 ? "post" : "posts") : (visible === 1 ? "sample post" : "sample posts");
      queueResultsCount.textContent = visible + " " + noun + " shown";
    }
  };
  queueTabs.forEach((tab) => tab.addEventListener("click", () => {
    queueTabs.forEach((item) => { const active = item === tab; item.classList.toggle("is-active", active); item.setAttribute("aria-pressed", String(active)); });
    filterQueue();
  }));
  queueSearch?.addEventListener("input", filterQueue);

  const resolvePostTimeZone = (post, tzMap) => {
    const postTz = String(post?.timezone || "").trim();
    if (postTz) return postTz;
    const brandTz = tzMap?.get(String(post?.brand_id || ""));
    return String(brandTz || "Asia/Kolkata").trim() || "Asia/Kolkata";
  };
  const formatWorkspaceStamp = (raw, timeZone, options = {}) => {
    const value = String(raw || "").trim();
    if (!value) return "";
    const tz = String(timeZone || "Asia/Kolkata").trim() || "Asia/Kolkata";
    if (window.SMMTime && typeof window.SMMTime.formatZonedDateTime === "function") {
      return window.SMMTime.formatZonedDateTime(value, tz, options);
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    try {
      const fmtOpts = options.dateOnly
        ? { timeZone: tz, day: "numeric", month: "short", year: "numeric" }
        : { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" };
      return new Intl.DateTimeFormat("en-IN", fmtOpts).format(parsed) + " (" + tz + ")";
    } catch (_) {
      return parsed.toLocaleString();
    }
  };

  const loadLiveQueue = async () => {
    if (!queueRowsBody || !window.SMMApi || typeof window.SMMApi.readSession !== "function" || typeof window.SMMApi.listPosts !== "function") return;
    const activeSession = window.SMMApi.readSession();
    if (!activeSession?.token) return;

    const brandNamesById = new Map();
    const brandTimezonesById = new Map();
    if (typeof window.SMMApi.listBrands === "function") {
      try {
        const brandResult = await window.SMMApi.listBrands(activeSession.token);
        if (brandResult?.ok && Array.isArray(brandResult.brands)) {
          brandResult.brands.forEach((brand) => {
            if (brand?.brand_id && brand?.brand_name) {
              brandNamesById.set(String(brand.brand_id), String(brand.brand_name));
            }
            if (brand?.brand_id && brand?.timezone) {
              brandTimezonesById.set(String(brand.brand_id), String(brand.timezone));
            }
          });
        }
      } catch (_) {}
    }

    try {
      const postResult = await window.SMMApi.listPosts(activeSession.token, { limit: 100 });
      if (!postResult?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(postResult?.code)) {
          window.location.replace("login.html");
          return;
        }
        announce(postResult?.message || "Could not load your publishing queue from the TEST API. Showing preview layout; no data has been changed.");
        return;
      }

      const posts = Array.isArray(postResult.posts) ? postResult.posts : [];
      const counts = { draft: 0, scheduled: 0, published: 0, failed: 0 };
      const updateSummaryMetrics = () => {
        const metricCards = [...document.querySelectorAll(".summary-grid .metric-card")];
        const metricSpecs = [
          [counts.draft, counts.draft === 1 ? "1 draft post" : "Draft posts in workspace"],
          [counts.scheduled, counts.scheduled === 1 ? "1 scheduled post" : "Upcoming publications"],
          [counts.published, counts.published === 1 ? "1 published post" : "Published posts"],
          [counts.failed, counts.failed === 1 ? "1 post needs attention" : "Posts needing attention"]
        ];
        metricSpecs.forEach(([count, footText], idx) => {
          const card = metricCards[idx];
          if (!card) return;
          const strong = card.querySelector("strong");
          const foot = card.querySelector(".metric-foot");
          if (strong) strong.textContent = String(count);
          if (foot) foot.textContent = footText;
        });
      };

      const statusMeta = {
        draft: { pillClass: "status-pill", label: "Draft", actionLabel: "Continue", bucket: "draft" },
        scheduled: { pillClass: "status-pill status-pill--blue", label: "Scheduled", actionLabel: "Edit", bucket: "scheduled" },
        publishing: { pillClass: "status-pill status-pill--blue", label: "Publishing", actionLabel: "View", bucket: "scheduled" },
        published: { pillClass: "status-pill status-pill--green", label: "Published", actionLabel: "View", bucket: "published" },
        failed: { pillClass: "status-pill status-pill--red", label: "Needs attention", actionLabel: "Review", bucket: "failed" },
        cancelled: { pillClass: "status-pill", label: "Cancelled", actionLabel: "View", bucket: null }
      };

      const formatQueueStamp = (raw, post) => {
        const value = String(raw || "").trim();
        if (!value) return "";
        return formatWorkspaceStamp(value, resolvePostTimeZone(post, brandTimezonesById));
      };

      const rows = posts.map((post) => {
        const rawStatus = String(post?.status || "draft").toLowerCase();
        const status = Object.prototype.hasOwnProperty.call(statusMeta, rawStatus) ? rawStatus : "draft";
        const meta = statusMeta[status];
        if (meta.bucket && Object.prototype.hasOwnProperty.call(counts, meta.bucket)) {
          counts[meta.bucket] += 1;
        }

        const tr = document.createElement("tr");
        tr.dataset.queueStatus = meta.bucket || status;

        const postCell = document.createElement("td");
        const titleNode = document.createElement("strong");
        const rawCaption = String(post?.caption || "").trim() || "(Untitled post)";
        titleNode.textContent = rawCaption.length > 72 ? rawCaption.slice(0, 71) + "…" : rawCaption;
        const subNode = document.createElement("small");
        const mediaCount = Array.isArray(post?.media_ids) ? post.media_ids.length : 0;
        const typeLabel = String(post?.content_type || post?.post_type || post?.media_type || (status === "draft" ? "Workspace draft" : "Workspace post"));
        subNode.textContent = mediaCount > 0 ? typeLabel + " · " + mediaCount + " media" : typeLabel;
        postCell.append(titleNode, subNode);

        const brandCell = document.createElement("td");
        brandCell.textContent = brandNamesById.get(String(post?.brand_id || "")) || "Workspace brand";

        const platformCell = document.createElement("td");
        if (Array.isArray(post?.platforms) && post.platforms.length) {
          platformCell.textContent = post.platforms.join(", ");
        } else if (Array.isArray(post?.targets) && post.targets.length) {
          platformCell.textContent = post.targets.map((t) => {
            const p = String(t?.platform || "").trim();
            const d = String(t?.account_display_name || "").trim();
            return p && d ? p + " · " + d : (d || p || "Connected destination");
          }).join(", ");
        } else {
          platformCell.textContent = String(post?.platform || "Not set");
        }

        const scheduleCell = document.createElement("td");
        const rawSchedule = post?.scheduled_at_utc || post?.scheduled_at || "";
        const rawPublished = status === "published" ? (post?.published_at_utc || post?.published_at || "") : "";
        scheduleCell.textContent = formatQueueStamp(rawSchedule || rawPublished, post) || "Not set";

        const statusCell = document.createElement("td");
        const pill = document.createElement("span");
        pill.className = meta.pillClass;
        pill.textContent = meta.label;
        statusCell.append(pill);
        if (status === "failed" && Array.isArray(post?.targets)) {
          const failedTarget = post.targets.find((t) => String(t?.last_error_code || "").trim());
          if (failedTarget) {
            const errNote = document.createElement("small");
            errNote.textContent = " (" + String(failedTarget.last_error_code).trim() + ")";
            statusCell.append(errNote);
          }
        }

        const actionCell = document.createElement("td");
        const actionLink = document.createElement("a");
        actionLink.href = post?.post_id
          ? "post-editor.html?post_id=" + encodeURIComponent(String(post.post_id))
          : "post-editor.html";
        actionLink.textContent = meta.actionLabel;
        actionCell.append(actionLink);

        if (post?.post_id && status !== "published" && status !== "publishing" && typeof window.SMMApi.deletePost === "function") {
          const deleteButton = document.createElement("button");
          deleteButton.type = "button";
          deleteButton.className = "ghost-button queue-delete-button";
          deleteButton.textContent = "Delete";
          deleteButton.dataset.postId = String(post.post_id);

          const cancelButton = document.createElement("button");
          cancelButton.type = "button";
          cancelButton.className = "ghost-button queue-delete-cancel";
          cancelButton.textContent = "Cancel";
          cancelButton.hidden = true;

          const resetDeletePrompt = () => {
            delete deleteButton.dataset.confirming;
            deleteButton.disabled = false;
            deleteButton.textContent = "Delete";
            cancelButton.hidden = true;
            cancelButton.disabled = false;
          };

          cancelButton.addEventListener("click", () => {
            resetDeletePrompt();
            announce("Deletion cancelled.");
          });

          deleteButton.addEventListener("click", async () => {
            if (deleteButton.dataset.confirming !== "true") {
              deleteButton.dataset.confirming = "true";
              deleteButton.textContent = "Confirm delete";
              cancelButton.hidden = false;
              announce("Click Confirm delete to remove this post from your workspace.");
              return;
            }
            const currentSession = window.SMMApi.readSession();
            if (!currentSession?.token) {
              window.location.replace("login.html");
              return;
            }
            deleteButton.disabled = true;
            cancelButton.disabled = true;
            deleteButton.textContent = "Deleting…";
            try {
              const delResult = await window.SMMApi.deletePost(currentSession.token, String(post.post_id));
              if (!delResult?.ok) {
                if (["SESSION_INVALID", "SESSION_MISSING"].includes(delResult?.code)) {
                  window.location.replace("login.html");
                  return;
                }
                const errorMessages = {
                  POST_NOT_FOUND: "This post was already removed or could not be found.",
                  POST_NOT_DELETABLE: "Published or in-flight posts cannot be deleted.",
                  POST_PUBLISH_IN_PROGRESS: "This post is currently publishing and cannot be deleted.",
                  TRY_AGAIN: "Workspace is busy. Please try deleting again."
                };
                announce(errorMessages[delResult?.code] || delResult?.message || "Could not delete post.");
                resetDeletePrompt();
                return;
              }
              queueRowsBody.removeChild(tr);
              counts[status] = Math.max(0, counts[status] - 1);
              updateSummaryMetrics();
              filterQueue();
              announce("Post deleted from your workspace.");
            } catch (_) {
              announce("Could not reach the TEST backend to delete this post. No data was changed.");
              resetDeletePrompt();
            }
          });

          actionCell.append(" ", deleteButton, " ", cancelButton);
        }

        tr.append(postCell, brandCell, platformCell, scheduleCell, statusCell, actionCell);
        return tr;
      });

      while (queueRowsBody.firstChild) {
        queueRowsBody.removeChild(queueRowsBody.firstChild);
      }
      if (rows.length) queueRowsBody.append(...rows);

      updateSummaryMetrics();

      const previewBanner = document.querySelector(".preview-banner");
      if (previewBanner) {
        previewBanner.textContent = "Live workspace queue: summary metrics and post rows are loaded from the TEST API. Publishing actions remain disabled until provider adapters are connected.";
      }

      usingLiveQueue = true;
      filterQueue();
    } catch (_) {
      announce("Could not reach the TEST backend to load your publishing queue. Showing preview layout; no data has been changed.");
    }
  };

  const notificationList = document.querySelector("#notification-list");
  const notificationTabs = [...document.querySelectorAll("[data-notification-filter]")];
  const notificationEmpty = document.querySelector("#notification-empty");
  const READ_STORAGE_KEY = "smm-notifications-read-v1";
  let usingLiveNotifications = false;

  const readSavedNotificationIds = () => {
    try {
      const raw = window.localStorage?.getItem(READ_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch (_) {
      return new Set();
    }
  };
  const saveReadNotificationIds = (idSet) => {
    try {
      window.localStorage?.setItem(READ_STORAGE_KEY, JSON.stringify([...idSet]));
    } catch (_) {}
  };
  const getNotificationItems = () => [...(notificationList ? notificationList.querySelectorAll(".notification-item") : document.querySelectorAll(".notification-item"))];

  const updateUnreadCount = () => {
    const count = getNotificationItems().filter((item) => item.dataset.unread === "true").length;
    const node = document.querySelector("#unread-count");
    if (node) node.textContent = String(count);
  };
  const filterNotifications = () => {
    const active = document.querySelector("[data-notification-filter].is-active")?.dataset.notificationFilter || "all";
    let visible = 0;
    getNotificationItems().forEach((item) => {
      const matches = active === "all" || (active === "unread" && item.dataset.unread === "true") || item.dataset.category === active;
      item.hidden = !matches;
      if (!item.hidden) visible += 1;
    });
    if (notificationEmpty) notificationEmpty.hidden = visible > 0;
  };
  const markNotificationRead = (item, button, savedIds) => {
    if (!item || item.dataset.unread !== "true") return;
    item.dataset.unread = "false";
    item.classList.remove("is-unread");
    item.querySelector(".notification-dot")?.remove();
    if (button) button.replaceWith(Object.assign(document.createElement("span"), { className: "read-label", textContent: "Read" }));
    if (savedIds && item.dataset.notificationId) {
      savedIds.add(item.dataset.notificationId);
      saveReadNotificationIds(savedIds);
    }
  };
  notificationTabs.forEach((tab) => tab.addEventListener("click", () => {
    notificationTabs.forEach((item) => { const active = item === tab; item.classList.toggle("is-active", active); item.setAttribute("aria-pressed", String(active)); });
    filterNotifications();
  }));
  notificationList?.addEventListener("click", (event) => {
    const button = event.target?.closest?.("[data-mark-read]");
    if (!button) return;
    const savedIds = usingLiveNotifications ? readSavedNotificationIds() : null;
    markNotificationRead(button.closest(".notification-item"), button, savedIds);
    updateUnreadCount();
    filterNotifications();
  });
  document.querySelector("[data-mark-all]")?.addEventListener("click", () => {
    const savedIds = usingLiveNotifications ? readSavedNotificationIds() : null;
    getNotificationItems().forEach((item) => {
      markNotificationRead(item, item.querySelector("[data-mark-read]"), savedIds);
    });
    updateUnreadCount();
    filterNotifications();
    announce(usingLiveNotifications
      ? "All workspace notifications marked as read in this browser."
      : "All sample notifications are marked as read in this page preview only.");
  });

  const loadLiveNotifications = async () => {
    if (!notificationList || !window.SMMApi || typeof window.SMMApi.readSession !== "function" || typeof window.SMMApi.listPosts !== "function") return;
    const activeSession = window.SMMApi.readSession();
    if (!activeSession?.token) return;

    const brandNamesById = new Map();
    const notificationBrandTimezonesById = new Map();
    let brands = null;
    if (typeof window.SMMApi.listBrands === "function") {
      try {
        const brandResult = await window.SMMApi.listBrands(activeSession.token);
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(brandResult?.code)) {
          window.location.replace("login.html");
          return;
        }
        if (brandResult?.ok && Array.isArray(brandResult.brands)) {
          brands = brandResult.brands;
          brands.forEach((brand) => {
            if (brand?.brand_id && brand?.brand_name) {
              brandNamesById.set(String(brand.brand_id), String(brand.brand_name));
            }
            if (brand?.brand_id && brand?.timezone) {
              notificationBrandTimezonesById.set(String(brand.brand_id), String(brand.timezone));
            }
          });
        }
      } catch (_) {}
    }

    let connections = null;
    if (typeof window.SMMApi.listSocialConnections === "function") {
      try {
        const connResult = await window.SMMApi.listSocialConnections(activeSession.token);
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(connResult?.code)) {
          window.location.replace("login.html");
          return;
        }
        if (connResult?.ok && Array.isArray(connResult.connections)) {
          connections = connResult.connections;
        }
      } catch (_) {}
    }

    try {
      const postResult = await window.SMMApi.listPosts(activeSession.token, { limit: 100 });
      if (!postResult?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(postResult?.code)) {
          window.location.replace("login.html");
          return;
        }
        announce(postResult?.message || "Could not load workspace notifications from the TEST API. Showing preview layout; no data has been changed.");
        return;
      }

      const posts = Array.isArray(postResult.posts) ? postResult.posts : [];
      const savedIds = readSavedNotificationIds();
      const formatWhen = (value, post) => {
        if (!value) return "Recently";
        return formatWorkspaceStamp(value, resolvePostTimeZone(post, notificationBrandTimezonesById)) || String(value);
      };
      const summarizeCaption = (post) => {
        const raw = String(post?.caption || post?.title || "Untitled post").trim();
        return raw.length > 96 ? raw.slice(0, 93) + "..." : raw;
      };
      const postMeta = (post, whenValue) => {
        const brandName = brandNamesById.get(String(post?.brand_id || "")) || "";
        const timeText = formatWhen(whenValue, post);
        return brandName ? brandName + " · " + timeText : timeText;
      };

      const items = [];
      const failedPosts = posts.filter((p) => ["failed", "needs_attention"].includes(String(p?.status || "").toLowerCase()));
      const scheduledPosts = posts.filter((p) => String(p?.status || "").toLowerCase() === "scheduled").slice(0, 5);
      const draftPosts = posts.filter((p) => String(p?.status || "").toLowerCase() === "draft").slice(0, 3);

      failedPosts.forEach((post) => {
        const pid = String(post?.post_id || "");
        items.push({
          id: "post-failed-" + pid,
          category: "publishing",
          icon: "!",
          iconClass: "notification-icon--warning",
          title: "Post needs attention",
          body: summarizeCaption(post),
          meta: postMeta(post, post?.updated_at || post?.created_at),
          linkHref: pid ? "content-planner.html?post_id=" + encodeURIComponent(pid) + "#calendar-post-composer" : "dashboard.html#publishing-queue",
          linkLabel: "Review post →"
        });
      });

      scheduledPosts.forEach((post) => {
        const pid = String(post?.post_id || "");
        items.push({
          id: "post-scheduled-" + pid,
          category: "publishing",
          icon: "◷",
          iconClass: "",
          title: "Upcoming scheduled post",
          body: summarizeCaption(post),
          meta: postMeta(post, post?.scheduled_at_utc || post?.scheduled_at || post?.updated_at),
          linkHref: pid ? "content-planner.html?post_id=" + encodeURIComponent(pid) + "#calendar-post-composer" : "content-planner.html",
          linkLabel: "Open in editor →"
        });
      });

      draftPosts.forEach((post) => {
        const pid = String(post?.post_id || "");
        items.push({
          id: "post-draft-" + pid,
          category: "publishing",
          icon: "✎",
          iconClass: "",
          title: "Draft waiting in workspace",
          body: summarizeCaption(post),
          meta: postMeta(post, post?.updated_at || post?.created_at),
          linkHref: pid ? "content-planner.html?post_id=" + encodeURIComponent(pid) + "#calendar-post-composer" : "content-planner.html#calendar-post-composer",
          linkLabel: "Continue editing →"
        });
      });

      if (Array.isArray(brands)) {
        if (brands.length === 0) {
          items.push({
            id: "workspace-no-brands",
            category: "workspace",
            icon: "＋",
            iconClass: "",
            title: "Create your first brand",
            body: "Add a brand before connecting Facebook Pages or scheduling posts.",
            meta: "Workspace setup",
            linkHref: "brand-management.html",
            linkLabel: "Manage brands →"
          });
        } else {
          items.push({
            id: "workspace-brands-" + brands.length,
            category: "workspace",
            icon: "✓",
            iconClass: "notification-icon--success",
            title: brands.length === 1 ? "1 active brand configured" : brands.length + " active brands configured",
            body: "Your workspace brands are ready for post scheduling and social connections.",
            meta: "Workspace",
            linkHref: "brand-management.html",
            linkLabel: "View brands →"
          });
        }
      }

      if (Array.isArray(connections)) {
        if (connections.length === 0) {
          items.push({
            id: "workspace-no-connections",
            category: "workspace",
            icon: "＋",
            iconClass: "",
            title: "Connect a social profile",
            body: "Link a Facebook Page under Brands to prepare for publishing.",
            meta: "Workspace setup",
            linkHref: "brand-management.html#brand-social-connect-title",
            linkLabel: "Open Brands →"
          });
        } else {
          items.push({
            id: "workspace-connections-" + connections.length,
            category: "workspace",
            icon: "✓",
            iconClass: "notification-icon--success",
            title: connections.length === 1 ? "1 social profile connected" : connections.length + " social profiles connected",
            body: "Connected profiles are synced from the TEST API.",
            meta: "Social accounts",
            linkHref: "brand-management.html#meta-connected-title",
            linkLabel: "View connections →"
          });
        }
      }

      if (items.length === 0) {
        items.push({
          id: "workspace-all-clear",
          category: "workspace",
          icon: "✓",
          iconClass: "notification-icon--success",
          title: "Workspace is up to date",
          body: "No failed posts or pending alerts right now. Create a post when you are ready.",
          meta: "Workspace",
          linkHref: "content-planner.html#calendar-post-composer",
          linkLabel: "Create post →"
        });
      }

      const nodes = items.map((entry) => {
        const isUnread = !savedIds.has(entry.id);
        const article = document.createElement("article");
        article.className = "notification-item" + (isUnread ? " is-unread" : "");
        article.dataset.notificationId = entry.id;
        article.dataset.category = entry.category;
        article.dataset.unread = isUnread ? "true" : "false";

        const iconSpan = document.createElement("span");
        iconSpan.className = entry.iconClass ? "notification-icon " + entry.iconClass : "notification-icon";
        iconSpan.textContent = entry.icon;
        article.appendChild(iconSpan);

        const bodyWrap = document.createElement("div");
        const titleRow = document.createElement("div");
        titleRow.className = "notification-title-row";
        const heading = document.createElement("h3");
        heading.textContent = entry.title;
        titleRow.appendChild(heading);
        if (isUnread) {
          const dot = document.createElement("span");
          dot.className = "notification-dot";
          dot.setAttribute("aria-label", "Unread");
          titleRow.appendChild(dot);
        }
        bodyWrap.appendChild(titleRow);

        const bodyP = document.createElement("p");
        bodyP.textContent = entry.body;
        bodyWrap.appendChild(bodyP);

        const small = document.createElement("small");
        small.textContent = entry.meta;
        bodyWrap.appendChild(small);

        if (entry.linkHref) {
          const link = document.createElement("a");
          link.href = entry.linkHref;
          link.textContent = entry.linkLabel;
          bodyWrap.appendChild(link);
        }
        article.appendChild(bodyWrap);

        if (isUnread) {
          const readBtn = document.createElement("button");
          readBtn.className = "text-button";
          readBtn.type = "button";
          readBtn.dataset.markRead = "";
          readBtn.textContent = "Mark read";
          article.appendChild(readBtn);
        } else {
          const readLabel = document.createElement("span");
          readLabel.className = "read-label";
          readLabel.textContent = "Read";
          article.appendChild(readLabel);
        }
        return article;
      });

      notificationList.replaceChildren(...nodes);
      usingLiveNotifications = true;

      const publishingCount = items.filter((entry) => entry.category === "publishing").length;
      const workspaceCount = items.filter((entry) => entry.category === "workspace").length;
      const pubNode = document.querySelector("#publishing-alert-count");
      if (pubNode) {
        pubNode.textContent = String(publishingCount);
        const foot = pubNode.closest(".metric-card")?.querySelector(".metric-foot");
        if (foot) foot.textContent = "Live post & schedule alerts";
      }
      const wsNode = document.querySelector("#workspace-update-count");
      if (wsNode) {
        wsNode.textContent = String(workspaceCount);
        const foot = wsNode.closest(".metric-card")?.querySelector(".metric-foot");
        if (foot) foot.textContent = "Live brand & profile status";
      }
      const unreadFoot = document.querySelector("#unread-count")?.closest(".metric-card")?.querySelector(".metric-foot");
      if (unreadFoot) unreadFoot.textContent = "Live workspace notifications";

      const previewBanner = document.querySelector(".preview-banner");
      if (previewBanner) {
        previewBanner.textContent = "Live workspace notifications: derived from your TEST API posts, brands, and social connections. Read states are saved locally in this browser.";
      }

      updateUnreadCount();
      filterNotifications();
    } catch (_) {
      announce("Could not reach the TEST backend to load workspace notifications. Showing preview layout; no data has been changed.");
    }
  };
  const reportRange = document.querySelector("#analytics-range");
  const analyticsPublishedNode = document.querySelector("#analytics-published-count");
  const analyticsTotalNode = document.querySelector("#analytics-total-count");
  const analyticsScheduledNode = document.querySelector("#analytics-scheduled-count");
  const analyticsAttentionNode = document.querySelector("#analytics-attention-count");
  const analyticsTopPostsBody = document.querySelector("#analytics-top-posts");
  const analyticsPlatformRows = document.querySelector("#analytics-platform-rows");
  const analyticsChartTag = document.querySelector("#analytics-chart-tag");
  let liveAnalyticsPosts = null;
  const analyticsBrandNamesById = new Map();
  const analyticsBrandTimezonesById = new Map();
  const analyticsStatusOf = (post) => {
    const raw = String(post?.status || "draft").toLowerCase();
    if (["failed", "needs_attention"].includes(raw)) return "failed";
    return ["draft", "scheduled", "published"].includes(raw) ? raw : "draft";
  };
  const parseAnalyticsDate = (value) => {
    if (!value) return NaN;
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? NaN : parsed;
  };
  const analyticsPostDate = (post) => parseAnalyticsDate(post?.published_at_utc || post?.published_at || post?.scheduled_at_utc || post?.scheduled_at || post?.updated_at || post?.created_at);
  const analyticsActivityDate = (post) => {
    const updated = parseAnalyticsDate(post?.updated_at);
    if (!Number.isNaN(updated)) return updated;
    const created = parseAnalyticsDate(post?.created_at);
    return !Number.isNaN(created) ? created : analyticsPostDate(post);
  };
  const setAnalyticsMetric = (node, count, footText) => {
    if (!node) return;
    node.textContent = String(count);
    const foot = node.closest(".metric-card")?.querySelector(".metric-foot");
    if (foot) foot.textContent = footText;
  };
  const renderLiveAnalytics = (rangeDays) => {
    if (!Array.isArray(liveAnalyticsPosts)) return;
    const range = [7, 30, 90].includes(Number(rangeDays)) ? Number(rangeDays) : 30;
    const now = Date.now();
    const cutoff = now - range * 24 * 60 * 60 * 1000;
    const inPeriod = liveAnalyticsPosts.filter((post) => {
      const when = analyticsPostDate(post);
      return !Number.isNaN(when) && when >= cutoff && when <= now;
    });
    const publishedInPeriod = inPeriod.filter((post) => analyticsStatusOf(post) === "published").length;
    const scheduledAll = liveAnalyticsPosts.filter((post) => analyticsStatusOf(post) === "scheduled").length;
    const attentionAll = liveAnalyticsPosts.filter((post) => analyticsStatusOf(post) === "failed").length;
    setAnalyticsMetric(analyticsPublishedNode, publishedInPeriod, "Published in last " + range + " days");
    setAnalyticsMetric(analyticsTotalNode, inPeriod.length, "Posts in last " + range + " days");
    setAnalyticsMetric(analyticsScheduledNode, scheduledAll, "Scheduled in workspace");
    setAnalyticsMetric(analyticsAttentionNode, attentionAll, "Posts needing attention");

    const chart = document.querySelector("#analytics-chart") || document.querySelector(".bar-chart");
    if (chart) {
      const bars = [...chart.querySelectorAll("div > span")].filter((span) => span.parentNode === chart.querySelector("div") || String(span.style?.height || "").includes("%"));
      const barSpans = bars.length ? bars : [...chart.querySelectorAll("span")].filter((span) => String(span.style?.height || "").includes("%"));
      const binCount = Math.max(1, barSpans.length || 8);
      const bins = new Array(binCount).fill(0);
      liveAnalyticsPosts.forEach((post) => {
        const when = analyticsActivityDate(post);
        if (Number.isNaN(when) || when < cutoff || when > now) return;
        const idx = Math.min(binCount - 1, Math.floor(((when - cutoff) / (range * 24 * 60 * 60 * 1000)) * binCount));
        bins[idx] += 1;
      });
      const maxBin = Math.max(...bins, 0);
      barSpans.forEach((span, idx) => {
        const count = bins[idx] || 0;
        span.style.height = (maxBin > 0 && count > 0 ? Math.max(8, Math.round((count / maxBin) * 100)) : 4) + "%";
      });
      chart.setAttribute("aria-label", "Bar chart of live post activity for the last " + range + " days");
    }
    if (analyticsChartTag) analyticsChartTag.textContent = "Live posts";

    if (analyticsPlatformRows) {
      const platformCounts = new Map();
      inPeriod.forEach((post) => {
        const names = Array.isArray(post?.platforms) && post.platforms.length
          ? post.platforms.map(String)
          : String(post?.platform || "").split(",").map((part) => part.trim()).filter(Boolean);
        names.forEach((name) => platformCounts.set(name, (platformCounts.get(name) || 0) + 1));
      });
      const sortedPlatforms = [...platformCounts.entries()].sort((a, b) => b[1] - a[1]);
      while (analyticsPlatformRows.firstChild) analyticsPlatformRows.removeChild(analyticsPlatformRows.firstChild);
      if (!sortedPlatforms.length) {
        const empty = document.createElement("div");
        const label = document.createElement("span");
        label.textContent = "No platform data in this period";
        empty.appendChild(label);
        analyticsPlatformRows.appendChild(empty);
      } else {
        const totalPlatformPosts = sortedPlatforms.reduce((sum, entry) => sum + entry[1], 0);
        sortedPlatforms.forEach(([name, count]) => {
          const pct = totalPlatformPosts ? Math.round((count / totalPlatformPosts) * 100) : 0;
          const row = document.createElement("div");
          const label = document.createElement("span");
          label.textContent = name;
          const value = document.createElement("strong");
          value.textContent = count + " (" + pct + "%)";
          row.append(label, value);
          const track = document.createElement("div");
          track.className = "progress-track";
          const fill = document.createElement("span");
          fill.style.width = pct + "%";
          track.appendChild(fill);
          analyticsPlatformRows.append(row, track);
        });
      }
    }

    if (analyticsTopPostsBody) {
      const recent = [...inPeriod].sort((a, b) => (analyticsActivityDate(b) || 0) - (analyticsActivityDate(a) || 0)).slice(0, 5);
      while (analyticsTopPostsBody.firstChild) analyticsTopPostsBody.removeChild(analyticsTopPostsBody.firstChild);
      if (!recent.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.textContent = "No posts in the last " + range + " days";
        tr.appendChild(td);
        analyticsTopPostsBody.appendChild(tr);
      } else {
        const statusLabels = { draft: "Draft", scheduled: "Scheduled", published: "Published", failed: "Needs attention" };
        recent.forEach((post) => {
          const tr = document.createElement("tr");
          const postCell = document.createElement("td");
          const rawCaption = String(post?.caption || post?.title || "").trim() || "(Untitled post)";
          const titleText = rawCaption.length > 72 ? rawCaption.slice(0, 71) + "…" : rawCaption;
          if (post?.post_id) {
            const link = document.createElement("a");
            link.href = "content-planner.html?post_id=" + encodeURIComponent(String(post.post_id)) + "#calendar-post-composer";
            const strong = document.createElement("strong");
            strong.textContent = titleText;
            link.appendChild(strong);
            postCell.appendChild(link);
          } else {
            const strong = document.createElement("strong");
            strong.textContent = titleText;
            postCell.appendChild(strong);
          }
          const brandCell = document.createElement("td");
          brandCell.textContent = analyticsBrandNamesById.get(String(post?.brand_id || "")) || "Workspace brand";
          const statusCell = document.createElement("td");
          const pill = document.createElement("span");
          pill.className = "status-pill";
          pill.textContent = statusLabels[analyticsStatusOf(post)] || "Draft";
          statusCell.appendChild(pill);
          const updatedCell = document.createElement("td");
          const when = analyticsActivityDate(post);
          updatedCell.textContent = Number.isNaN(when)
            ? "Not set"
            : formatWorkspaceStamp(new Date(when).toISOString(), resolvePostTimeZone(post, analyticsBrandTimezonesById), { dateOnly: true });
          tr.append(postCell, brandCell, statusCell, updatedCell);
          analyticsTopPostsBody.appendChild(tr);
        });
      }
    }
  };
  const loadLiveAnalytics = async () => {
    if (!analyticsPublishedNode || !window.SMMApi || typeof window.SMMApi.readSession !== "function" || typeof window.SMMApi.listPosts !== "function") return;
    const activeSession = window.SMMApi.readSession();
    if (!activeSession?.token) return;
    if (typeof window.SMMApi.listBrands === "function") {
      try {
        const brandResult = await window.SMMApi.listBrands(activeSession.token);
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(brandResult?.code)) { window.location.replace("login.html"); return; }
        if (brandResult?.ok && Array.isArray(brandResult.brands)) {
          brandResult.brands.forEach((brand) => {
            if (brand?.brand_id && brand?.brand_name) analyticsBrandNamesById.set(String(brand.brand_id), String(brand.brand_name));
            if (brand?.brand_id && brand?.timezone) analyticsBrandTimezonesById.set(String(brand.brand_id), String(brand.timezone));
          });
        }
      } catch (_) {}
    }
    try {
      const postResult = await window.SMMApi.listPosts(activeSession.token, { limit: 100 });
      if (!postResult?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(postResult?.code)) { window.location.replace("login.html"); return; }
        announce(postResult?.message || "Could not load analytics from the TEST API. Showing preview layout; no data has been changed.");
        return;
      }
      liveAnalyticsPosts = Array.isArray(postResult.posts) ? postResult.posts : [];
      renderLiveAnalytics(reportRange ? Number(reportRange.value) : 30);
      const previewBanner = document.querySelector(".preview-banner");
      if (previewBanner) previewBanner.textContent = "Live workspace analytics: counts are derived from your TEST API posts in the selected period. Reach and engagement are not shown because no platform metrics are connected yet.";
    } catch (_) {
      announce("Could not reach the TEST backend to load analytics. Showing preview layout; no data has been changed.");
    }
  };
  if (reportRange) {
    const chart = document.querySelector(".bar-chart");
    const axisLabels = chart ? [...chart.querySelectorAll(".chart-axis span")] : [];
    const updateReportRange = () => {
      const range = Number(reportRange.value);
      const labels = range === 7 ? ["Day 1", "Day 3", "Day 5", "Day 7"] : range === 90 ? ["Days 1–22", "Days 23–45", "Days 46–68", "Days 69–90"] : ["Week 1", "Week 2", "Week 3", "Week 4"];
      axisLabels.forEach((label, index) => { label.textContent = labels[index] || ""; });
      if (Array.isArray(liveAnalyticsPosts)) {
        renderLiveAnalytics(range);
        if (chart) chart.setAttribute("aria-label", "Bar chart of live post activity for the last " + range + " days");
        announce("Showing live workspace post counts for the last " + range + " days.");
      } else {
        if (chart) chart.setAttribute("aria-label", "Illustrative sample post chart for the last " + range + " days");
        announce("Reporting period changed to the last " + range + " days. Charts and metrics remain sample data until live posts load.");
      }
    };
    reportRange.addEventListener("change", updateReportRange);
  }

  const approvalRows = [...document.querySelectorAll("[data-approval-row]")];
  const approvalSearch = document.querySelector("#approval-search");
  const approvalEmpty = document.querySelector("#approval-empty");
  const filterApprovals = () => {
    const term = (approvalSearch?.value || "").trim().toLowerCase();
    let visible = 0;
    approvalRows.forEach((row) => {
      row.hidden = !row.textContent.toLowerCase().includes(term);
      if (!row.hidden) visible += 1;
    });
    if (approvalEmpty) approvalEmpty.hidden = visible > 0;
  };
  approvalSearch?.addEventListener("input", filterApprovals);
  document.querySelectorAll("[data-approval-action]").forEach((button) => button.addEventListener("click", () => {
    const row = button.closest("[data-approval-row]");
    if (!row) return;
    const name = row.querySelector("td strong")?.textContent || "Sample applicant";
    const action = button.dataset.approvalAction;
    row.querySelector("td:last-child").innerHTML = '<span class="status-pill ' + (action === "approved" ? "status-pill--green" : "status-pill--red") + '">' + (action === "approved" ? "Approved in preview" : "Rejected in preview") + '</span>';
    row.dataset.reviewed = "true";
    const count = document.querySelector("#approval-count");
    if (count) count.textContent = String(approvalRows.filter((item) => !item.dataset.reviewed).length);
    announce(name + " marked " + action + " in this local preview only. No real account was changed.");
  }));
  updateUnreadCount(); filterQueue(); filterNotifications(); filterApprovals();
  await Promise.all([loadLiveQueue(), loadLiveNotifications(), loadLiveAnalytics()]);
};
document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.workspaceDemo);