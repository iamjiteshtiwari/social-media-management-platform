"use strict";

/*
 * SMM API client — TEST deployment only.
 * Session credentials are held in sessionStorage for this first release.
 * This is a consciously temporary transport choice; XSS hardening is deferred.
 */
(() => {
  const API_URL = "https://script.google.com/macros/s/AKfycbzkVWUwlVAAQtK_Oz4UwdGOy4m4Iq1HD2eIGHuBz1XuCpoa8LWvSheWrsI883mMqWdR-A/exec";
  const SESSION_KEY = "smm-session-v1";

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
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (!session || typeof session.token !== "string" || !session.token) return null;
      return session;
    } catch (error) {
      return null;
    }
  }

  function saveSession(session, user) {
    if (!session || typeof session.token !== "string" || !session.token) {
      throw new Error("API_SESSION_MISSING");
    }
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({
      token: session.token,
      expires_at: session.expires_at || "",
      user: user || null
    }));
  }

  function clearSession() {
    sessionStorage.removeItem(SESSION_KEY);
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
      clearSession();
    } else if (result.ok) {
      session.expires_at = result.expires_at || session.expires_at;
      session.user = result.user || session.user;
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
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

  async function listBrands(sessionToken) {
    return request("listBrands", { sessionToken });
  }

  async function createBrand(sessionToken, brand) {
    return request("createBrand", { sessionToken, ...brand });
  }

  async function startMetaOAuth(sessionToken) {
    return request("startMetaOAuth", { sessionToken });
  }

  async function listMetaPendingPages(sessionToken) {
    return request("listMetaPendingPages", { sessionToken });
  }

  async function connectMetaPage(sessionToken, brandId, pageId) {
    return request("connectMetaPage", { sessionToken, brandId, pageId });
  }

  window.SMMApi = Object.freeze({
    request, login, getSession, logout, readSession, clearSession,
    listBrands, createBrand, startMetaOAuth, listMetaPendingPages, connectMetaPage
  });
})();
