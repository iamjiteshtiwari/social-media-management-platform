"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const MEDIA_HTML = fs.readFileSync(path.join(ROOT, "media-library.html"), "utf8");
const DASHBOARD_UI_SRC = fs.readFileSync(path.join(ROOT, "js", "dashboard-ui.js"), "utf8");
const POST_EDITOR_SRC = fs.readFileSync(path.join(ROOT, "js", "post-editor-ui.js"), "utf8");

function makeEl(tag, attrs = {}) {
  const listeners = new Map();
  const children = [];
  const dataset = {};
  const classSet = new Set(String(attrs.class || "").split(/\s+/).filter(Boolean));
  const attributes = new Map(Object.entries(attrs));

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
    style: {},
    parentNode: null,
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
    attributes,
    setAttribute(k, v) {
      attributes.set(k, String(v));
      if (k === "id") this.id = String(v);
    },
    getAttribute(k) { return attributes.has(k) ? attributes.get(k) : null; },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === "object") n.parentNode = el;
        children.push(n);
      }
    },
    appendChild(node) {
      if (node && typeof node === "object") node.parentNode = el;
      children.push(node);
      return node;
    },
    remove() {
      if (!el.parentNode) return;
      const idx = el.parentNode.children.indexOf(el);
      if (idx >= 0) el.parentNode.children.splice(idx, 1);
      el.parentNode = null;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      el.append(...nodes);
    },
    insertAdjacentElement(pos, node) {
      if (pos === "afterend" && el.parentNode) {
        node.parentNode = el.parentNode;
        const idx = el.parentNode.children.indexOf(el);
        el.parentNode.children.splice(idx + 1, 0, node);
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      for (const fn of [...(listeners.get(event.type) || [])]) fn(event);
    },
    click() {
      this.dispatchEvent({ type: "click", preventDefault() {} });
    },
    focus() {},
    scrollIntoView() {},
    querySelector(sel) {
      return findAll(el, sel)[0] || null;
    },
    querySelectorAll(sel) {
      return findAll(el, sel);
    },
    get selectedOptions() {
      const match = children.find((c) => String(c.value) === String(el.value));
      return match ? [match] : [];
    },
    get innerText() { return collectText(el); }
  };

  Object.defineProperty(el, "allText", {
    get() { return collectText(el); }
  });
  return el;
}

function collectText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  let out = node.textContent || "";
  for (const child of (node.children || [])) {
    out += " " + collectText(child);
  }
  return out.trim();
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

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

function createMediaLibraryEnv(apiOverrides = {}, options = {}) {
  const body = makeEl("body");
  const banner = makeEl("div", { class: "preview-banner" });
  const search = makeEl("input", { id: "media-search", type: "search" });
  const mediaType = makeEl("select", { id: "media-type", value: "All files" });
  const resetBtn = makeEl("button", { "data-reset-media-filters": "" });
  const resultsCount = makeEl("p", { id: "media-results-count" });
  const feedback = makeEl("p", { id: "media-library-feedback" });
  const uploadBtn = makeEl("button", { id: "media-upload-button", type: "button" });
  const uploadInput = makeEl("input", { id: "media-upload-input", type: "file" });
  const mediaGrid = makeEl("div", { class: "media-library-grid" });

  body.append(banner, uploadBtn, uploadInput, feedback, search, mediaType, resetBtn, resultsCount, mediaGrid);

  const redirects = [];
  const dispatchedEvents = [];
  const mediaStore = (options.initialMedia || []).map((m) => ({ ...m }));
  const referencedIds = new Set(options.referencedIds || []);

  const mockApi = {
    readSession() { return options.session === undefined ? { token: "tok-test-123" } : options.session; },
    async getSession() {
      return { ok: true, user: { user_id: "u1", full_name: "Test User", email: "test@example.invalid", role: "user" } };
    },
    clearSession() {},
    async listMedia() {
      return { ok: true, media: mediaStore.map((m) => ({ ...m })) };
    },
    async uploadMedia(_token, payload) {
      const id = "media-" + (mediaStore.length + 1);
      const record = {
        media_id: id,
        file_name: payload.file_name,
        mime_type: payload.mime_type,
        media_type: payload.mime_type.startsWith("video/") ? "video" : "image",
        size_bytes: 12345,
        status: "available",
        retention_status: "normal",
        uploaded_at: "2026-12-23T09:00:00.000Z"
      };
      mediaStore.unshift(record);
      return { ok: true, code: "MEDIA_UPLOADED", media: record };
    },
    async deleteMedia(_token, mediaId) {
      if (referencedIds.has(mediaId)) {
        return { ok: false, code: "MEDIA_IN_USE" };
      }
      const idx = mediaStore.findIndex((m) => m.media_id === mediaId);
      if (idx === -1) return { ok: false, code: "MEDIA_NOT_FOUND" };
      mediaStore.splice(idx, 1);
      return { ok: true, code: "MEDIA_DELETED", media_id: mediaId };
    },
    ...apiOverrides
  };

  class MockFileReader {
    constructor() {
      this.onload = null;
      this.onerror = null;
      this.result = "";
    }
    readAsDataURL(file) {
      if (file._failRead) {
        if (this.onerror) this.onerror(new Error("read error"));
        return;
      }
      this.result = "data:" + file.type + ";base64,iVBORw0KGgo=";
      if (this.onload) this.onload();
    }
  }

  class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const windowObj = {
    SMMPageInitializers: {},
    SMMApi: mockApi,
    CustomEvent: MockCustomEvent,
    location: { assign(url) { redirects.push(url); }, replace(url) { redirects.push(url); }, search: "" },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(ev) { dispatchedEvents.push(ev); },
    matchMedia() { return { matches: false, addEventListener() {} }; }
  };

  const doc = {
    body,
    documentElement: makeEl("html"),
    querySelector(sel) { return body.querySelector(sel); },
    querySelectorAll(sel) { return body.querySelectorAll(sel); },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {}
  };

  vm.runInNewContext(DASHBOARD_UI_SRC, {
    window: windowObj,
    document: doc,
    console,
    Date,
    Set,
    Map,
    URLSearchParams,
    FileReader: MockFileReader,
    navigator: { clipboard: null }
  });

  windowObj.SMMPageInitializers.dashboard();

  return {
    windowObj,
    body,
    banner,
    search,
    mediaType,
    resetBtn,
    resultsCount,
    feedback,
    uploadBtn,
    uploadInput,
    mediaGrid,
    redirects,
    dispatchedEvents,
    mediaStore,
    referencedIds
  };
}

function createEditorEnv(apiOverrides = {}, options = {}) {
  const root = makeEl("main", { id: "main-content" });
  const composer = makeEl("section", { id: "calendar-post-composer", hidden: true });
  const form = makeEl("form", { class: "post-form", "data-post-preview-form": "" });
  const formFeedback = makeEl("p", { class: "form-feedback" });
  const brand = makeEl("select", { id: "post-brand" });
  const platform = makeEl("select", { id: "post-platform" });
  const caption = makeEl("textarea", { id: "post-caption" });
  const hashtags = makeEl("input", { id: "post-hashtags" });
  const schedule = makeEl("input", { id: "post-schedule" });
  const mediaInput = makeEl("input", { id: "post-media", type: "file" });
  const mediaUploadFeedback = makeEl("p", { id: "post-media-upload-feedback" });
  const mediaPreview = makeEl("div", { id: "post-media-preview" });
  const saveDraftBtn = makeEl("button", { id: "post-save-draft", type: "button" });
  const scheduleSaveBtn = makeEl("button", { id: "post-schedule-save", type: "button" });
  const draftsRefreshBtn = makeEl("button", { id: "post-drafts-refresh", type: "button" });
  const draftsFeedback = makeEl("p", { id: "post-drafts-feedback" });
  const draftsList = makeEl("div", { id: "post-drafts-list" });
  const libList = makeEl("div", { id: "post-library-media-list" });
  const libRefreshBtn = makeEl("button", { id: "post-library-media-refresh", type: "button" });
  const libFeedback = makeEl("p", { id: "post-library-media-feedback" });

  form.append(brand, platform, caption, hashtags, schedule, mediaInput, mediaUploadFeedback, saveDraftBtn, scheduleSaveBtn, formFeedback);
  composer.append(form);
  root.append(composer, mediaPreview, draftsRefreshBtn, draftsFeedback, draftsList, libList, libRefreshBtn, libFeedback);

  const posts = (options.initialPosts || []).map((p) => ({ ...p }));
  const media = (options.initialMedia || []).map((m) => ({ ...m }));
  const replaceMediaCalls = [];
  const uploadMediaCalls = [];
  const redirects = [];

  const mockApi = {
    readSession() { return { token: "tok-test-123" }; },
    async listBrands() {
      return { ok: true, brands: [{ brand_id: "b1", brand_name: "Jitesh Brand", timezone: "Asia/Kolkata" }] };
    },
    async listSocialConnections() { return { ok: true, connections: [] }; },
    async listMedia() { return { ok: true, media: media.map((m) => ({ ...m })) }; },
    async uploadMedia(_t, payload) {
      uploadMediaCalls.push(payload);
      const id = "m-up-" + (media.length + 1);
      const created = {
        media_id: id,
        file_name: payload.file_name,
        media_type: String(payload.mime_type || "").startsWith("video/") ? "video" : "image",
        size_bytes: 1234,
        status: "available",
        retention_status: "normal"
      };
      media.unshift(created);
      return { ok: true, media: created };
    },
    async listPosts() { return { ok: true, posts: posts.map((p) => ({ ...p })) }; },
    async createPost(_t, payload) {
      const id = "post-" + (posts.length + 1);
      const record = { post_id: id, ...payload, media_ids: [] };
      posts.unshift(record);
      return { ok: true, post_id: id, post: record };
    },
    async updatePost(_t, postId, payload) {
      const target = posts.find((p) => p.post_id === postId);
      if (target) Object.assign(target, payload);
      return { ok: true, post_id: postId, post: target };
    },
    async replacePostMedia(_t, postId, mediaIds) {
      replaceMediaCalls.push({ postId, mediaIds: [...mediaIds] });
      const target = posts.find((p) => p.post_id === postId);
      if (target) target.media_ids = [...mediaIds];
      return { ok: true, post_id: postId, media_ids: [...mediaIds] };
    },
    async replacePostTargets() { return { ok: true }; },
    ...apiOverrides
  };

  class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const windowObj = {
    SMMPageInitializers: {},
    SMMApi: mockApi,
    CustomEvent: MockCustomEvent,
    location: { assign(target) { redirects.push(target); }, search: options.search || "" },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {}
  };

  const doc = {
    querySelector(sel) {
      if (sel === "#main-content") return root;
      if (sel === "#calendar-post-composer") return composer;
      return root.querySelector(sel);
    },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {}
  };

  class MockFileReader {
    readAsDataURL(file) {
      this.result = `data:${file.type};base64,ZmFrZQ==`;
      if (typeof this.onload === "function") this.onload();
    }
  }

  vm.runInNewContext(POST_EDITOR_SRC, {
    window: windowObj,
    document: doc,
    console,
    Date,
    Set,
    Map,
    URLSearchParams,
    FileReader: MockFileReader,
    URL: { createObjectURL() { return "blob:test"; }, revokeObjectURL() {} }
  });

  windowObj.SMMPageInitializers.postEditor();

  return {
    root,
    brand,
    caption,
    mediaPreview,
    saveDraftBtn,
    draftsList,
    libList,
    libFeedback,
    formFeedback,
    posts,
    media,
    mediaInput,
    mediaUploadFeedback,
    replaceMediaCalls,
    uploadMediaCalls,
    redirects
  };
}

test("media-library.html wires live upload, feedback, and filter hooks without preview upload button", () => {
  assert.match(MEDIA_HTML, /id="media-upload-button"/);
  assert.match(MEDIA_HTML, /id="media-upload-input"/);
  assert.match(MEDIA_HTML, /id="media-library-feedback"/);
  assert.doesNotMatch(MEDIA_HTML, /data-preview-action="Media upload"/);
  assert.match(MEDIA_HTML, /image\/jpeg,image\/png,image\/webp,image\/gif,video\/mp4,video\/webm/);
  assert.doesNotMatch(MEDIA_HTML, /<option>Documents<\/option>/);
});

test("media library validates file type, empty file, and 8 MB size limit before upload", async () => {
  let uploadCalls = 0;
  const env = createMediaLibraryEnv({
    async uploadMedia() {
      uploadCalls += 1;
      return { ok: true };
    }
  });
  await flush();

  // Unsupported file type
  env.uploadInput.files = [{ name: "notes.pdf", type: "application/pdf", size: 1024 }];
  env.uploadInput.dispatchEvent({ type: "change" });
  assert.equal(uploadCalls, 0);
  assert.match(env.feedback.textContent, /Unsupported file type/i);
  assert.equal(env.feedback.classList.contains("is-error"), true);

  // Empty file
  env.uploadInput.files = [{ name: "empty.png", type: "image/png", size: 0 }];
  env.uploadInput.dispatchEvent({ type: "change" });
  assert.equal(uploadCalls, 0);
  assert.match(env.feedback.textContent, /empty/i);

  // Oversized file (> 8 MB)
  env.uploadInput.files = [{ name: "huge.mp4", type: "video/mp4", size: 9 * 1024 * 1024 }];
  env.uploadInput.dispatchEvent({ type: "change" });
  assert.equal(uploadCalls, 0);
  assert.match(env.feedback.textContent, /8 MB/i);
});

test("media library uploads valid file, updates list, and maps backend failures cleanly", async () => {
  const env = createMediaLibraryEnv({}, {
    initialMedia: [
      { media_id: "m1", file_name: "launch.png", media_type: "image", size_bytes: 2048, status: "available", retention_status: "normal" }
    ]
  });
  await flush();
  assert.equal(env.banner.hidden, true);
  assert.equal(env.resultsCount.textContent, "1 media item shown");

  // Upload success
  env.uploadInput.files = [{ name: "promo.jpg", type: "image/jpeg", size: 4096 }];
  env.uploadInput.dispatchEvent({ type: "change" });
  await flush();
  assert.match(env.feedback.textContent, /Uploaded promo\.jpg/i);
  assert.equal(env.feedback.classList.contains("is-error"), false);
  assert.equal(env.resultsCount.textContent, "2 media items shown");
  assert.ok(env.dispatchedEvents.some((ev) => ev.type === "smm:media-updated" && ev.detail?.action === "uploaded"));

  // Upload backend failure (magic byte mismatch)
  const failEnv = createMediaLibraryEnv({
    async uploadMedia() { return { ok: false, code: "MEDIA_CONTENT_TYPE_MISMATCH" }; }
  });
  await flush();
  failEnv.uploadInput.files = [{ name: "fake.png", type: "image/png", size: 200 }];
  failEnv.uploadInput.dispatchEvent({ type: "change" });
  await flush();
  assert.match(failEnv.feedback.textContent, /contents do not match/i);
  assert.equal(failEnv.feedback.classList.contains("is-error"), true);
});

test("media library search, type filter, and reset filters work accurately", async () => {
  const env = createMediaLibraryEnv({}, {
    initialMedia: [
      { media_id: "m1", file_name: "campaign-banner.png", media_type: "image", size_bytes: 5120, status: "available", retention_status: "normal" },
      { media_id: "m2", file_name: "product-demo.mp4", media_type: "video", size_bytes: 102400, status: "available", retention_status: "normal" }
    ]
  });
  await flush();
  assert.equal(env.resultsCount.textContent, "2 media items shown");

  // Filter by Images
  env.mediaType.value = "Images";
  env.mediaType.dispatchEvent({ type: "change" });
  assert.equal(env.resultsCount.textContent, "1 media item shown");

  // Search non-matching
  env.search.value = "zzz-missing";
  env.search.dispatchEvent({ type: "input" });
  assert.equal(env.resultsCount.textContent, "0 media items shown");

  // Reset
  env.resetBtn.click();
  assert.equal(env.resultsCount.textContent, "2 media items shown");
});

test("media library delete requires confirmation, supports cancel, blocks referenced media, and protects published assets", async () => {
  const env = createMediaLibraryEnv({}, {
    initialMedia: [
      { media_id: "m-free", file_name: "unused.png", media_type: "image", size_bytes: 1000, status: "available", retention_status: "normal" },
      { media_id: "m-used", file_name: "in-draft.png", media_type: "image", size_bytes: 2000, status: "available", retention_status: "normal" },
      { media_id: "m-pub", file_name: "published.jpg", media_type: "image", size_bytes: 3000, status: "published", retention_status: "protected" }
    ],
    referencedIds: ["m-used"]
  });
  await flush();

  // Published/protected item must not expose Delete button
  assert.equal(env.mediaGrid.querySelector('[data-media-delete="m-pub"]'), null);
  assert.match(env.mediaGrid.allText, /Published · Protected/);

  // Referenced item delete shows MEDIA_IN_USE message and resets prompt
  const usedDelete = env.mediaGrid.querySelector('[data-media-delete="m-used"]');
  assert.ok(usedDelete);
  usedDelete.click();
  const usedConfirm = env.mediaGrid.querySelector('[data-media-confirm-delete="m-used"]');
  assert.ok(usedConfirm);
  assert.equal(usedConfirm.textContent, "Confirm permanent delete");
  usedConfirm.click();
  await flush();
  assert.match(env.feedback.textContent, /still attached to a draft or post/i);
  assert.equal(usedDelete.hidden, false);
  assert.equal(env.mediaStore.some((m) => m.media_id === "m-used"), true);

  // Cancel leaves unused file intact
  const freeDelete = env.mediaGrid.querySelector('[data-media-delete="m-free"]');
  freeDelete.click();
  const cancelBtn = freeDelete.parentNode.children.find((b) => b.textContent === "Cancel");
  assert.ok(cancelBtn);
  cancelBtn.click();
  assert.equal(freeDelete.hidden, false);
  assert.match(env.feedback.textContent, /cancelled/i);

  // Confirm delete removes unused file
  freeDelete.click();
  const freeConfirm = env.mediaGrid.querySelector('[data-media-confirm-delete="m-free"]');
  freeConfirm.click();
  await flush();
  assert.match(env.feedback.textContent, /permanently deleted/i);
  assert.equal(env.mediaStore.some((m) => m.media_id === "m-free"), false);
});

test("media library redirects to login when backend reports SESSION_INVALID", async () => {
  const env = createMediaLibraryEnv({
    async listMedia() { return { ok: false, code: "SESSION_INVALID" }; }
  });
  await flush();
  assert.deepEqual(env.redirects, ["login.html"]);
});

test("post editor prevents duplicate media attachments, attaches and detaches without deleting library asset", async () => {
  const env = createEditorEnv({}, {
    initialMedia: [
      { media_id: "m1", file_name: "hero.png", media_type: "image", size_bytes: 4096, status: "available", retention_status: "normal" },
      { media_id: "m2", file_name: "detail.png", media_type: "image", size_bytes: 2048, status: "available", retention_status: "normal" }
    ],
    initialPosts: [
      {
        post_id: "p1",
        brand_id: "b1",
        caption: "Existing draft with duplicate media ids",
        status: "draft",
        timezone: "Asia/Kolkata",
        media_ids: ["m1", "m1"]
      }
    ]
  });
  await flush();

  // Edit existing draft — duplicate m1 should be deduplicated
  const editBtn = env.draftsList.querySelector('[data-draft-edit="p1"]');
  assert.ok(editBtn);
  editBtn.click();
  assert.match(env.mediaPreview.allText, /1 workspace media item\(s\) attached/);
  assert.match(env.mediaPreview.allText, /detaching keeps files in your Media library/i);

  // Attach m2
  const m2Btn = env.libList.querySelector('[data-media-select="m2"]');
  assert.ok(m2Btn);
  m2Btn.click();
  assert.match(env.mediaPreview.allText, /2 workspace media item\(s\) attached/);

  // Detach m1 (library asset stays intact!)
  const m1Btn = env.libList.querySelector('[data-media-select="m1"]');
  assert.ok(m1Btn);
  m1Btn.click();
  assert.match(env.libFeedback.textContent, /Detached from this draft/i);
  assert.equal(env.media.length, 2);

  // Save draft sends deduplicated updated list [m2]
  env.saveDraftBtn.click();
  await flush();
  assert.deepEqual(env.replaceMediaCalls[0], { postId: "p1", mediaIds: ["m2"] });
  assert.match(env.formFeedback.textContent, /Draft updated/i);
});

test("workspace-system.css unhides media-library navigation and content-planner.html wires upload feedback", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "css", "workspace-system.css"), "utf8");
  assert.doesNotMatch(css, /\.workspace-nav a\[href="media-library\.html"\]\s*\{\s*display\s*:\s*none/i);

  const planner = fs.readFileSync(path.join(__dirname, "..", "content-planner.html"), "utf8");
  assert.match(planner, /id="post-media"/);
  assert.match(planner, /id="post-media-upload-feedback"/);
  assert.doesNotMatch(planner, /Choose local files to preview layout only/);
});

test("post editor uploads a valid image directly, adds it to library list, and attaches to existing draft", async () => {
  const env = createEditorEnv({}, {
    initialPosts: [
      { post_id: "p1", brand_id: "b1", caption: "Draft one", status: "draft", timezone: "Asia/Kolkata", media_ids: [] }
    ]
  });
  await flush();

  env.draftsList.querySelector('[data-draft-edit="p1"]').click();
  env.mediaInput.files = [{ name: "banner.png", type: "image/png", size: 2048 }];
  env.mediaInput.dispatchEvent({ type: "change" });
  await flush();

  assert.equal(env.uploadMediaCalls.length, 1);
  assert.equal(env.uploadMediaCalls[0].file_name, "banner.png");
  assert.equal(env.replaceMediaCalls.length, 1);
  assert.deepEqual(env.replaceMediaCalls[0], { postId: "p1", mediaIds: ["m-up-1"] });
  assert.match(env.mediaUploadFeedback.textContent, /Uploaded banner\.png and attached to this draft/i);
  assert.match(env.mediaPreview.allText, /1 workspace media item\(s\) attached/);
  assert.ok(env.libList.querySelector('[data-media-select="m-up-1"]'));
});

test("post editor prevents duplicate uploads while an upload is in flight", async () => {
  let resolveUpload;
  const env = createEditorEnv({
    uploadMedia(_t, payload) {
      return new Promise((resolve) => { resolveUpload = () => resolve({ ok: true, media: { media_id: "m-seq", file_name: payload.file_name, media_type: "image", size_bytes: 1024, status: "available", retention_status: "normal" } }); });
    }
  });
  await flush();

  env.mediaInput.files = [{ name: "first.png", type: "image/png", size: 1024 }];
  env.mediaInput.dispatchEvent({ type: "change" });
  assert.equal(env.mediaInput.disabled, true);

  env.mediaInput.files = [{ name: "second.png", type: "image/png", size: 1024 }];
  env.mediaInput.dispatchEvent({ type: "change" });
  assert.match(env.mediaUploadFeedback.textContent, /upload is already in progress/i);

  resolveUpload();
  await flush();
  assert.equal(env.mediaInput.disabled, false);
  assert.match(env.mediaUploadFeedback.textContent, /Uploaded first\.png and attached to this post/i);
});

test("post editor reports failed upload cleanly without attaching", async () => {
  const env = createEditorEnv({
    async uploadMedia() {
      return { ok: false, code: "MEDIA_CONTENT_TYPE_MISMATCH" };
    }
  });
  await flush();

  env.mediaInput.files = [{ name: "bad.png", type: "image/png", size: 1024 }];
  env.mediaInput.dispatchEvent({ type: "change" });
  await flush();

  assert.match(env.mediaUploadFeedback.textContent, /contents do not match/i);
  assert.equal(env.mediaUploadFeedback.classList.contains("is-error"), true);
  assert.equal(env.media.length, 0);
});

test("post editor redirects to login when uploadMedia reports SESSION_INVALID", async () => {
  const env = createEditorEnv({
    async uploadMedia() {
      return { ok: false, code: "SESSION_INVALID" };
    }
  });
  await flush();

  env.mediaInput.files = [{ name: "photo.jpg", type: "image/jpeg", size: 1024 }];
  env.mediaInput.dispatchEvent({ type: "change" });
  await flush();

  assert.deepEqual(env.redirects, ["login.html"]);
});