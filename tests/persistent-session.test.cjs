"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const API_CLIENT_SRC = fs.readFileSync(path.join(ROOT, "js", "api-client.js"), "utf8");
const AUTH_GUARD_SRC = fs.readFileSync(path.join(ROOT, "js", "workspace-auth-guard.js"), "utf8");

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    },
    clear() {
      map.clear();
    },
    _dump() {
      return Object.fromEntries(map.entries());
    }
  };
}

function createTabEnv({ localStorage, sessionStorage, fetchImpl, nowMs = Date.parse("2026-12-23T06:00:00.000Z"), loadGuard = false, pathname = "/dashboard.html" }) {
  const windowListeners = new Map();
  const rootListeners = new Map();
  const docListeners = new Map();
  const redirects = [];
  const classListSet = new Set();

  const addListener = (map, type, fn) => {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  };
  const dispatch = (map, type, event) => {
    const handlers = map.get(type) || [];
    for (const fn of handlers) fn(event);
  };

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const documentElement = {
    classList: {
      add(c) { classListSet.add(c); },
      remove(c) { classListSet.delete(c); },
      contains(c) { return classListSet.has(c); }
    },
    addEventListener(type, fn) { addListener(rootListeners, type, fn); },
    dispatchEvent(event) { dispatch(rootListeners, event.type, event); }
  };

  const document = {
    documentElement,
    addEventListener(type, fn) { addListener(docListeners, type, fn); },
    querySelector() { return null; },
    createElement() {
      return {
        className: "",
        innerHTML: "",
        setAttribute() {},
        querySelector() { return { addEventListener() {} }; }
      };
    }
  };

  const fakeDate = class extends Date {
    constructor(...args) {
      super(...(args.length ? args : [clock.nowMs]));
    }
    static now() { return clock.nowMs; }
    static parse(value) { return Date.parse(value); }
  };

  const clock = { nowMs };
  const windowObj = {
    addEventListener(type, fn) { addListener(windowListeners, type, fn); },
    dispatchStorageEvent(event) { dispatch(windowListeners, "storage", event); },
    SMMApi: null,
    SMMTime: null
  };

  const context = {
    window: windowObj,
    document,
    CustomEvent: FakeCustomEvent,
    localStorage,
    sessionStorage,
    location: {
      pathname,
      replace(url) { redirects.push(url); },
      reload() { redirects.push("__RELOAD__"); }
    },
    fetch: fetchImpl || (async () => ({ ok: true, async json() { return { ok: true }; } })),
    Date: fakeDate,
    Intl,
    URL,
    encodeURIComponent,
    console
  };

  vm.createContext(context);
  vm.runInContext(API_CLIENT_SRC, context, { filename: "api-client.js" });
  if (loadGuard) {
    vm.runInContext(AUTH_GUARD_SRC, context, { filename: "workspace-auth-guard.js" });
  }

  return {
    api: windowObj.SMMApi,
    window: windowObj,
    document,
    documentElement,
    clock,
    redirects,
    triggerDomReady() {
      dispatch(docListeners, "DOMContentLoaded", {});
    },
    onRootEvent(type, fn) {
      addListener(rootListeners, type, fn);
    }
  };
}

const NINE_HOURS_MS = 9 * 60 * 60 * 1000;
const BASE_NOW = Date.parse("2026-12-23T06:00:00.000Z");
const EXPIRES_9H = new Date(BASE_NOW + NINE_HOURS_MS).toISOString();
const TOKEN = "tok_test_abcdefghijklmnopqrstuvwxyz0123456789";

test("login persists session in localStorage under smm-session-v2 and not sessionStorage", async () => {
  const local = createStorage();
  const sess = createStorage();
  const tab = createTabEnv({
    localStorage: local,
    sessionStorage: sess,
    nowMs: BASE_NOW,
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return {
          ok: true,
          user: { user_id: "u1", email: "user@example.invalid" },
          session: { token: TOKEN, expires_at: EXPIRES_9H }
        };
      }
    })
  });

  const res = await tab.api.login("user@example.invalid", "pw", "cap");
  assert.equal(res.ok, true);
  assert.equal(sess.getItem("smm-session-v1"), null);
  assert.equal(sess.getItem("smm-session-v2"), null);

  const stored = JSON.parse(local.getItem("smm-session-v2"));
  assert.equal(stored.token, TOKEN);
  assert.equal(stored.expires_at, EXPIRES_9H);
  assert.equal(stored.user.user_id, "u1");
});

test("session recovers after reload, in a second tab, and after idle tab discard", () => {
  const sharedLocal = createStorage();
  const tab1Session = createStorage();
  const tab1 = createTabEnv({ localStorage: sharedLocal, sessionStorage: tab1Session, nowMs: BASE_NOW });
  sharedLocal.setItem("smm-session-v2", JSON.stringify({
    token: TOKEN,
    expires_at: EXPIRES_9H,
    user: { user_id: "u1" }
  }));

  // Reload / idle tab discard wipes sessionStorage completely
  const discardedTab = createTabEnv({ localStorage: sharedLocal, sessionStorage: createStorage(), nowMs: BASE_NOW + 60_000 });
  assert.equal(discardedTab.api.readSession().token, TOKEN);
  assert.equal(discardedTab.api.readSession().expires_at, EXPIRES_9H);

  // Second tab with brand-new sessionStorage recovers the same session
  const tab2 = createTabEnv({ localStorage: sharedLocal, sessionStorage: createStorage(), nowMs: BASE_NOW + 2 * 60_000 });
  assert.equal(tab2.api.readSession().token, TOKEN);
  assert.equal(tab1.api.readSession().token, TOKEN);
});

test("enforces absolute 9-hour expiry without extending on reload or API activity", async () => {
  const local = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  const laterExpiry = new Date(BASE_NOW + NINE_HOURS_MS + 3600_000).toISOString();
  const tab = createTabEnv({
    localStorage: local,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 30 * 60_000,
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return { ok: true, user: { user_id: "u1" }, expires_at: laterExpiry };
      }
    })
  });

  // getSession must NOT extend expires_at past original 9-hour timestamp
  const validRes = await tab.api.getSession();
  assert.equal(validRes.ok, true);
  assert.equal(JSON.parse(local.getItem("smm-session-v2")).expires_at, EXPIRES_9H);

  // 1ms before expiry: still valid
  tab.clock.nowMs = BASE_NOW + NINE_HOURS_MS - 1;
  assert.equal(tab.api.readSession().token, TOKEN);

  // Exactly at 9-hour expiry: cleared and rejected
  tab.clock.nowMs = BASE_NOW + NINE_HOURS_MS;
  assert.equal(tab.api.readSession(), null);
  assert.equal(local.getItem("smm-session-v2"), null);
});

test("backend SESSION_INVALID clears localStorage, temporary errors preserve it", async () => {
  const local = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  let mode = "error";
  const tab = createTabEnv({
    localStorage: local,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 10_000,
    fetchImpl: async () => {
      if (mode === "error") throw new Error("NETWORK_DOWN");
      return { ok: true, async json() { return { ok: false, code: "SESSION_INVALID" }; } };
    }
  });

  await assert.rejects(() => tab.api.getSession(), /NETWORK_DOWN/);
  assert.notEqual(local.getItem("smm-session-v2"), null);

  mode = "invalid";
  const invalidRes = await tab.api.getSession();
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidRes.code, "SESSION_INVALID");
  assert.equal(local.getItem("smm-session-v2"), null);
});

test("logout clears persistent and legacy storage and synchronizes logout across tabs", async () => {
  const sharedLocal = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  const tab1Sess = createStorage({ "smm-session-v1": JSON.stringify({ token: "old", expires_at: EXPIRES_9H }) });
  const tab2Sess = createStorage({ "smm-session-v1": JSON.stringify({ token: "old", expires_at: EXPIRES_9H }) });

  let logoutCalled = false;
  const tab1 = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: tab1Sess,
    nowMs: BASE_NOW + 5000,
    fetchImpl: async () => {
      logoutCalled = true;
      return { ok: true, async json() { return { ok: true, code: "LOGOUT_COMPLETE" }; } };
    }
  });
  const tab2 = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: tab2Sess,
    nowMs: BASE_NOW + 5000,
    loadGuard: true,
    pathname: "/brand-management.html"
  });

  let clearedReason = "";
  tab2.onRootEvent("smm:session-cleared", (e) => { clearedReason = e.detail.reason; });

  await tab1.api.logout();
  assert.equal(logoutCalled, true);
  assert.equal(sharedLocal.getItem("smm-session-v2"), null);
  assert.equal(tab1Sess.getItem("smm-session-v1"), null);

  // Browser fires storage event on tab2 when tab1 removed smm-session-v2
  tab2.window.dispatchStorageEvent({ key: "smm-session-v2", newValue: null });
  assert.equal(clearedReason, "storage_logout");
  assert.equal(tab2Sess.getItem("smm-session-v1"), null);
  assert.equal(tab2.redirects[0], "login.html?next=brand-management.html");
});

test("legacy sessionStorage migration preserves expiry, avoids overwriting newer session, rejects malformed/expired", () => {
  // Valid legacy session migrates without extending expiry
  const local1 = createStorage();
  const sess1 = createStorage({
    "smm-session-v1": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  const tab1 = createTabEnv({ localStorage: local1, sessionStorage: sess1, nowMs: BASE_NOW + 1000 });
  const migrated = tab1.api.readSession();
  assert.equal(migrated.token, TOKEN);
  assert.equal(migrated.expires_at, EXPIRES_9H);
  assert.equal(sess1.getItem("smm-session-v1"), null);
  assert.equal(JSON.parse(local1.getItem("smm-session-v2")).expires_at, EXPIRES_9H);

  // Does NOT overwrite newer localStorage session
  const local2 = createStorage({
    "smm-session-v2": JSON.stringify({ token: "newer_tok", expires_at: EXPIRES_9H, user: { user_id: "u2" } })
  });
  const sess2 = createStorage({
    "smm-session-v1": JSON.stringify({ token: "older_tok", expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  const tab2 = createTabEnv({ localStorage: local2, sessionStorage: sess2, nowMs: BASE_NOW + 1000 });
  assert.equal(tab2.api.readSession().token, "newer_tok");

  // Missing or malformed expiry in legacy session is ignored and removed
  const local3 = createStorage();
  const sess3 = createStorage({
    "smm-session-v1": JSON.stringify({ token: "no_exp_tok", expires_at: "" })
  });
  const tab3 = createTabEnv({ localStorage: local3, sessionStorage: sess3, nowMs: BASE_NOW + 1000 });
  assert.equal(tab3.api.readSession(), null);
  assert.equal(local3.getItem("smm-session-v2"), null);
  assert.equal(sess3.getItem("smm-session-v1"), null);
});

test("opening a new tab without a session does not create one, and login rejects missing expires_at", async () => {
  const local = createStorage();
  const sess = createStorage();
  const tab = createTabEnv({
    localStorage: local,
    sessionStorage: sess,
    nowMs: BASE_NOW,
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return { ok: true, user: { user_id: "u1" }, session: { token: TOKEN, expires_at: "" } };
      }
    })
  });

  assert.equal(tab.api.readSession(), null);
  const res = await tab.api.getSession();
  assert.equal(res.ok, false);
  assert.equal(res.code, "SESSION_MISSING");
  assert.equal(local.getItem("smm-session-v2"), null);

  await assert.rejects(() => tab.api.login("u@example.invalid", "pw", "cap"), /API_SESSION_EXPIRY_MISSING/);
  assert.equal(local.getItem("smm-session-v2"), null);
});

test("in-flight getSession cannot resurrect session after remote logout (Scenario A)", async () => {
  const sharedLocal = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  let resolveFetch;
  const tabA = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 10_000,
    fetchImpl: () => new Promise((r) => { resolveFetch = r; })
  });

  const pending = tabA.api.getSession();
  // Tab B logs out while Tab A's request is in flight
  sharedLocal.removeItem("smm-session-v2");

  resolveFetch({
    ok: true,
    async json() {
      return { ok: true, user: { user_id: "u1" }, expires_at: EXPIRES_9H };
    }
  });
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.code, "SESSION_INVALID");
  assert.equal(sharedLocal.getItem("smm-session-v2"), null);
});

test("in-flight getSession cannot overwrite or clear a newer session from another tab (Scenario B)", async () => {
  const newerToken = "tok_newer_zyxwvutsrqponmlkjihgfedcba9876543210";
  const newerExpiry = new Date(BASE_NOW + NINE_HOURS_MS + 60_000).toISOString();
  const sharedLocal = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  let resolveFetch;
  const tabA = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 10_000,
    fetchImpl: () => new Promise((r) => { resolveFetch = r; })
  });

  const pendingOk = tabA.api.getSession();
  sharedLocal.setItem("smm-session-v2", JSON.stringify({
    token: newerToken,
    expires_at: newerExpiry,
    user: { user_id: "u2" }
  }));

  resolveFetch({
    ok: true,
    async json() {
      return { ok: true, user: { user_id: "u1" }, expires_at: EXPIRES_9H };
    }
  });
  const resOk = await pendingOk;
  assert.equal(resOk.ok, true);
  assert.equal(resOk.session_changed, true);
  assert.equal(resOk.user.user_id, "u2");
  assert.equal(JSON.parse(sharedLocal.getItem("smm-session-v2")).token, newerToken);

  // Also ensure a stale SESSION_INVALID response does not wipe a newer session
  const pendingInvalid = tabA.api.getSession();
  const newestToken = "tok_newest_1234567890abcdefghijklmnopqrstuvwxyz";
  sharedLocal.setItem("smm-session-v2", JSON.stringify({
    token: newestToken,
    expires_at: newerExpiry,
    user: { user_id: "u3" }
  }));
  resolveFetch({
    ok: true,
    async json() { return { ok: false, code: "SESSION_INVALID" }; }
  });
  const resInvalid = await pendingInvalid;
  assert.equal(resInvalid.ok, true);
  assert.equal(resInvalid.session_changed, true);
  assert.equal(resInvalid.user.user_id, "u3");
  assert.equal(resInvalid.expires_at, newerExpiry);
  assert.equal(JSON.parse(sharedLocal.getItem("smm-session-v2")).token, newestToken);
});

test("workspace-auth-guard keeps newer session on stale SESSION_INVALID and redirects when current session is invalid", async () => {
  const newerToken = "tok_guard_newer_0123456789abcdef0123456789";
  const newerExpiry = new Date(BASE_NOW + NINE_HOURS_MS + 120_000).toISOString();
  const sharedLocal = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  let resolveFetch;
  const tabA = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 10_000,
    loadGuard: true,
    pathname: "/dashboard.html",
    fetchImpl: () => new Promise((r) => { resolveFetch = r; })
  });

  let verifiedCount = 0;
  tabA.onRootEvent("smm:session-verified", () => { verifiedCount += 1; });
  tabA.triggerDomReady();

  // Tab B logs in with a newer session before Tab A's old validation returns SESSION_INVALID
  sharedLocal.setItem("smm-session-v2", JSON.stringify({
    token: newerToken,
    expires_at: newerExpiry,
    user: { user_id: "u2" }
  }));
  resolveFetch({
    ok: true,
    async json() { return { ok: false, code: "SESSION_INVALID" }; }
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(verifiedCount, 1);
  assert.equal(tabA.redirects.length, 0);
  assert.equal(JSON.parse(sharedLocal.getItem("smm-session-v2")).token, newerToken);

  // Now verify a genuinely invalid current session still clears storage and redirects
  const tabB = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 15_000,
    loadGuard: true,
    pathname: "/dashboard.html",
    fetchImpl: async () => ({
      ok: true,
      async json() { return { ok: false, code: "SESSION_INVALID" }; }
    })
  });
  tabB.triggerDomReady();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(sharedLocal.getItem("smm-session-v2"), null);
  assert.equal(tabB.redirects.length, 1);
  assert.match(tabB.redirects[0], /^login\.html\?next=/);
});

test("multiple simultaneous getSession calls remain safe when a newer login lands mid-flight", async () => {
  const newerToken = "tok_sim_newer_abcdef0123456789abcdef0123";
  const newerExpiry = new Date(BASE_NOW + NINE_HOURS_MS + 180_000).toISOString();
  const sharedLocal = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  const resolvers = [];
  const tabA = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 10_000,
    fetchImpl: () => new Promise((r) => { resolvers.push(r); })
  });

  const p1 = tabA.api.getSession();
  const p2 = tabA.api.getSession();
  assert.equal(resolvers.length, 2);

  sharedLocal.setItem("smm-session-v2", JSON.stringify({
    token: newerToken,
    expires_at: newerExpiry,
    user: { user_id: "u9" }
  }));

  resolvers[0]({ ok: true, async json() { return { ok: false, code: "SESSION_INVALID" }; } });
  resolvers[1]({ ok: true, async json() { return { ok: true, user: { user_id: "u1" }, expires_at: EXPIRES_9H }; } });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.ok, true);
  assert.equal(r1.session_changed, true);
  assert.equal(r1.user.user_id, "u9");
  assert.equal(r2.ok, true);
  assert.equal(r2.session_changed, true);
  assert.equal(r2.user.user_id, "u9");
  assert.equal(JSON.parse(sharedLocal.getItem("smm-session-v2")).token, newerToken);
});

test("malformed storage event clears session and public pages do not redirect on remote logout", () => {
  const sharedLocal = createStorage({
    "smm-session-v2": JSON.stringify({ token: TOKEN, expires_at: EXPIRES_9H, user: { user_id: "u1" } })
  });
  const publicTab = createTabEnv({
    localStorage: sharedLocal,
    sessionStorage: createStorage(),
    nowMs: BASE_NOW + 5000,
    loadGuard: false,
    pathname: "/index.html"
  });

  let clearedReason = "";
  publicTab.onRootEvent("smm:session-cleared", (e) => { clearedReason = e.detail.reason; });

  publicTab.window.dispatchStorageEvent({ key: "smm-session-v2", newValue: "{not-valid-json" });
  assert.equal(clearedReason, "storage_invalid");
  assert.equal(sharedLocal.getItem("smm-session-v2"), null);
  assert.equal(publicTab.redirects.length, 0);
});
