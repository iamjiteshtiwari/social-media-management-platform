"use strict";

/*
 * SMM API client — TEST deployment only.
 * Session credentials are held in localStorage with the backend's absolute
 * 9-hour expires_at timestamp so sessions survive tab unloads and new tabs.
 * Note: localStorage is readable by JavaScript; keep XSS defenses strict
 * because cross-origin Google Apps Script cannot set a first-party HttpOnly cookie.
 */
(() => {
  const API_URL = "https://script.google.com/macros/s/AKfycbzkVWUwlVAAQtK_Oz4UwdGOy4m4Iq1HD2eIGHuBz1XuCpoa8LWvSheWrsI883mMqWdR-A/exec";
  const SESSION_KEY = "smm-session-v2";
  const LEGACY_SESSION_KEY = "smm-session-v1";

  function parseExpiryMs(value) {
    const raw = String(value || "").trim();
    if (!raw) return NaN;
    return Date.parse(raw);
  }

  function safeStorageGet(storage, key) {
    try {
      return storage ? storage.getItem(key) : null;
    } catch (error) {
      return null;
    }
  }

  function safeStorageSet(storage, key, value) {
    try {
      if (storage) storage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function safeStorageRemove(storage, key) {
    try {
      if (storage) storage.removeItem(key);
    } catch (error) {
      // Ignore storage access errors during cleanup.
    }
  }

  function parseValidSession(raw, nowMs = Date.now()) {
    if (!raw) return null;
    try {
      const session = JSON.parse(raw);
      if (!session || typeof session.token !== "string" || !session.token.trim()) return null;
      const expiryMs = parseExpiryMs(session.expires_at);
      if (!Number.isFinite(expiryMs) || nowMs >= expiryMs) return null;
      return {
        token: session.token,
        expires_at: String(session.expires_at).trim(),
        user: session.user || null
      };
    } catch (error) {
      return null;
    }
  }

  function dispatchSessionCleared(reason) {
    try {
      if (typeof document !== "undefined" && document.documentElement && typeof CustomEvent === "function") {
        document.documentElement.dispatchEvent(new CustomEvent("smm:session-cleared", { detail: { reason } }));
      }
    } catch (error) {
      // Ignore event dispatch errors in non-DOM test harnesses.
    }
  }

  async function request(action, payload = {}) {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ ...payload, action })
    });
    if (!response.ok) throw new Error("API_HTTP_ERROR");
    const result = await response.json();
    if (!result || typeof result !== "object") throw new Error("API_INVALID_RESPONSE");
    return result;
  }

  function readSession() {
    const nowMs = Date.now();
    const raw = safeStorageGet(localStorage, SESSION_KEY);
    if (raw !== null) {
      const session = parseValidSession(raw, nowMs);
      if (!session) {
        clearSession();
        return null;
      }
      return session;
    }

    // One-time safe migration from legacy tab-scoped sessionStorage.
    // Only migrate when a valid, non-expired authoritative expires_at exists;
    // never extend the lifetime or overwrite a newer persistent session.
    const legacyRaw = safeStorageGet(sessionStorage, LEGACY_SESSION_KEY);
    if (legacyRaw !== null) {
      const migrated = parseValidSession(legacyRaw, nowMs);
      safeStorageRemove(sessionStorage, LEGACY_SESSION_KEY);
      if (migrated) {
        safeStorageSet(localStorage, SESSION_KEY, JSON.stringify(migrated));
        return migrated;
      }
    }
    return null;
  }

  function saveSession(session, user) {
    if (!session || typeof session.token !== "string" || !session.token.trim()) {
      throw new Error("API_SESSION_MISSING");
    }
    const expiryMs = parseExpiryMs(session.expires_at);
    if (!Number.isFinite(expiryMs)) {
      throw new Error("API_SESSION_EXPIRY_MISSING");
    }
    if (Date.now() >= expiryMs) {
      clearSession();
      throw new Error("API_SESSION_EXPIRED");
    }
    safeStorageSet(localStorage, SESSION_KEY, JSON.stringify({
      token: session.token,
      expires_at: String(session.expires_at).trim(),
      user: user || null
    }));
    safeStorageRemove(sessionStorage, LEGACY_SESSION_KEY);
    safeStorageRemove(sessionStorage, SESSION_KEY);
  }

  function clearSession() {
    safeStorageRemove(localStorage, SESSION_KEY);
    safeStorageRemove(sessionStorage, LEGACY_SESSION_KEY);
    safeStorageRemove(sessionStorage, SESSION_KEY);
  }

  async function login(email, password, captchaToken) {
    const result = await request("login", { email, password, captchaToken });
    if (result.ok && result.session) saveSession(result.session, result.user);
    return result;
  }

  async function getSession() {
    const session = readSession();
    if (!session) return { ok: false, code: "SESSION_MISSING" };
    const result = await request("getSession", { sessionToken: session.token });
    // Only a definitive server-side invalid-session response should clear
    // the browser credential. Temporary API failures must preserve it.
    if (!result.ok && result.code === "SESSION_INVALID") {
      const current = parseValidSession(safeStorageGet(localStorage, SESSION_KEY), Date.now());
      if (!current || current.token === session.token) {
        clearSession();
      } else {
        return {
          ok: true,
          user: current.user,
          expires_at: current.expires_at,
          session_changed: true
        };
      }
    } else if (result.ok) {
      const current = parseValidSession(safeStorageGet(localStorage, SESSION_KEY), Date.now());
      if (!current) {
        return { ok: false, code: "SESSION_INVALID" };
      }
      if (current.token !== session.token) {
        return {
          ok: true,
          user: current.user,
          expires_at: current.expires_at,
          session_changed: true
        };
      }
      const existingExpiryMs = parseExpiryMs(current.expires_at);
      const backendExpiryMs = parseExpiryMs(result.expires_at);
      let nextExpiresAt = current.expires_at;
      if (Number.isFinite(backendExpiryMs)) {
        // Never allow a reload or API response to extend the original expiry.
        if (!Number.isFinite(existingExpiryMs) || backendExpiryMs < existingExpiryMs) {
          nextExpiresAt = String(result.expires_at).trim();
        }
      }
      const nextExpiryMs = parseExpiryMs(nextExpiresAt);
      if (!Number.isFinite(nextExpiryMs) || Date.now() >= nextExpiryMs) {
        clearSession();
        return { ok: false, code: "SESSION_INVALID" };
      }
      session.expires_at = nextExpiresAt;
      session.user = result.user || current.user;
      safeStorageSet(localStorage, SESSION_KEY, JSON.stringify(session));
    }
    return result;
  }

  async function logout() {
    const session = readSession();
    try {
      if (session) await request("logout", { sessionToken: session.token });
    } finally {
      clearSession();
    }
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (event) => {
      if (!event) return;
      if (event.key !== null && event.key !== SESSION_KEY) return;
      if (event.newValue === null) {
        safeStorageRemove(sessionStorage, LEGACY_SESSION_KEY);
        safeStorageRemove(sessionStorage, SESSION_KEY);
        dispatchSessionCleared("storage_logout");
        return;
      }
      if (!parseValidSession(event.newValue, Date.now())) {
        clearSession();
        dispatchSessionCleared("storage_invalid");
      }
    });
  }

  async function listBrands(sessionToken) {
    return request("listBrands", { sessionToken });
  }

  async function createBrand(sessionToken, brand) {
    return request("createBrand", { sessionToken, ...brand });
  }

  async function updateBrand(sessionToken, brandId, updates = {}) {
    return request("updateBrand", { sessionToken, brand_id: brandId, ...updates });
  }

  async function listPosts(sessionToken, options = {}) {
    return request("listPosts", { sessionToken, ...options });
  }

  async function createPost(sessionToken, post) {
    return request("createPost", { sessionToken, ...post });
  }

  async function updatePost(sessionToken, postId, updates = {}) {
    return request("updatePost", { sessionToken, post_id: postId, ...updates });
  }

  async function deletePost(sessionToken, postId) {
    return request("deletePost", { sessionToken, post_id: postId });
  }

  async function listMedia(sessionToken, options = {}) {
    return request("listMedia", { sessionToken, ...options });
  }

  async function uploadMedia(sessionToken, media) {
    return request("uploadMedia", { sessionToken, ...media });
  }

  async function deleteMedia(sessionToken, mediaId) {
    return request("deleteMedia", { sessionToken, media_id: mediaId });
  }

  async function replacePostMedia(sessionToken, postId, mediaIds = []) {
    return request("replacePostMedia", {
      sessionToken,
      post_id: postId,
      media_ids: Array.isArray(mediaIds) ? mediaIds : []
    });
  }

  async function replacePostTargets(sessionToken, postId, socialConnectionIds = []) {
    return request("replacePostTargets", {
      sessionToken,
      post_id: postId,
      social_connection_ids: Array.isArray(socialConnectionIds) ? socialConnectionIds : []
    });
  }

  async function startMetaOAuth(sessionToken) {
    return request("startMetaOAuth", { sessionToken });
  }

  async function listMetaPendingPages(sessionToken) {
    return request("listMetaPendingPages", { sessionToken });
  }

  async function listMetaPendingInstagramAccounts(sessionToken) {
    return request("listMetaPendingInstagramAccounts", { sessionToken });
  }

  async function listSocialConnections(sessionToken, options = {}) {
    return request("listSocialConnections", { sessionToken, ...options });
  }

  async function connectMetaPage(sessionToken, brandId, pageId) {
    return request("connectMetaPage", { sessionToken, brandId, pageId });
  }

  async function connectMetaInstagramAccount(sessionToken, brandId, igUserId) {
    return request("connectMetaInstagramAccount", { sessionToken, brandId, igUserId });
  }

  async function disconnectSocialConnection(sessionToken, socialConnectionId) {
    return request("disconnectSocialConnection", { sessionToken, social_connection_id: socialConnectionId });
  }

  function isValidTimeZone(timeZone) {
    const tz = String(timeZone || "").trim();
    if (!tz) return false;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date(0));
      return true;
    } catch (error) {
      return false;
    }
  }

  function resolveTimeZone(timeZone) {
    const tz = String(timeZone || "").trim();
    return isValidTimeZone(tz) ? tz : "Asia/Kolkata";
  }

  function getZonedParts(epochMs, timeZone) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    }).formatToParts(new Date(epochMs));
    const map = {};
    parts.forEach((part) => {
      if (part.type !== "literal") map[part.type] = Number(part.value);
    });
    return {
      year: map.year,
      month: map.month,
      day: map.day,
      hour: map.hour === 24 ? 0 : map.hour,
      minute: map.minute,
      second: map.second
    };
  }

  function zonedInputToUtcIso(localInput, timeZone) {
    const match = String(localInput || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) return "";
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6] || 0);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return "";
    const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, second);
    const probe = new Date(targetWallMs);
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
      return "";
    }
    const tz = String(timeZone || "").trim() || "Asia/Kolkata";
    if (!isValidTimeZone(tz)) return "";
    let guess = targetWallMs;
    for (let i = 0; i < 2; i += 1) {
      const p = getZonedParts(guess, tz);
      const wallMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
      guess += targetWallMs - wallMs;
    }
    const check = getZonedParts(guess, tz);
    if (Date.UTC(check.year, check.month - 1, check.day, check.hour, check.minute, check.second) !== targetWallMs) {
      return "";
    }
    return new Date(guess).toISOString();
  }

  function utcToZonedInput(utcValue, timeZone) {
    const ms = Date.parse(String(utcValue || "").trim());
    if (!Number.isFinite(ms)) return "";
    const p = getZonedParts(ms, resolveTimeZone(timeZone));
    const pad = (n) => String(n).padStart(2, "0");
    return [p.year, pad(p.month), pad(p.day)].join("-") + "T" + pad(p.hour) + ":" + pad(p.minute);
  }

  function zonedDateKey(value, timeZone) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) {
      const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
      return match ? match[1] : "";
    }
    const p = getZonedParts(ms, resolveTimeZone(timeZone));
    const pad = (n) => String(n).padStart(2, "0");
    return [p.year, pad(p.month), pad(p.day)].join("-");
  }

  function formatZonedDateTime(value, timeZone, options = {}) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return raw;
    const tz = resolveTimeZone(timeZone);
    const fmtOpts = options.dateOnly
      ? { timeZone: tz, day: "numeric", month: "short", year: "numeric" }
      : { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" };
    return new Intl.DateTimeFormat("en-IN", fmtOpts).format(new Date(ms)) + " (" + tz + ")";
  }

  window.SMMTime = Object.freeze({
    isValidTimeZone,
    zonedInputToUtcIso,
    utcToZonedInput,
    zonedDateKey,
    formatZonedDateTime
  });

  window.SMMApi = Object.freeze({
    request, login, getSession, logout, readSession, clearSession,
    listBrands, createBrand, updateBrand, listPosts, createPost, updatePost, deletePost,
    listMedia, uploadMedia, deleteMedia, replacePostMedia, replacePostTargets,
    startMetaOAuth, listMetaPendingPages, listMetaPendingInstagramAccounts, listSocialConnections, connectMetaPage, connectMetaInstagramAccount, disconnectSocialConnection
  });
})();
