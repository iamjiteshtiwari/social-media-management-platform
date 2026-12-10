"use strict";
window.SMMPageInitializers = window.SMMPageInitializers || {};
window.SMMPageInitializers.brandManagement = function () {
  const root = document.querySelector("#main-content");
  if (!root || root.dataset.brandManagementInitialized === "true") return;
  root.dataset.brandManagementInitialized = "true";

  const form = root.querySelector("#brand-create-form");
  const feedback = root.querySelector("#brand-feedback");
  const list = root.querySelector("#brand-list");
  const submit = root.querySelector("#brand-create-submit");
  const refresh = root.querySelector("#brand-refresh");
  const nameInput = root.querySelector("#brand-name");
  const timezoneSelect = root.querySelector("#brand-timezone");
  if (timezoneSelect && typeof Intl.supportedValuesOf === "function") {
    const selectedTimezone = timezoneSelect.value || "Asia/Kolkata";
    const timezones = Intl.supportedValuesOf("timeZone");
    const fragment = document.createDocumentFragment();
    const defaultOption = document.createElement("option");
    defaultOption.value = "";
    defaultOption.textContent = "Select a publishing timezone";
    fragment.append(defaultOption);
    timezones.forEach((timezone) => {
      const option = document.createElement("option");
      option.value = timezone;
      option.textContent = timezone.replace(/_/g, " ") + " (" + timezone + ")";
      fragment.append(option);
    });
    timezoneSelect.replaceChildren(fragment);
    timezoneSelect.value = timezones.includes(selectedTimezone) ? selectedTimezone : "";
  }

  const announce = (message, isError = false) => {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", Boolean(isError));
  };
  const token = () => window.SMMApi?.readSession()?.token || "";
  const sessionRequired = () => {
    announce("Your SMM session is missing or expired. Please sign in again.", true);
    window.location.assign("login.html");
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
  function renderBrands(brands) {
    if (!list) return;
    list.replaceChildren();
    if (!brands.length) {
      list.append(makeText("p", "No brands yet. Create your first brand using the form above.", "panel-muted"));
      return;
    }
    brands.forEach((brand) => {
      const card = document.createElement("article");
      card.className = "brand-list-card";
      card.append(makeText("h3", brand.brand_name || "Untitled brand"));
      if (brand.description) card.append(makeText("p", brand.description));
      if (brand.website_url) {
        const line = document.createElement("p");
        const link = document.createElement("a");
        link.href = brand.website_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = brand.website_url;
        line.append(link);
        card.append(line);
      }
      const meta = document.createElement("div");
      meta.className = "brand-list-meta";
      meta.append(makeText("span", "Status: " + (brand.status || "active")));
      meta.append(makeText("span", "Timezone: " + (brand.timezone || "Asia/Kolkata")));
      card.append(meta);
      const socialArea = document.createElement("div");
      socialArea.className = "brand-social-area";
      const socialHeading = makeText("strong", "Social accounts");
      const socialNote = makeText("p", "Connect Facebook Pages and manage this brand's channels here.");
      const connect = document.createElement("button");
      connect.type = "button";
      connect.className = "button-secondary";
      connect.textContent = "＋ Connect account";
      connect.addEventListener("click", () => {
        const brandSelect = root.querySelector("#meta-brand-select");
        const connectionSection = root.querySelector("#brand-social-connect-title")?.closest(".panel-section");
        if (brandSelect && brand.brand_id) { brandSelect.value = String(brand.brand_id); brandSelect.dispatchEvent(new Event("change", { bubbles: true })); }
        connectionSection?.scrollIntoView({ behavior: "smooth", block: "start" });
        root.querySelector("[data-meta-connect-start]")?.focus({ preventScroll: true });
      });
      socialArea.append(socialHeading, socialNote, connect);
      card.append(socialArea);
      list.append(card);
    });
  }
  async function loadBrands() {
    const sessionToken = token();
    if (!sessionToken) return sessionRequired();
    if (list) list.replaceChildren(makeText("p", "Loading your brands…", "panel-muted"));
    const result = await window.SMMApi.listBrands(sessionToken);
    if (!result?.ok) {
      if (result?.code === "SESSION_INVALID" || result?.code === "SESSION_MISSING") return sessionRequired();
      announce(result?.message || result?.code || "Could not load brands. Please retry.", true);
      if (list) list.replaceChildren(makeText("p", "Brands could not be loaded.", "panel-muted"));
      return;
    }
    const brands = Array.isArray(result.brands) ? result.brands : [];
    renderBrands(brands);
    announce(brands.length + (brands.length === 1 ? " brand loaded." : " brands loaded."));
  }
  if (!window.SMMApi) {
    announce("The SMM API client did not load. Refresh this page.", true);
    return;
  }
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const sessionToken = token();
    if (!sessionToken) return sessionRequired();
    const data = new FormData(form);
    const brand = {
      brand_name: String(data.get("brand_name") || "").trim(),
      description: String(data.get("description") || "").trim(),
      website_url: String(data.get("website_url") || "").trim(),
      timezone: String(data.get("timezone") || "Asia/Kolkata")
    };
    if (brand.brand_name.length < 2) {
      announce("Brand name must contain at least 2 characters.", true);
      nameInput?.focus();
      return;
    }
    if (brand.website_url) {
      try {
        const website = new URL(brand.website_url);
        if (website.protocol !== "https:" && website.protocol !== "http:") throw new Error("INVALID_PROTOCOL");
      } catch (error) {
        announce("Enter a valid website address beginning with https:// or http://.", true);
        root.querySelector("#brand-website")?.focus();
        return;
      }
    }
    let validTimezone = false;
    try {
      if (brand.timezone) {
        new Intl.DateTimeFormat("en", { timeZone: brand.timezone }).format();
        validTimezone = true;
      }
    } catch (error) {
      validTimezone = false;
    }
    if (!validTimezone) {
      announce("Choose a valid publishing timezone for this brand.", true);
      root.querySelector("#brand-timezone")?.focus();
      return;
    }
    setBusy(submit, true, "Saving brand…");
    try {
      const result = await window.SMMApi.createBrand(sessionToken, brand);
      if (!result?.ok) {
        if (result?.code === "SESSION_INVALID" || result?.code === "SESSION_MISSING") return sessionRequired();
        const messages = {
          INVALID_BRAND: "Check the brand name, website URL and description.",
          USER_RESOURCES_NOT_READY: "Your operational workspace is not ready yet.",
          TRY_AGAIN: "The workspace is busy. Please retry."
        };
        announce(messages[result?.code] || result?.message || result?.code || "Brand could not be created.", true);
        return;
      }
      form.reset();
      announce("Brand created and saved successfully.");
      await loadBrands();
      nameInput?.focus();
    } catch (error) {
      announce("Could not reach the TEST backend. Your form data is still here; please retry.", true);
    } finally {
      setBusy(submit, false);
    }
  });
  refresh?.addEventListener("click", async () => {
    setBusy(refresh, true, "Refreshing…");
    try { await loadBrands(); }
    catch (error) { announce("Could not reach the TEST backend. Please retry.", true); }
    finally { setBusy(refresh, false); }
  });
  loadBrands().catch(() => {
    announce("Could not load brands from the TEST backend. Check your workspace setup or retry.", true);
    if (list) list.replaceChildren(makeText("p", "Brand list unavailable. Your saved data has not been deleted.", "panel-muted"));
  });
};
document.addEventListener("DOMContentLoaded", window.SMMPageInitializers.brandManagement);
