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
  if (schedule) {
    const requestedDate = new URLSearchParams(window.location.search).get("date");
    if (requestedDate && /^\\d{4}-\\d{2}-\\d{2}$/.test(requestedDate)) schedule.value = requestedDate + "T09:00";
  }
  mediaInput?.addEventListener("change", () => {
    if (!mediaPreview) return;
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    mediaPreviewUrl = "";
    mediaPreview.replaceChildren();
    const file = mediaInput.files?.[0];
    if (!file) {
      mediaPreview.textContent = "No file selected";
      return;
    }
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
    const label = document.createElement("small");
    label.textContent = file.name + " · " + Math.max(1, Math.round(file.size / 1024)) + " KB";
    mediaPreview.append(label);
  });
  const feedback = root.querySelector(".post-form .form-feedback");
  const brandHelp = root.querySelector("#post-brand-help");
  const timezoneHelp = root.querySelector("#schedule-timezone");
  const previewBrand = root.querySelector("#preview-brand");
  const previewPlatform = root.querySelector("#preview-platform");
  const previewTags = root.querySelector("#preview-tags");
  const form = root.querySelector("[data-post-preview-form]");

  const announce = (message, isError = false) => {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", Boolean(isError));
  };
  const sessionToken = () => window.SMMApi?.readSession()?.token || "";
  const setBrandOptions = (items, placeholder) => {
    if (!brand) return;
    brand.replaceChildren();
    const first = document.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    brand.append(first);
    items.forEach((item) => {
      if (!item || !item.brand_id || !item.brand_name) return;
      const option = document.createElement("option");
      option.value = String(item.brand_id);
      option.textContent = String(item.brand_name);
      option.dataset.timezone = String(item.timezone || "Asia/Kolkata");
      brand.append(option);
    });
  };
  const render = () => {
    if (captionCount && caption) captionCount.textContent = String(caption.value.length);
    if (previewCaption && caption) previewCaption.textContent = caption.value.trim() || "Your post caption will appear here as you write.";
    if (previewBrand && brand) previewBrand.textContent = brand.selectedOptions[0]?.textContent || "Choose a brand";
    if (previewPlatform) previewPlatform.textContent = "No connected destination selected";
    if (previewTags && hashtags) previewTags.textContent = hashtags.value.trim();
    const selected = brand?.selectedOptions[0];
    if (timezoneHelp) {
      const tz = selected?.dataset.timezone;
      timezoneHelp.textContent = tz
        ? "Selected brand timezone: " + tz + ". The current scheduling preview still uses your browser's local timezone; server-side timezone handling is pending."
        : "Select a brand to view its timezone. Scheduling is not connected yet.";
    }
  };

  [caption, brand, hashtags].forEach((element) => {
    element?.addEventListener("input", render);
    element?.addEventListener("change", render);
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
      render();
    } catch (error) {
      setBrandOptions([], "Brand service unavailable");
      if (brandHelp) brandHelp.textContent = "Could not reach the TEST backend. Your session has been retained; refresh to retry.";
      announce("Could not load brands from the TEST backend. No data was changed.", true);
    }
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
    const chosen = new Date(schedule.value);
    if (Number.isNaN(chosen.getTime()) || chosen.getTime() <= Date.now()) {
      announce("The selected date and time must be in the future. Nothing is scheduled.", true);
      schedule.focus();
      return;
    }
    announce("Schedule inputs look valid for " + chosen.toLocaleString() + " in your browser timezone. No post was saved or scheduled because scheduling API support is not available.");
  });

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    render();
    announce("Preview updated. Draft saving and publishing are unavailable until their backend services are connected.");
  });

  loadBrands();
};

document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.postEditor);
