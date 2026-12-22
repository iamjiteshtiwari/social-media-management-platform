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
  const TIMEZONE_FALLBACKS = ["Asia/Kolkata", "UTC", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Dubai", "Asia/Singapore"];
  function populateTimezoneSelect(select, selectedValue) {
    if (!select) return;
    const selected = String(selectedValue || "").trim();
    const zones = typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone").slice()
      : TIMEZONE_FALLBACKS.slice();
    if (zones.indexOf("UTC") < 0) zones.unshift("UTC");
    if (selected && zones.indexOf(selected) < 0) zones.unshift(selected);
    const fragment = document.createDocumentFragment();
    const defaultOption = document.createElement("option");
    defaultOption.value = "";
    defaultOption.textContent = "Select a publishing timezone";
    fragment.append(defaultOption);
    zones.forEach((timezone) => {
      const option = document.createElement("option");
      option.value = timezone;
      option.textContent = timezone.replace(/_/g, " ") + " (" + timezone + ")";
      fragment.append(option);
    });
    select.replaceChildren(fragment);
    select.value = zones.indexOf(selected) >= 0 ? selected : "";
  }
  populateTimezoneSelect(timezoneSelect, timezoneSelect?.value || "Asia/Kolkata");
  let loadedBrands = [];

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
  const makeField = (labelText, control, fullWidth) => {
    const field = document.createElement("div");
    field.className = fullWidth ? "brand-field brand-field--full" : "brand-field";
    const label = document.createElement("label");
    label.textContent = labelText;
    label.append(control);
    field.append(label);
    return field;
  };
  const isHttpWebsite = (value) => {
    if (!value) return true;
    try {
      const website = new URL(value);
      return website.protocol === "https:" || website.protocol === "http:";
    } catch (error) {
      return false;
    }
  };
  const isKnownTimezone = (value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: String(value || "") }).format();
      return true;
    } catch (error) {
      return false;
    }
  };
  function buildBrandEditForm(brand) {
    const form = document.createElement("form");
    form.className = "brand-edit-form";
    form.setAttribute("novalidate", "novalidate");

    const nameField = document.createElement("input");
    nameField.type = "text";
    nameField.name = "brand_name";
    nameField.maxLength = 100;
    nameField.value = String(brand.brand_name || "");

    const websiteField = document.createElement("input");
    websiteField.type = "url";
    websiteField.name = "website_url";
    websiteField.maxLength = 500;
    websiteField.value = String(brand.website_url || "");

    const timezoneField = document.createElement("select");
    timezoneField.name = "timezone";
    populateTimezoneSelect(timezoneField, brand.timezone || "Asia/Kolkata");

    const descriptionField = document.createElement("textarea");
    descriptionField.name = "description";
    descriptionField.maxLength = 1000;
    descriptionField.rows = 3;
    descriptionField.value = String(brand.description || "");

    const grid = document.createElement("div");
    grid.className = "brand-form-grid";
    grid.append(
      makeField("Brand name", nameField),
      makeField("Website URL", websiteField),
      makeField("Publishing timezone", timezoneField),
      makeField("Description", descriptionField, true)
    );

    const actions = document.createElement("div");
    actions.className = "form-actions";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "button-primary";
    save.textContent = "Save changes";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button-secondary";
    cancel.textContent = "Cancel";
    actions.append(save, cancel);

    form.append(makeText("h3", "Edit " + (brand.brand_name || "brand")), grid, actions);

    cancel.addEventListener("click", () => {
      renderBrands(loadedBrands);
      announce("Edit cancelled. Nothing was saved.");
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const sessionToken = token();
      if (!sessionToken) return sessionRequired();
      const updates = {
        brand_name: String(nameField.value || "").trim().replace(/\s+/g, " "),
        website_url: String(websiteField.value || "").trim(),
        timezone: String(timezoneField.value || "").trim(),
        description: String(descriptionField.value || "").trim()
      };
      if (updates.brand_name.length < 2 || updates.brand_name.length > 100) {
        announce("Brand name must contain between 2 and 100 characters.", true);
        nameField.focus();
        return;
      }
      if (!isHttpWebsite(updates.website_url) || updates.website_url.length > 500) {
        announce("Enter a valid website address beginning with https:// or http://.", true);
        websiteField.focus();
        return;
      }
      if (updates.description.length > 1000) {
        announce("Description must be 1000 characters or fewer.", true);
        descriptionField.focus();
        return;
      }
      if (!isKnownTimezone(updates.timezone)) {
        announce("Choose a valid publishing timezone for this brand.", true);
        timezoneField.focus();
        return;
      }
      if (typeof window.SMMApi?.updateBrand !== "function") {
        announce("Brand editing is unavailable until the page is refreshed.", true);
        return;
      }
      setBusy(save, true, "Saving changes…");
      try {
        const result = await window.SMMApi.updateBrand(sessionToken, brand.brand_id, updates);
        if (!result?.ok) {
          if (result?.code === "SESSION_INVALID" || result?.code === "SESSION_MISSING") return sessionRequired();
          const messages = {
            INVALID_BRAND: "Check the brand name, website URL, description, and publishing timezone.",
            INVALID_BRAND_UPDATE: "Change at least one brand detail before saving.",
            BRAND_NOT_FOUND: "This brand is no longer available. Refresh the brand list.",
            USER_RESOURCES_NOT_READY: "Your operational workspace is not ready yet.",
            TRY_AGAIN: "The workspace is busy. Please retry."
          };
          announce(messages[result?.code] || result?.message || result?.code || "Brand details could not be saved.", true);
          return;
        }
        const refreshed = await loadBrands();
        announce(refreshed
          ? "Brand details updated."
          : "Brand details saved, but the list could not refresh. Use Refresh to reload.");
      } catch (error) {
        announce("Could not reach the TEST backend. Your edits are still here; please retry.", true);
      } finally {
        setBusy(save, false);
      }
    });

    return form;
  }
  function openBrandEditor(card, brand) {
    const form = buildBrandEditForm(brand);
    card.replaceChildren(form);
    form.querySelector('input[name="brand_name"]')?.focus();
  }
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
      const actions = document.createElement("div");
      actions.className = "brand-list-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "button-secondary";
      edit.textContent = "Edit details";
      edit.addEventListener("click", () => openBrandEditor(card, brand));
      actions.append(edit);
      card.append(actions);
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
      if (result?.code === "SESSION_INVALID" || result?.code === "SESSION_MISSING") { sessionRequired(); return false; }
      announce(result?.message || result?.code || "Could not load brands. Please retry.", true);
      if (list) list.replaceChildren(makeText("p", "Brands could not be loaded.", "panel-muted"));
      return false;
    }
    const brands = Array.isArray(result.brands) ? result.brands : [];
    loadedBrands = brands;
    renderBrands(brands);
    if (typeof window.dispatchEvent === "function" && typeof window.CustomEvent === "function") {
      window.dispatchEvent(new window.CustomEvent("smm:brands-updated", { detail: { brands } }));
    }
    announce(brands.length + (brands.length === 1 ? " brand loaded." : " brands loaded."));
    return true;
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
          INVALID_BRAND: "Check the brand name, website URL, description, and publishing timezone.",
          USER_RESOURCES_NOT_READY: "Your operational workspace is not ready yet.",
          TRY_AGAIN: "The workspace is busy. Please retry."
        };
        announce(messages[result?.code] || result?.message || result?.code || "Brand could not be created.", true);
        return;
      }
      form.reset();
      const refreshed = await loadBrands();
      announce(refreshed
        ? "Brand created and saved successfully."
        : "Brand created, but the list could not refresh. Use Refresh to reload.");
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
