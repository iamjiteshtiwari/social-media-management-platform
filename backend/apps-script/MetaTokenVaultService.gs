/**
 * Meta provider token vault — isolated personal-use TEST implementation.
 *
 * Provider tokens are stored only in Apps Script Script Properties, never in
 * Sheets, API responses, logs, or Git. Script Properties are visible to project
 * editors; this is a TEST bridge, not a production multi-tenant vault.
 *
 * A production deployment must replace this adapter with a dedicated secret
 * manager and per-user access controls before onboarding other users.
 */
const META_TOKEN_PROPERTY_PREFIX = "META_PROVIDER_TOKEN_V1_";
const META_PENDING_PAGES_PREFIX = "META_PENDING_PAGES_V1_";
const META_USER_TOKEN_REF_PREFIX = "META_USER_TOKEN_REF_V1_";

function storeMetaProviderToken_(record) {
  const accessToken = String(record && record.access_token || "");
  const ownerUserId = String(record && record.owner_user_id || "").trim();
  if (!accessToken || accessToken.length > 8192 || !ownerUserId) {
    throw new Error("META_TOKEN_RECORD_INVALID");
  }

  const reference = META_TOKEN_PROPERTY_PREFIX + Utilities.getUuid().replace(/-/g, "");
  const value = {
    access_token: accessToken,
    token_type: String(record.token_type || "bearer"),
    owner_user_id: ownerUserId,
    asset_type: String(record.asset_type || "user"),
    expires_at: String(record.expires_at || ""),
    created_at: new Date().toISOString()
  };

  const serialized = JSON.stringify(value);
  if (serialized.length > 8500) throw new Error("META_TOKEN_RECORD_TOO_LARGE");
  PropertiesService.getScriptProperties().setProperty(reference, serialized);
  return reference;
}

/**
 * Internal server-only resolver. Never return this result from a public route.
 */
function getMetaProviderToken_(reference) {
  const key = String(reference || "");
  if (!new RegExp("^" + META_TOKEN_PROPERTY_PREFIX + "[A-Fa-f0-9]{32}$").test(key)) {
    return null;
  }

  const raw = PropertiesService.getScriptProperties().getProperty(key);
  if (!raw) return null;

  let record;
  try {
    record = JSON.parse(raw);
  } catch (error) {
    return null;
  }

  if (!record || !record.access_token || !record.owner_user_id) return null;
  if (record.expires_at) {
    const expiry = Date.parse(record.expires_at);
    if (!Number.isFinite(expiry) || Date.now() >= expiry) return null;
  }
  return record;
}

function deleteMetaProviderToken_(reference) {
  const key = String(reference || "");
  if (!new RegExp("^" + META_TOKEN_PROPERTY_PREFIX + "[A-Fa-f0-9]{32}$").test(key)) {
    return false;
  }
  PropertiesService.getScriptProperties().deleteProperty(key);
  return true;
}

function metaUserPropertySuffix_(userId) {
  const normalized = String(userId || "").trim();
  if (!normalized) throw new Error("META_USER_ID_REQUIRED");
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    normalized,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest).replace(/=+$/g, "");
}

function saveMetaUserTokenReference_(userId, tokenReference) {
  const suffix = metaUserPropertySuffix_(userId);
  if (!getMetaProviderToken_(tokenReference)) throw new Error("META_TOKEN_REFERENCE_INVALID");
  PropertiesService.getScriptProperties().setProperty(
    META_USER_TOKEN_REF_PREFIX + suffix,
    String(tokenReference)
  );
}

function saveMetaPendingPages_(userId, pages) {
  const suffix = metaUserPropertySuffix_(userId);
  const safePages = (Array.isArray(pages) ? pages : []).map(function (page) {
    return {
      page_id: String(page.page_id || ""),
      page_name: String(page.page_name || ""),
      tasks: Array.isArray(page.tasks) ? page.tasks.map(String).slice(0, 20) : [],
      token_reference: String(page.token_reference || "")
    };
  });

  const serialized = JSON.stringify(safePages);
  if (serialized.length > 8500) throw new Error("META_PENDING_PAGE_LIST_TOO_LARGE");
  PropertiesService.getScriptProperties().setProperty(
    META_PENDING_PAGES_PREFIX + suffix,
    serialized
  );
  return safePages.length;
}

function getMetaPendingPages_(userId) {
  const suffix = metaUserPropertySuffix_(userId);
  const raw = PropertiesService.getScriptProperties().getProperty(
    META_PENDING_PAGES_PREFIX + suffix
  );
  if (!raw) return [];
  try {
    const pages = JSON.parse(raw);
    return Array.isArray(pages) ? pages : [];
  } catch (error) {
    return [];
  }
}

function removeMetaPendingPage_(userId, pageId) {
  const suffix = metaUserPropertySuffix_(userId);
  const key = META_PENDING_PAGES_PREFIX + suffix;
  const remaining = getMetaPendingPages_(userId).filter(function (page) {
    return String(page.page_id || "") !== String(pageId || "");
  });
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(remaining));
  return remaining.length;
}
