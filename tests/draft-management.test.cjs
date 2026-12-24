"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const POST_EDITOR_SRC = fs.readFileSync(path.join(ROOT, "js", "post-editor-ui.js"), "utf8");

function makeEl(tag, attrs = {}) {
  const listeners = new Map();
  const children = [];
  const dataset = {};
  const classSet = new Set();
  const el = {
    tagName: String(tag).toUpperCase(),
    id: attrs.id || "",
    type: attrs.type || "",
    value: attrs.value || "",
    textContent: "",
    disabled: Boolean(attrs.disabled),
    hidden: Boolean(attrs.hidden),
    dataset,
    children,
    options: children,
    files: [],
    isConnected: true,
    classList: {
      add(...cs) { cs.forEach((c) => classSet.add(c)); },
      remove(...cs) { cs.forEach((c) => classSet.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classSet.has(c)) { classSet.delete(c); return false; }
          classSet.add(c); return true;
        }
        if (force) classSet.add(c); else classSet.delete(c);
        return Boolean(force);
      },
      contains(c) { return classSet.has(c); }
    },
    set className(val) {
      classSet.clear();
      String(val || "").split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
    },
    get className() { return [...classSet].join(" "); },
    attributes: new Map(Object.entries(attrs)),
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === "id") this.id = String(v);
    },
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; },
    append(...nodes) { children.push(...nodes); },
    replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of (listeners.get(event.type) || [])) fn(event);
    },
    click() {
      this.dispatchEvent({ type: "click", preventDefault() {} });
    },
    focus() {},
    scrollIntoView() {},
    querySelector(sel) {
      return findAll(this, sel)[0] || null;
    },
    querySelectorAll(sel) {
      return findAll(this, sel);
    },
    get selectedOptions() {
      const match = children.find((c) => String(c.value) === String(this.value));
      return match ? [match] : [];
    }
  };
  return el;
}

function matchesSelector(el, sel) {
  if (!el || typeof sel !== "string") return false;
  if (sel.startsWith("#")) return el.id === sel.slice(1);
  if (sel.startsWith("[") && sel.endsWith("]")) {
    const inner = sel.slice(1, -1);
    const eqIdx = inner.indexOf("=");
    if (eqIdx === -1) return el.getAttribute(inner) !== null;
    const key = inner.slice(0, eqIdx).trim();
    const val = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    return el.getAttribute(key) === val;
  }
  if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
  return false;
}

function findAll(root, sel) {
  const parts = sel.trim().split(/\s+/);
  const walk = (node, idx) => {
    const results = [];
    for (const child of (node.children || [])) {
      if (typeof child !== "object" || !child) continue;
      if (matchesSelector(child, parts[idx])) {
        if (idx === parts.length - 1) results.push(child);
        else results.push(...walk(child, idx + 1));
      }
      results.push(...walk(child, idx));
    }
    return results;
  };
  return walk(root, 0);
}

function createEditorEnv(apiOverrides = {}) {
  const root = makeEl("main", { id: "main-content" });
  const composer = makeEl("section", { id: "calendar-post-composer", hidden: true });
  const form = makeEl("form", { "data-post-preview-form": "" });
  const formFeedback = makeEl("p", { class: "form-feedback" });
  formFeedback.className = "form-feedback";
  form.className = "post-form";
  form.append(formFeedback);

  const ids = {
    "post-caption": makeEl("textarea", { id: "post-caption" }),
    "caption-count": makeEl("b", { id: "caption-count" }),
    "preview-caption": makeEl("p", { id: "preview-caption" }),
    "post-brand": makeEl("select", { id: "post-brand" }),
    "post-platform": makeEl("select", { id: "post-platform" }),
    "post-hashtags": makeEl("input", { id: "post-hashtags" }),
    "post-schedule": makeEl("input", { id: "post-schedule" }),
    "post-media": makeEl("input", { id: "post-media" }),
    "post-media-preview": makeEl("div", { id: "post-media-preview" }),
    "post-brand-help": makeEl("small", { id: "post-brand-help" }),
    "post-platform-help": makeEl("small", { id: "post-platform-help" }),
    "schedule-timezone": makeEl("small", { id: "schedule-timezone" }),
    "preview-brand": makeEl("strong", { id: "preview-brand" }),
    "preview-platform": makeEl("small", { id: "preview-platform" }),
    "preview-tags": makeEl("p", { id: "preview-tags" }),
    "post-save-draft": makeEl("button", { id: "post-save-draft", type: "button" }),
    "post-schedule-save": makeEl("button", { id: "post-schedule-save", type: "button" }),
    "post-drafts-refresh": makeEl("button", { id: "post-drafts-refresh", type: "button" }),
    "post-drafts-feedback": makeEl("p", { id: "post-drafts-feedback" }),
    "post-drafts-list": makeEl("div", { id: "post-drafts-list" }),
    "post-library-media-list": makeEl("div", { id: "post-library-media-list" }),
    "post-library-media-refresh": makeEl("button", { id: "post-library-media-refresh", type: "button" }),
    "post-library-media-feedback": makeEl("p", { id: "post-library-media-feedback" })
  };

  Object.values(ids).forEach((el) => composer.append(el));
  composer.append(form);
  root.append(composer);

  const byId = new Map(Object.entries(ids));
  byId.set("main-content", root);
  byId.set("calendar-post-composer", composer);

  const originalQS = root.querySelector.bind(root);
  root.querySelector = (sel) => {
    if (sel === ".post-form .form-feedback") return formFeedback;
    if (sel === "[data-post-preview-form]") return form;
    if (sel.startsWith("#") && byId.has(sel.slice(1))) return byId.get(sel.slice(1));
    return originalQS(sel);
  };

  const doc = {
    querySelector(sel) {
      if (sel === "#main-content") return root;
      if (sel === "#calendar-post-composer") return composer;
      return root.querySelector(sel);
    },
    createElement: (tag) => makeEl(tag),
    addEventListener() {}
  };

  const dispatchedEvents = [];
  const windowListeners = new Map();
  const redirects = [];

  const postsStore = [];
  let seq = 1;
  const calls = { createPost: 0, updatePost: 0, deletePost: 0, replacePostTargets: 0, listPosts: 0 };

  const defaultApi = {
    readSession: () => ({ token: "tok_test_valid_1234567890", expires_at: "2027-01-01T00:00:00.000Z" }),
    listBrands: async () => ({
      ok: true,
      brands: [{ brand_id: "b1", brand_name: "Test Brand", timezone: "Asia/Kolkata" }]
    }),
    listSocialConnections: async () => ({
      ok: true,
      connections: [{
        social_connection_id: "c1",
        brand_id: "b1",
        platform: "facebook",
        account_display_name: "Jitesh Tiwari",
        connection_status: "connected",
        publishing_eligible: true
      }]
    }),
    listMedia: async () => ({ ok: true, media: [] }),
    listPosts: async (_tok, opts = {}) => {
      calls.listPosts += 1;
      const filtered = opts.status ? postsStore.filter((p) => p.status === opts.status) : postsStore;
      return { ok: true, posts: filtered.map((p) => ({ ...p })) };
    },
    createPost: async (_tok, payload) => {
      calls.createPost += 1;
      const id = "post_" + seq++;
      const rec = {
        post_id: id,
        brand_id: payload.brand_id,
        caption: payload.caption,
        content_type: payload.content_type || "text",
        status: payload.status || "draft",
        timezone: payload.timezone || "Asia/Kolkata",
        target_connection_ids: [],
        updated_at: "2026-12-23T09:00:00.000Z"
      };
      postsStore.push(rec);
      return { ok: true, post_id: id, post: { ...rec } };
    },
    updatePost: async (_tok, postId, updates) => {
      calls.updatePost += 1;
      const rec = postsStore.find((p) => p.post_id === postId);
      if (!rec) return { ok: false, code: "POST_NOT_FOUND" };
      Object.assign(rec, updates, { updated_at: "2026-12-23T09:05:00.000Z" });
      return { ok: true, post_id: postId, post: { ...rec } };
    },
    deletePost: async (_tok, postId) => {
      calls.deletePost += 1;
      const idx = postsStore.findIndex((p) => p.post_id === postId);
      if (idx === -1) return { ok: false, code: "POST_NOT_FOUND" };
      postsStore.splice(idx, 1);
      return { ok: true, post_id: postId };
    },
    replacePostMedia: async () => ({ ok: true }),
    replacePostTargets: async (_tok, postId, connectionIds) => {
      calls.replacePostTargets += 1;
      const rec = postsStore.find((p) => p.post_id === postId);
      if (rec) rec.target_connection_ids = [...connectionIds];
      return { ok: true };
    }
  };

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const win = {
    location: { search: "", assign(url) { redirects.push(url); } },
    SMMApi: { ...defaultApi, ...apiOverrides },
    SMMPageInitializers: {},
    CustomEvent: FakeCustomEvent,
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = windowListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
      for (const fn of (windowListeners.get(event.type) || [])) fn(event);
    }
  };

  const ctx = {
    window: win,
    document: doc,
    URLSearchParams,
    Date,
    Intl,
    console
  };
  vm.createContext(ctx);
  vm.runInContext(POST_EDITOR_SRC, ctx, { filename: "post-editor-ui.js" });

  return {
    init: async () => {
      win.SMMPageInitializers.postEditor();
      await flush();
    },
    ids,
    composer,
    formFeedback,
    draftsFeedback: ids["post-drafts-feedback"],
    draftsList: ids["post-drafts-list"],
    postsStore,
    calls,
    dispatchedEvents,
    redirects,
    win,
    CustomEvent: FakeCustomEvent
  };
}

const flush = async (ticks = 8) => {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise((r) => setImmediate(r));
  }
};

test("end-to-end draft flow: create, reopen/edit without duplicate, reset composer, cancel & confirm delete", async () => {
  const env = createEditorEnv();
  await env.init();

  // Create draft with brand + destination + caption
  env.ids["post-brand"].value = "b1";
  env.ids["post-brand"].dispatchEvent({ type: "change" });
  env.ids["post-platform"].value = "c1";
  env.ids["post-caption"].value = "First draft caption";
  env.ids["post-save-draft"].click();
  await flush();

  assert.equal(env.calls.createPost, 1);
  assert.equal(env.calls.updatePost, 0);
  assert.equal(env.calls.replacePostTargets, 1);
  assert.equal(env.postsStore.length, 1);
  assert.equal(env.formFeedback.textContent, "Draft saved to your workspace.");
  assert.equal(env.ids["post-brand"].disabled, true);

  // Verify draft card shows capitalized Draft badge, destination summary, Edit draft & Delete buttons
  const editBtn = env.draftsList.querySelector('[data-draft-edit="post_1"]');
  const deleteBtn = env.draftsList.querySelector('[data-draft-delete="post_1"]');
  assert.ok(editBtn, "Expected Edit draft button on saved draft card");
  assert.ok(deleteBtn, "Expected Delete button on saved draft card");

  // Reset composer clears caption and unlocks brand for a new draft
  env.win.dispatchEvent(new env.CustomEvent("smm:calendar-composer-reset"));
  assert.equal(env.ids["post-caption"].value, "");
  assert.equal(env.ids["post-hashtags"].value, "");
  assert.equal(env.ids["post-schedule"].value, "");
  assert.equal(env.ids["post-brand"].disabled, false);

  // Reopen the saved draft via Edit draft and update it — must call updatePost, not createPost
  editBtn.click();
  assert.equal(env.composer.hidden, false);
  assert.equal(env.ids["post-caption"].value, "First draft caption");
  assert.equal(env.ids["post-platform"].value, "c1");
  assert.equal(env.ids["post-brand"].disabled, true);

  env.ids["post-caption"].value = "Updated draft caption";
  env.ids["post-save-draft"].click();
  await flush();

  assert.equal(env.calls.createPost, 1, "Editing a draft must not create a duplicate");
  assert.equal(env.calls.updatePost, 1);
  assert.equal(env.postsStore.length, 1);
  assert.equal(env.postsStore[0].caption, "Updated draft caption");
  assert.equal(env.formFeedback.textContent, "Draft updated in your workspace.");

  // Inline delete: first click enters confirm mode, Cancel leaves draft untouched
  const delBtnAfter = env.draftsList.querySelector('[data-draft-delete="post_1"]');
  delBtnAfter.click();
  assert.equal(delBtnAfter.textContent, "Confirm delete");
  const card = env.draftsList.children[0];
  const actions = card.children[card.children.length - 1];
  const cancelBtn = actions.children[2];
  assert.equal(cancelBtn.hidden, false);
  cancelBtn.click();
  assert.equal(env.calls.deletePost, 0);
  assert.equal(env.postsStore.length, 1);

  // Confirm delete removes draft, clears active editor, and emits smm:post-deleted
  delBtnAfter.click();
  delBtnAfter.click();
  await flush();

  assert.equal(env.calls.deletePost, 1);
  assert.equal(env.postsStore.length, 0);
  assert.equal(env.ids["post-caption"].value, "");
  assert.equal(env.ids["post-brand"].disabled, false);
  assert.equal(env.draftsFeedback.textContent, "Draft deleted.");
  assert.ok(env.dispatchedEvents.some((e) => e.type === "smm:post-deleted" && e.detail.post_id === "post_1"));
});

test("draft validation and backend failure never claim success", async () => {
  const env = createEditorEnv({
    createPost: async () => ({ ok: false, code: "TRY_AGAIN" }),
    deletePost: async () => { throw new Error("NETWORK_DOWN"); }
  });
  await env.init();

  // Missing brand
  env.ids["post-brand"].value = "";
  env.ids["post-caption"].value = "Hello";
  env.ids["post-save-draft"].click();
  await flush();
  assert.match(env.formFeedback.textContent, /Choose a workspace brand/);
  assert.equal(env.formFeedback.classList.contains("is-error"), true);

  // Missing caption
  env.ids["post-brand"].value = "b1";
  env.ids["post-caption"].value = "   ";
  env.ids["post-save-draft"].click();
  await flush();
  assert.match(env.formFeedback.textContent, /Write a caption/);
  assert.equal(env.formFeedback.classList.contains("is-error"), true);

  // Backend error on create
  env.ids["post-caption"].value = "Valid caption";
  env.ids["post-save-draft"].click();
  await flush();
  assert.match(env.formFeedback.textContent, /Workspace is busy/);
  assert.equal(env.formFeedback.classList.contains("is-error"), true);
  assert.equal(env.postsStore.length, 0);
});
