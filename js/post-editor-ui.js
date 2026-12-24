"use strict";
window.SMMPageInitializers = window.SMMPageInitializers || {};
window.SMMPageInitializers.postEditor = function () {
  const root = document.querySelector("#main-content");
  if (!root || root.dataset.postEditorInitialized === "true") return;
  root.dataset.postEditorInitialized = "true";

  const caption = root.querySelector("#post-caption");
  const captionCount = root.querySelector("#caption-count");
  const previewCaption = root.querySelector("#preview-caption");
  const brand = root.querySelector("#post-brand");
  const platform = root.querySelector("#post-platform");
  const hashtags = root.querySelector("#post-hashtags");
  const schedule = root.querySelector("#post-schedule");
  const mediaInput = root.querySelector("#post-media");
  const mediaPreview = root.querySelector("#post-media-preview");
  let mediaPreviewUrl = "";
  const searchParams = new URLSearchParams(window.location.search);
  const requestedPostId = String(searchParams.get("post_id") || "").trim();
  let activePostId = "";
  if (schedule) {
    const requestedDate = searchParams.get("date");
    if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) schedule.value = requestedDate + "T09:00";
  }
  const mediaUploadFeedback = root.querySelector("#post-media-upload-feedback");
  const ALLOWED_MEDIA_TYPES = new Set([
    "image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm"
  ]);
  const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
  let isUploadingMedia = false;

  const announceMediaUpload = (message, isError = false) => {
    if (mediaUploadFeedback) {
      mediaUploadFeedback.textContent = message;
      mediaUploadFeedback.classList.toggle("is-error", Boolean(isError));
    } else if (libraryMediaFeedback) {
      libraryMediaFeedback.textContent = message;
      libraryMediaFeedback.classList.toggle("is-error", Boolean(isError));
    }
  };

  const renderLocalFilePreview = (file) => {
    if (!mediaPreview) return;
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    mediaPreviewUrl = "";
    mediaPreview.replaceChildren();
    if (!file) {
      mediaPreview.textContent = "No file selected";
      return;
    }
    if (typeof URL.createObjectURL === "function") {
      mediaPreviewUrl = URL.createObjectURL(file);
      if (file.type.startsWith("image/")) {
        const image = document.createElement("img");
        image.src = mediaPreviewUrl;
        image.alt = file.name;
        image.style.maxWidth = "100%";
        image.style.maxHeight = "240px";
        image.style.objectFit = "contain";
        mediaPreview.append(image);
      } else if (file.type.startsWith("video/")) {
        const video = document.createElement("video");
        video.src = mediaPreviewUrl;
        video.controls = true;
        video.style.maxWidth = "100%";
        video.style.maxHeight = "240px";
        mediaPreview.append(video);
      }
    }
    const label = document.createElement("small");
    label.textContent = file.name + " · " + Math.max(1, Math.round(file.size / 1024)) + " KB";
    mediaPreview.append(label);
  };

  mediaInput?.addEventListener("change", () => {
    const file = mediaInput.files?.[0];
    if (!libraryMediaList) {
      renderLocalFilePreview(file);
      return;
    }
    mediaInput.value = "";
    if (!file) return;
    if (isUploadingMedia) {
      announceMediaUpload("An upload is already in progress. Please wait.", true);
      return;
    }
    if (selectedMediaIds.length >= 10) {
      announceMediaUpload("You can attach up to 10 media items per post.", true);
      return;
    }
    const mimeType = String(file.type || "").toLowerCase();
    if (!ALLOWED_MEDIA_TYPES.has(mimeType)) {
      announceMediaUpload("Unsupported file type. Use JPEG, PNG, WebP, GIF, MP4, or WebM.", true);
      return;
    }
    if (!file.size) {
      announceMediaUpload("Selected file is empty.", true);
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      announceMediaUpload("File exceeds the 8 MB upload limit.", true);
      return;
    }
    const token = sessionToken();
    if (!token || typeof window.SMMApi?.uploadMedia !== "function") {
      announceMediaUpload("Sign in to upload and attach media.", true);
      return;
    }

    isUploadingMedia = true;
    mediaInput.disabled = true;
    renderLocalFilePreview(file);
    announceMediaUpload("Uploading " + file.name + "…");

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = await window.SMMApi.uploadMedia(token, {
          file_name: file.name,
          mime_type: mimeType,
          base64_data: String(reader.result || "")
        });
        if (!result?.ok) {
          if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
            announceMediaUpload("Your session has expired. Please sign in again.", true);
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
          isUploadingMedia = false;
          announceMediaUpload(uploadErrors[result?.code] || result?.message || result?.code || "Upload failed.", true);
          renderSelectedMediaPreview();
          return;
        }

        const uploadedItem = result.media || null;
        const uploadedId = String(uploadedItem?.media_id || "").trim();
        if (uploadedId) {
          if (!libraryMediaItems.some((entry) => String(entry?.media_id || "") === uploadedId)) {
            libraryMediaItems.unshift(uploadedItem);
          }
          if (!selectedMediaIds.includes(uploadedId) && selectedMediaIds.length < 10) {
            selectedMediaIds.push(uploadedId);
          }
        }

        if (activePostId && uploadedId && typeof window.SMMApi.replacePostMedia === "function") {
          announceMediaUpload("Uploaded " + file.name + ". Attaching to draft…");
          const attachResult = await window.SMMApi.replacePostMedia(token, activePostId, selectedMediaIds);
          if (!attachResult?.ok) {
            if (["SESSION_INVALID", "SESSION_MISSING"].includes(attachResult?.code)) {
              announceMediaUpload("Your session has expired. Please sign in again.", true);
              window.location.assign("login.html");
              return;
            }
            announceMediaUpload(
              "Uploaded " + file.name + ", but could not attach to draft: " + (attachResult?.message || attachResult?.code || "Attachment failed."),
              true
            );
          } else {
            announceMediaUpload("Uploaded " + file.name + " and attached to this draft.");
          }
        } else {
          announceMediaUpload("Uploaded " + file.name + " and attached to this post.");
        }

        if (typeof window.CustomEvent === "function") {
          window.dispatchEvent(new window.CustomEvent("smm:media-updated", {
            detail: { action: "uploaded", media: uploadedItem }
          }));
        }
        isUploadingMedia = false;
        renderLibraryMedia();
        renderSelectedMediaPreview();
      } catch (_) {
        isUploadingMedia = false;
        announceMediaUpload("Upload failed. Please try again.", true);
        renderSelectedMediaPreview();
      } finally {
        isUploadingMedia = false;
        mediaInput.disabled = false;
      }
    };
    reader.onerror = () => {
      isUploadingMedia = false;
      mediaInput.disabled = false;
      announceMediaUpload("Could not read the selected file.", true);
      renderSelectedMediaPreview();
    };
    reader.readAsDataURL(file);
  });
  const feedback = root.querySelector(".post-form .form-feedback");
  const brandHelp = root.querySelector("#post-brand-help");
  const platformHelp = root.querySelector("#post-platform-help");
  const timezoneHelp = root.querySelector("#schedule-timezone");
  const previewBrand = root.querySelector("#preview-brand");
  const previewPlatform = root.querySelector("#preview-platform");
  const previewTags = root.querySelector("#preview-tags");
  const form = root.querySelector("[data-post-preview-form]");
  const saveDraftButton = root.querySelector("#post-save-draft");
  const scheduleSaveButton = root.querySelector("#post-schedule-save");
  const draftsRefreshButton = root.querySelector("#post-drafts-refresh");
  const draftsFeedback = root.querySelector("#post-drafts-feedback");
  const draftsList = root.querySelector("#post-drafts-list");
  const libraryMediaList = root.querySelector("#post-library-media-list");
  const libraryMediaRefreshButton = root.querySelector("#post-library-media-refresh");
  const libraryMediaFeedback = root.querySelector("#post-library-media-feedback");
  const brandNames = new Map();
  let libraryMediaItems = [];
  let selectedMediaIds = [];
  let connectedAccounts = [];
  let loadedTargetConnectionIds = [];

  const announce = (message, isError = false) => {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", Boolean(isError));
  };
  const announceDrafts = (message, isError = false) => {
    if (!draftsFeedback) return;
    draftsFeedback.textContent = message;
    draftsFeedback.classList.toggle("is-error", Boolean(isError));
  };
  const announceLibraryMedia = (message, isError = false) => {
    if (!libraryMediaFeedback) return;
    libraryMediaFeedback.textContent = message;
    libraryMediaFeedback.classList.toggle("is-error", Boolean(isError));
  };
  const setBusy = (button, busy, label) => {
    if (!button) return;
    if (busy) {
      button.dataset.originalText = button.textContent;
      button.disabled = true;
      button.textContent = label;
    } else {
      button.disabled = false;
      if (button.dataset.originalText) {
        button.textContent = button.dataset.originalText;
        delete button.dataset.originalText;
      }
    }
  };
  const makeText = (tag, value, className) => {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const syncBrandLockState = () => {
    if (!brand) return;
    brand.disabled = Boolean(activePostId && brand.value);
  };
  const sessionToken = () => window.SMMApi?.readSession()?.token || "";
  const setBrandOptions = (items, placeholder) => {
    if (!brand) return;
    brandNames.clear();
    brand.replaceChildren();
    const first = document.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    brand.append(first);
    items.forEach((item) => {
      if (!item || !item.brand_id || !item.brand_name) return;
      brandNames.set(String(item.brand_id), String(item.brand_name));
      const option = document.createElement("option");
      option.value = String(item.brand_id);
      option.textContent = String(item.brand_name);
      option.dataset.timezone = String(item.timezone || "Asia/Kolkata");
      brand.append(option);
    });
  };
  const getSelectedOption = (selectEl) => {
    if (!selectEl) return null;
    if (selectEl.selectedOptions && selectEl.selectedOptions[0]) return selectEl.selectedOptions[0];
    const items = [...(selectEl.options || selectEl.children || [])];
    return items.find((opt) => String(opt.value) === String(selectEl.value || "")) || null;
  };
  const formatPlatformLabel = (conn) => {
    const rawPlatform = String(conn?.platform || "").trim();
    const platformName = rawPlatform
      ? rawPlatform.charAt(0).toUpperCase() + rawPlatform.slice(1).toLowerCase()
      : "Social";
    const displayName = String(conn?.account_display_name || conn?.platform_account_id || "").trim();
    const base = displayName ? platformName + " · " + displayName : platformName;
    if (conn?.publishing_eligible === false) {
      return base + " (Ineligible: " + String(conn?.publishing_eligibility_reason || "Check permissions") + ")";
    }
    return base;
  };
  const setPlatformOptions = (selectedBrandId, preferredConnectionId = "") => {
    if (!platform) return;
    const brandKey = String(selectedBrandId || "").trim();
    const matching = connectedAccounts.filter((conn) => {
      if (!conn || !conn.social_connection_id) return false;
      if (String(conn.connection_status || "connected").toLowerCase() !== "connected") return false;
      return !brandKey || String(conn.brand_id || "") === brandKey;
    });
    const currentVal = preferredConnectionId !== undefined
      ? String(preferredConnectionId)
      : String(platform.value || "");
    platform.replaceChildren();
    const first = document.createElement("option");
    first.value = "";
    if (!window.SMMApi || typeof window.SMMApi.listSocialConnections !== "function") {
      first.textContent = "Connected destinations unavailable";
      platform.append(first);
      platform.value = "";
      platform.disabled = true;
      return;
    }
    if (!brandKey) {
      first.textContent = "Choose a brand first";
      platform.append(first);
      platform.value = "";
      platform.disabled = true;
      if (platformHelp) platformHelp.textContent = "Choose a brand to see its connected social destinations.";
      return;
    }
    if (!matching.length) {
      first.textContent = "No connected destination for this brand";
      platform.append(first);
      platform.value = "";
      platform.disabled = true;
      if (platformHelp) {
        platformHelp.textContent = "No connected social account for this brand yet. ";
        const link = document.createElement("a");
        link.href = "brand-management.html#brand-social-connect-title";
        link.textContent = "Connect in Brands";
        platformHelp.append(link);
      }
      return;
    }
    first.textContent = "No destination selected (draft only)";
    platform.append(first);
    matching.forEach((conn) => {
      const option = document.createElement("option");
      option.value = String(conn.social_connection_id);
      option.textContent = formatPlatformLabel(conn);
      if (conn.publishing_eligible === false) {
        option.disabled = true;
      }
      platform.append(option);
    });
    platform.disabled = false;
    const hasMatch = matching.some((conn) =>
      String(conn.social_connection_id) === currentVal && conn.publishing_eligible !== false
    );
    platform.value = hasMatch ? currentVal : "";
    if (platformHelp) {
      platformHelp.textContent = matching.length + " connected destination(s) available for this brand.";
    }
  };
  const render = () => {
    if (captionCount && caption) captionCount.textContent = String(caption.value.length);
    if (previewCaption && caption) previewCaption.textContent = caption.value.trim() || "Your post caption will appear here as you write.";
    const selected = getSelectedOption(brand);
    if (previewBrand && brand) previewBrand.textContent = selected?.textContent || "Choose a brand";
    const selectedPlatformOpt = getSelectedOption(platform);
    if (previewPlatform) {
      previewPlatform.textContent = (platform?.value && selectedPlatformOpt?.textContent)
        ? selectedPlatformOpt.textContent
        : "No connected destination selected";
    }
    if (previewTags && hashtags) previewTags.textContent = hashtags.value.trim();
    if (timezoneHelp) {
      const tz = selected?.dataset.timezone;
      timezoneHelp.textContent = tz
        ? "Selected brand timezone: " + tz + ". Schedule timestamps are stored in UTC."
        : "Select a brand to view its timezone.";
    }
  };

  [caption, brand, platform, hashtags].forEach((element) => {
    element?.addEventListener("input", render);
    element?.addEventListener("change", render);
  });
  brand?.addEventListener("change", () => {
    setPlatformOptions(brand.value, "");
    render();
  });
  render();

  async function loadBrands() {
    if (!window.SMMApi) {
      setBrandOptions([], "Brand service unavailable");
      if (brandHelp) brandHelp.textContent = "The API client did not load. Refresh and try again.";
      return;
    }
    const token = sessionToken();
    if (!token) {
      setBrandOptions([], "Sign in to load brands");
      if (brandHelp) brandHelp.textContent = "Your session is missing. Please sign in again.";
      announce("Your session is missing. Please sign in again.", true);
      return;
    }
    setBrandOptions([], "Loading your brands…");
    try {
      const result = await window.SMMApi.listBrands(token);
      if (!result?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
          announce("Your session has expired. Please sign in again.", true);
          window.location.assign("login.html");
          return;
        }
        setBrandOptions([], "Brands could not be loaded");
        if (brandHelp) brandHelp.textContent = "Workspace brand data is unavailable. Retry by refreshing this page.";
        announce(result?.message || result?.code || "Could not load brands.", true);
        return;
      }
      const brands = Array.isArray(result.brands) ? result.brands : [];
      setBrandOptions(brands, brands.length ? "Choose a brand" : "No brands found");
      if (brandHelp) {
        brandHelp.textContent = brands.length
          ? brands.length + " brand(s) loaded from your workspace."
          : "Create a brand before preparing a post. Go to Brand Management.";
        if (!brands.length) {
          const link = document.createElement("a");
          link.href = "brand-management.html";
          link.textContent = " Open Brands";
          brandHelp.append(link);
        }
      }
      announce(brands.length ? "Your workspace brands are ready." : "No brands found. Create a brand first.", !brands.length);
      setPlatformOptions(brand?.value || "", "");
      render();
    } catch (error) {
      setBrandOptions([], "Brand service unavailable");
      if (brandHelp) brandHelp.textContent = "Could not reach the workspace backend. Your session has been retained; refresh to retry.";
      announce("Could not load brands from the workspace backend. No data was changed.", true);
    }
  }

  async function loadSocialConnections() {
    if (!platform || !window.SMMApi || typeof window.SMMApi.listSocialConnections !== "function") {
      setPlatformOptions(brand?.value || "", "");
      return;
    }
    const token = sessionToken();
    if (!token) return;
    try {
      const result = await window.SMMApi.listSocialConnections(token);
      if (!result?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
          window.location.assign("login.html");
          return;
        }
        connectedAccounts = [];
      } else {
        connectedAccounts = Array.isArray(result.connections) ? result.connections : [];
      }
    } catch (error) {
      connectedAccounts = [];
    }
    setPlatformOptions(brand?.value || "", "");
    render();
  }

  function formatDestinationSummary(post) {
    const targets = Array.isArray(post?.targets) ? post.targets : [];
    if (targets.length) {
      return targets.map((t) => {
        const p = String(t?.platform || "").trim();
        const label = p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : "";
        const d = String(t?.account_display_name || "").trim();
        return label && d ? label + " · " + d : (d || label || "Connected destination");
      }).join(", ");
    }
    const targetIds = Array.isArray(post?.target_connection_ids) ? post.target_connection_ids : [];
    if (targetIds.length) {
      const labels = targetIds.map((id) => {
        const conn = connectedAccounts.find((c) => String(c?.social_connection_id || "") === String(id));
        return conn ? formatPlatformLabel(conn) : "";
      }).filter(Boolean);
      if (labels.length) return labels.join(", ");
    }
    return "";
  }

  function applyPostToEditor(match, options = {}) {
    if (!match) return;
    if (brand && match.brand_id) {
      const targetBrandId = String(match.brand_id);
      const matchingOption = [...(brand.options || brand.children || [])].find((opt) => String(opt.value) === targetBrandId);
      if (matchingOption) brand.value = targetBrandId;
    }
    if (caption) caption.value = String(match.caption || "");
    if (hashtags) hashtags.value = "";
    const rawSchedule = match.scheduled_at_utc || match.scheduled_at;
    if (schedule) {
      schedule.value = rawSchedule
        ? formatScheduleInput(rawSchedule, match.timezone || resolveBrandTimeZone())
        : "";
    }
    selectedMediaIds = Array.isArray(match.media_ids)
      ? [...new Set(match.media_ids.map((id) => String(id || "").trim()).filter(Boolean))].slice(0, 10)
      : [];
    loadedTargetConnectionIds = Array.isArray(match.target_connection_ids)
      ? match.target_connection_ids.map((id) => String(id || "").trim()).filter(Boolean)
      : (Array.isArray(match.targets)
        ? match.targets.map((t) => String(t?.social_connection_id || "").trim()).filter(Boolean)
        : []);
    setPlatformOptions(brand?.value || match.brand_id || "", loadedTargetConnectionIds[0] || "");
    renderLibraryMedia();
    renderSelectedMediaPreview();
    render();
    const postStatus = String(match.status || "").trim().toLowerCase();
    const isEditable = !match.deleted_at && !["published", "publishing", "deleted"].includes(postStatus);
    if (isEditable) {
      activePostId = String(match.post_id || "");
      syncBrandLockState();
      announce("Editing saved draft. Save draft updates this same post without creating a duplicate.");
    } else {
      activePostId = "";
      syncBrandLockState();
      announce("Loaded " + (postStatus || "archived") + " post into editor. Saving creates a new draft copy because this post can no longer be edited.");
    }
    if (options.focusEditor) {
      const composer = document.querySelector("#calendar-post-composer");
      if (composer) {
        composer.hidden = false;
        composer.scrollIntoView?.({ behavior: "smooth", block: "start" });
      }
      caption?.focus?.({ preventScroll: true });
    }
  }

  function renderDrafts(posts) {
    if (!draftsList) return;
    draftsList.replaceChildren();
    if (!posts.length) {
      draftsList.append(makeText("p", "No saved drafts yet. Compose a post above and select Save draft.", "panel-muted"));
      return;
    }
    posts.forEach((post) => {
      const postId = String(post?.post_id || "").trim();
      const item = document.createElement("article");
      item.className = "post-draft-item";
      if (postId) item.dataset.postId = postId;
      const head = document.createElement("div");
      head.className = "post-draft-head";
      const brandLabel = brandNames.get(String(post.brand_id || "")) || "Brand " + String(post.brand_id || "unknown");
      head.append(makeText("strong", brandLabel));
      const rawStatus = String(post.status || "draft").trim().toLowerCase();
      const statusLabel = rawStatus ? rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1) : "Draft";
      head.append(makeText("span", statusLabel, "post-draft-badge"));
      item.append(head);

      const text = String(post.caption || "").trim() || "(Empty caption)";
      item.append(makeText("p", text, "post-draft-caption"));

      const meta = document.createElement("div");
      meta.className = "post-draft-meta";
      meta.append(makeText("span", "Type: " + String(post.content_type || "text")));
      const destinationSummary = formatDestinationSummary(post);
      if (destinationSummary) {
        meta.append(makeText("span", "Destination: " + destinationSummary));
      }
      meta.append(makeText("span", "Timezone: " + String(post.timezone || "Asia/Kolkata")));
      const stamp = post.status === "scheduled" && (post.scheduled_at_utc || post.scheduled_at)
        ? (post.scheduled_at_utc || post.scheduled_at)
        : (post.updated_at || post.created_at);
      if (stamp) {
        const postTz = String(post.timezone || "Asia/Kolkata").trim();
        const formatted = formatZonedLabel(stamp, postTz);
        const prefix = post.status === "scheduled" && (post.scheduled_at_utc || post.scheduled_at)
          ? "Scheduled: "
          : "Updated: ";
        meta.append(makeText("span", prefix + formatted));
      }
      item.append(meta);

      if (postId) {
        const actions = document.createElement("div");
        actions.className = "post-draft-actions";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "button-secondary";
        editBtn.textContent = "Edit draft";
        editBtn.setAttribute("data-draft-edit", postId);
        editBtn.addEventListener("click", () => {
          applyPostToEditor(post, { focusEditor: true });
          announceDrafts("Editing saved draft in the composer above.");
        });
        actions.append(editBtn);

        if (typeof window.SMMApi?.deletePost === "function" && !["published", "publishing"].includes(rawStatus)) {
          const deleteBtn = document.createElement("button");
          deleteBtn.type = "button";
          deleteBtn.className = "button-secondary";
          deleteBtn.textContent = "Delete";
          deleteBtn.setAttribute("data-draft-delete", postId);

          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "button-secondary";
          cancelBtn.textContent = "Cancel";
          cancelBtn.hidden = true;

          const resetPrompt = () => {
            delete deleteBtn.dataset.confirming;
            deleteBtn.disabled = false;
            deleteBtn.textContent = "Delete";
            cancelBtn.hidden = true;
            cancelBtn.disabled = false;
          };

          cancelBtn.addEventListener("click", () => {
            resetPrompt();
            announceDrafts("Deletion cancelled.");
          });

          deleteBtn.addEventListener("click", async () => {
            if (deleteBtn.dataset.confirming !== "true") {
              deleteBtn.dataset.confirming = "true";
              deleteBtn.textContent = "Confirm delete";
              cancelBtn.hidden = false;
              announceDrafts("Click Confirm delete to permanently remove this draft.");
              return;
            }
            const token = sessionToken();
            if (!token) {
              announceDrafts("Your session is missing. Please sign in again.", true);
              window.location.assign("login.html");
              return;
            }
            deleteBtn.disabled = true;
            cancelBtn.disabled = true;
            deleteBtn.textContent = "Deleting…";
            try {
              const delResult = await window.SMMApi.deletePost(token, postId);
              if (!delResult?.ok) {
                if (["SESSION_INVALID", "SESSION_MISSING"].includes(delResult?.code)) {
                  announceDrafts("Your session has expired. Please sign in again.", true);
                  window.location.assign("login.html");
                  return;
                }
                const errorMessages = {
                  POST_NOT_FOUND: "This draft was already removed or could not be found.",
                  POST_NOT_DELETABLE: "Published or in-flight posts cannot be deleted.",
                  POST_PUBLISH_IN_PROGRESS: "This post is currently publishing and cannot be deleted.",
                  TRY_AGAIN: "Workspace is busy. Please try deleting again."
                };
                announceDrafts(errorMessages[delResult?.code] || delResult?.message || delResult?.code || "Could not delete draft.", true);
                resetPrompt();
                return;
              }
              if (activePostId === postId) {
                activePostId = "";
                syncBrandLockState();
                if (caption) caption.value = "";
                if (hashtags) hashtags.value = "";
                if (schedule) schedule.value = "";
                selectedMediaIds = [];
                loadedTargetConnectionIds = [];
                setPlatformOptions(brand?.value || "", "");
                renderLibraryMedia();
                renderSelectedMediaPreview();
                render();
                announce("The open draft was deleted.");
              }
              if (typeof window.CustomEvent === "function") {
                window.dispatchEvent(new window.CustomEvent("smm:post-deleted", {
                  detail: { post_id: postId }
                }));
              }
              await loadDrafts();
              announceDrafts("Draft deleted.");
            } catch (error) {
              announceDrafts("Could not reach the TEST backend. The draft was not deleted.", true);
              resetPrompt();
            }
          });

          actions.append(deleteBtn, cancelBtn);
        }

        item.append(actions);
      }
      draftsList.append(item);
    });
  }

  function resolveContentType() {
    if (selectedMediaIds.length > 1) return "carousel";
    if (selectedMediaIds.length === 1) {
      const item = libraryMediaItems.find((entry) => String(entry?.media_id || "") === selectedMediaIds[0]);
      return String(item?.media_type || "").toLowerCase() === "video" ? "video" : "image";
    }
    return "text";
  }

  function renderSelectedMediaPreview() {
    if (!mediaPreview || isUploadingMedia || (!libraryMediaList && mediaInput && mediaInput.files && mediaInput.files.length > 0)) return;
    mediaPreview.replaceChildren();
    if (!selectedMediaIds.length) {
      mediaPreview.append(
        makeText("span", "▧"),
        makeText("p", "Media preview area"),
        makeText("small", "No file selected")
      );
      return;
    }
    const labels = selectedMediaIds.map((id) => {
      const found = libraryMediaItems.find((item) => String(item?.media_id || "") === id);
      return found ? String(found.file_name || id) : id;
    });
    mediaPreview.append(
      makeText("p", selectedMediaIds.length + " workspace media item(s) attached"),
      makeText("small", labels.join(", ") + " (detaching keeps files in your Media library)")
    );
  }

  function renderLibraryMedia() {
    if (!libraryMediaList) return;
    libraryMediaList.replaceChildren();
    if (!libraryMediaItems.length) {
      libraryMediaList.append(makeText("p", "No available workspace media found.", "panel-muted"));
      return;
    }
    libraryMediaItems.forEach((item) => {
      const mediaId = String(item?.media_id || "").trim();
      if (!mediaId) return;
      const isSelected = selectedMediaIds.includes(mediaId);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "post-library-media__item";
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("data-media-select", mediaId);
      btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
      btn.append(makeText("strong", String(item.file_name || "Untitled media")));
      const sizeKb = Math.max(1, Math.round((Number(item.size_bytes) || 0) / 1024));
      const actionHint = isSelected ? " · Attached (click to detach)" : " · Click to attach";
      btn.append(makeText("small", String(item.media_type || "file") + " · " + sizeKb + " KB" + actionHint));
      btn.addEventListener("click", () => {
        const idx = selectedMediaIds.indexOf(mediaId);
        if (idx >= 0) {
          selectedMediaIds.splice(idx, 1);
          announceLibraryMedia("Detached from this draft. The original file remains in your Media library.");
        } else {
          if (selectedMediaIds.length >= 10) {
            announceLibraryMedia("You can attach up to 10 media items per post.", true);
            return;
          }
          selectedMediaIds.push(mediaId);
          announceLibraryMedia(selectedMediaIds.length + " media item(s) attached to this post.");
        }
        renderLibraryMedia();
        renderSelectedMediaPreview();
      });
      libraryMediaList.append(btn);
    });
  }

  async function loadLibraryMedia() {
    if (!libraryMediaList) return;
    if (!window.SMMApi || typeof window.SMMApi.listMedia !== "function") {
      announceLibraryMedia("Media Library service unavailable.");
      return;
    }
    const token = sessionToken();
    if (!token) {
      announceLibraryMedia("Sign in to load workspace media.");
      return;
    }
    setBusy(libraryMediaRefreshButton, true, "Refreshing…");
    announceLibraryMedia("Loading workspace media…");
    try {
      const result = await window.SMMApi.listMedia(token, { limit: 50 });
      if (!result?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
          announceLibraryMedia("Your session has expired. Please sign in again.", true);
          window.location.assign("login.html");
          return;
        }
        announceLibraryMedia(result?.message || result?.code || "Could not load workspace media.", true);
        return;
      }
      const items = Array.isArray(result.media) ? result.media : [];
      libraryMediaItems = items.filter((item) => {
        const status = String(item?.status || "").toLowerCase();
        const retention = String(item?.retention_status || "").toLowerCase();
        return status === "available" && retention !== "protected";
      });
      renderLibraryMedia();
      renderSelectedMediaPreview();
      announceLibraryMedia(libraryMediaItems.length
        ? libraryMediaItems.length + " workspace media item(s) available."
        : "No available workspace media found.");
    } catch (error) {
      announceLibraryMedia("Could not reach the TEST backend to load workspace media.", true);
    } finally {
      setBusy(libraryMediaRefreshButton, false);
    }
  }

  async function loadDrafts() {
    if (!draftsList) return;
    if (!window.SMMApi || typeof window.SMMApi.listPosts !== "function") {
      draftsList.replaceChildren(makeText("p", "Draft service unavailable.", "panel-muted"));
      return;
    }
    const token = sessionToken();
    if (!token) {
      draftsList.replaceChildren(makeText("p", "Sign in to load your saved drafts.", "panel-muted"));
      return;
    }
    setBusy(draftsRefreshButton, true, "Refreshing…");
    announceDrafts("Loading saved drafts…");
    try {
      const result = await window.SMMApi.listPosts(token, { status: "draft", limit: 20 });
      if (!result?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
          announceDrafts("Your session has expired. Please sign in again.", true);
          window.location.assign("login.html");
          return;
        }
        announceDrafts(result?.message || result?.code || "Could not load saved drafts.", true);
        draftsList.replaceChildren(makeText("p", "Saved drafts could not be loaded.", "panel-muted"));
        return;
      }
      const posts = Array.isArray(result.posts) ? result.posts : [];
      renderDrafts(posts);
      announceDrafts(posts.length ? posts.length + " draft(s) loaded." : "No saved drafts found.");
    } catch (error) {
      announceDrafts("Could not reach the TEST backend. Your session has been retained.", true);
      draftsList.replaceChildren(makeText("p", "Could not reach the TEST backend to load drafts.", "panel-muted"));
    } finally {
      setBusy(draftsRefreshButton, false);
    }
  }

  async function savePost(targetStatus = "draft") {
    const isScheduled = targetStatus === "scheduled";
    const actionButton = isScheduled ? scheduleSaveButton : saveDraftButton;
    const isUpdating = Boolean(activePostId);
    const saveMethod = isUpdating ? window.SMMApi?.updatePost : window.SMMApi?.createPost;
    if (!window.SMMApi || typeof saveMethod !== "function") {
      announce((isScheduled ? "Scheduling" : "Draft saving") + " service is unavailable. Refresh and try again.", true);
      return;
    }
    const token = sessionToken();
    if (!token) {
      announce("Your session is missing. Please sign in again.", true);
      window.location.assign("login.html");
      return;
    }
    const brandId = String(brand?.value || "").trim();
    if (!brandId) {
      announce("Choose a workspace brand before " + (isScheduled ? "scheduling a post." : "saving a draft."), true);
      brand?.focus();
      return;
    }
    const baseCaption = String(caption?.value || "").trim();
    const tags = String(hashtags?.value || "").trim();
    if (!baseCaption && !tags) {
      announce("Write a caption before " + (isScheduled ? "scheduling a post." : "saving a draft."), true);
      caption?.focus();
      return;
    }
    const fullCaption = tags
      ? (baseCaption ? baseCaption + "\n\n" + tags : tags)
      : baseCaption;
    if (fullCaption.length > 5000) {
      announce("Caption and hashtags combined must be 5000 characters or fewer.", true);
      caption?.focus();
      return;
    }

    const timezone = resolveBrandTimeZone();
    let scheduledAtUtc = "";
    let scheduledLocalLabel = "";
    if (isScheduled) {
      const scheduleValue = String(schedule?.value || "").trim();
      if (!scheduleValue) {
        announce("Choose a future date and time before scheduling a post.", true);
        schedule?.focus();
        return;
      }
      scheduledAtUtc = toUtcScheduleIso(scheduleValue, timezone);
      const scheduledMs = scheduledAtUtc ? Date.parse(scheduledAtUtc) : NaN;
      if (!scheduledAtUtc || !Number.isFinite(scheduledMs)) {
        announce("Choose a valid date and time in " + timezone + ".", true);
        schedule?.focus();
        return;
      }
      if (scheduledMs <= Date.now()) {
        announce("The selected schedule date and time must be in the future.", true);
        schedule?.focus();
        return;
      }
      scheduledLocalLabel = formatZonedLabel(scheduledAtUtc, timezone);
    }

    const busyLabel = isScheduled
      ? (isUpdating ? "Updating schedule…" : "Scheduling…")
      : (isUpdating ? "Updating draft…" : "Saving draft…");
    setBusy(actionButton, true, busyLabel);
    announce(isScheduled
      ? (isUpdating ? "Updating scheduled post in your workspace…" : "Scheduling post in your workspace…")
      : (isUpdating ? "Updating draft in your workspace…" : "Saving draft to your workspace…"));

    try {
      const payload = {
        caption: fullCaption,
        content_type: resolveContentType(),
        status: isScheduled ? "scheduled" : "draft",
        timezone
      };
      if (isScheduled) payload.scheduled_at_utc = scheduledAtUtc;

      const result = isUpdating
        ? await window.SMMApi.updatePost(token, activePostId, payload)
        : await window.SMMApi.createPost(token, { brand_id: brandId, ...payload });
      if (!result?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
          announce("Your session has expired. Please sign in again.", true);
          window.location.assign("login.html");
          return;
        }
        const messages = {
          BRAND_NOT_AVAILABLE: "Selected brand is not active or available.",
          POST_NOT_FOUND: "This post could not be found in your workspace.",
          POST_NOT_EDITABLE: "This post can no longer be edited.",
          POST_PUBLISH_IN_PROGRESS: "This post is currently publishing and cannot be edited.",
          INVALID_POST_UPDATE: "No valid post changes were provided.",
          INVALID_POST: "Please check the brand, caption length, and timezone.",
          INVALID_POST_STATUS: "The requested post status is invalid.",
          INVALID_SCHEDULE_TIME: "The selected schedule date and time must be in the future.",
          USER_RESOURCES_NOT_READY: "Your workspace storage is not ready yet.",
          TRY_AGAIN: "Workspace is busy. Please try saving again."
        };
        announce(messages[result?.code] || result?.message || result?.code || "Could not save post.", true);
        return;
      }
      if (!isUpdating && result.post_id) {
        activePostId = String(result.post_id);
        syncBrandLockState();
      }
      const savedPostId = String(result.post_id || activePostId || "");
      if (savedPostId && typeof window.SMMApi.replacePostMedia === "function" && (selectedMediaIds.length > 0 || isUpdating)) {
        const mediaResult = await window.SMMApi.replacePostMedia(token, savedPostId, selectedMediaIds);
        if (!mediaResult?.ok) {
          if (["SESSION_INVALID", "SESSION_MISSING"].includes(mediaResult?.code)) {
            announce("Your session has expired. Please sign in again.", true);
            window.location.assign("login.html");
            return;
          }
          const mediaMessages = {
            INVALID_POST_MEDIA: "Please select between 0 and 10 valid media items.",
            DUPLICATE_MEDIA_ID: "Duplicate media items cannot be attached.",
            POST_NOT_FOUND: "The saved post could not be found for media attachment.",
            POST_MEDIA_NOT_EDITABLE: "Media attachments can no longer be edited on this post.",
            MEDIA_NOT_FOUND: "One or more selected media items could not be found.",
            MEDIA_NOT_AVAILABLE: "One or more selected media items are no longer available.",
            TRY_AGAIN: "Workspace is busy. Please try saving media attachments again."
          };
          announce(mediaMessages[mediaResult?.code] || mediaResult?.message || mediaResult?.code || "Post saved, but media attachments could not be updated.", true);
          return;
        }
      }
      const selectedConnectionId = String(platform?.value || "").trim();
      if (savedPostId && typeof window.SMMApi.replacePostTargets === "function" &&
          (selectedConnectionId || isUpdating || loadedTargetConnectionIds.length > 0)) {
        const nextConnectionIds = selectedConnectionId ? [selectedConnectionId] : [];
        const targetResult = await window.SMMApi.replacePostTargets(token, savedPostId, nextConnectionIds);
        if (!targetResult?.ok) {
          if (["SESSION_INVALID", "SESSION_MISSING"].includes(targetResult?.code)) {
            announce("Your session has expired. Please sign in again.", true);
            window.location.assign("login.html");
            return;
          }
          const targetMessages = {
            INVALID_POST_TARGET: "Please choose a valid publishing destination.",
            POST_NOT_FOUND: "The saved post could not be found for destination assignment.",
            POST_TARGETS_NOT_EDITABLE: "Publishing destinations can no longer be edited on this post.",
            POST_PUBLISH_IN_PROGRESS: "This post is currently publishing and its destination cannot be changed.",
            SOCIAL_CONNECTION_NOT_AVAILABLE: "The selected social account is disconnected or belongs to another brand.",
            TRY_AGAIN: "Workspace is busy. Please try saving the destination again."
          };
          announce(targetMessages[targetResult?.code] || targetResult?.message || targetResult?.code || "Post saved, but publishing destination could not be updated.", true);
          return;
        }
        loadedTargetConnectionIds = nextConnectionIds;
      }
      announce(isScheduled
        ? (isUpdating
          ? "Scheduled post updated in your workspace for " + scheduledLocalLabel + "."
          : "Post scheduled in your workspace for " + scheduledLocalLabel + ".")
        : (isUpdating ? "Draft updated in your workspace." : "Draft saved to your workspace."));
      if (typeof window.CustomEvent === "function") {
        window.dispatchEvent(new window.CustomEvent(isUpdating ? "smm:post-updated" : "smm:post-created", {
          detail: { post: result.post || null, post_id: result.post_id || activePostId || null }
        }));
      }
      await loadDrafts();
    } catch (error) {
      announce("Could not reach the TEST backend. No " + (isScheduled ? "post was scheduled." : "draft was saved."), true);
    } finally {
      setBusy(actionButton, false);
    }
  }

  saveDraftButton?.addEventListener("click", () => savePost("draft"));
  scheduleSaveButton?.addEventListener("click", () => savePost("scheduled"));
  draftsRefreshButton?.addEventListener("click", loadDrafts);
  libraryMediaRefreshButton?.addEventListener("click", loadLibraryMedia);
  if (typeof window.addEventListener === "function") {
    if (typeof window.__smmCalendarComposerResetHandler === "function" &&
        typeof window.removeEventListener === "function") {
      window.removeEventListener("smm:calendar-composer-reset", window.__smmCalendarComposerResetHandler);
    }
    window.__smmCalendarComposerResetHandler = () => {
      if (root.isConnected === false) return;
      activePostId = "";
      syncBrandLockState();
      if (caption) caption.value = "";
      if (hashtags) hashtags.value = "";
      if (schedule) schedule.value = "";
      selectedMediaIds = [];
      loadedTargetConnectionIds = [];
      setPlatformOptions(brand?.value || "", "");
      renderLibraryMedia();
      renderSelectedMediaPreview();
      render();
      announce("");
    };
    window.addEventListener("smm:calendar-composer-reset", window.__smmCalendarComposerResetHandler);
  }

  root.querySelector("#post-schedule-check")?.addEventListener("click", () => {
    if (!brand?.value) {
      announce("Choose a real workspace brand before checking a schedule.", true);
      brand?.focus();
      return;
    }
    if (!caption?.value.trim()) {
      announce("Write a caption before checking a schedule.", true);
      caption?.focus();
      return;
    }
    if (!schedule?.value) {
      announce("Choose a future date and time to validate the schedule preview. Nothing is scheduled.", true);
      schedule?.focus();
      return;
    }
    const timezone = resolveBrandTimeZone();
    const utcIso = toUtcScheduleIso(schedule.value, timezone);
    const chosenMs = utcIso ? Date.parse(utcIso) : NaN;
    if (!utcIso || !Number.isFinite(chosenMs)) {
      announce("Choose a valid date and time in " + timezone + ". Nothing is scheduled.", true);
      schedule.focus();
      return;
    }
    if (chosenMs <= Date.now()) {
      announce("The selected date and time must be in the future. Nothing is scheduled.", true);
      schedule.focus();
      return;
    }
    announce("Schedule inputs look valid for " + formatZonedLabel(utcIso, timezone) + ". Select Schedule post to save it to your workspace.");
  });

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    render();
    announce("Preview updated. Use Save draft to store this post in your workspace.");
  });

  const resolveBrandTimeZone = () => {
    const selected = getSelectedOption(brand);
    return String(selected?.dataset?.timezone || "Asia/Kolkata").trim() || "Asia/Kolkata";
  };

  const toUtcScheduleIso = (value, timeZone) => {
    if (window.SMMTime && typeof window.SMMTime.zonedInputToUtcIso === "function") {
      return window.SMMTime.zonedInputToUtcIso(value, timeZone);
    }
    const parsed = new Date(String(value || "").trim());
    return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
  };

  const formatZonedLabel = (value, timeZone) => {
    if (window.SMMTime && typeof window.SMMTime.formatZonedDateTime === "function") {
      return window.SMMTime.formatZonedDateTime(value, timeZone);
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value || "") : parsed.toLocaleString();
  };

  const formatScheduleInput = (value, timeZone) => {
    if (!value) return "";
    if (window.SMMTime && typeof window.SMMTime.utcToZonedInput === "function") {
      return window.SMMTime.utcToZonedInput(value, timeZone || resolveBrandTimeZone());
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return [
      parsed.getFullYear(),
      pad(parsed.getMonth() + 1),
      pad(parsed.getDate())
    ].join("-") + "T" + pad(parsed.getHours()) + ":" + pad(parsed.getMinutes());
  };

  async function loadRequestedPost() {
    if (!requestedPostId) return;
    if (!window.SMMApi || typeof window.SMMApi.listPosts !== "function") {
      announce("Post loading service is unavailable. Refresh and try again.", true);
      return;
    }
    const token = sessionToken();
    if (!token) {
      announce("Your session is missing. Please sign in again.", true);
      return;
    }
    announce("Loading post into editor…");
    try {
      const result = await window.SMMApi.listPosts(token, { limit: 100 });
      if (!result?.ok) {
        if (["SESSION_INVALID", "SESSION_MISSING"].includes(result?.code)) {
          announce("Your session has expired. Please sign in again.", true);
          window.location.assign("login.html");
          return;
        }
        announce(result?.message || result?.code || "Could not load the requested post.", true);
        return;
      }
      const posts = Array.isArray(result.posts) ? result.posts : [];
      const match = posts.find((item) => String(item?.post_id || "") === requestedPostId);
      if (!match) {
        announce("Requested post was not found in your workspace.", true);
        return;
      }
      applyPostToEditor(match, { focusEditor: false });
    } catch (error) {
      announce("Could not reach the TEST backend to load the requested post.", true);
    }
  }

  loadBrands().then(async () => {
    await loadSocialConnections();
    await loadLibraryMedia();
    await loadDrafts();
    await loadRequestedPost();
  });
};

document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.postEditor);
