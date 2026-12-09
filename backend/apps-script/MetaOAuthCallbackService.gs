/**
 * Meta OAuth callback and Facebook Page discovery — TEST implementation.
 *
 * Requires the existing Meta OAuth state service and active Apps Script
 * Script Properties: META_APP_ID, META_APP_SECRET, META_REDIRECT_URI.
 * Tokens are held by MetaTokenVaultService in Script Properties; only token
 * references and non-secret page metadata are retained for the next step.
 */
const META_GRAPH_API_VERSION = "v26.0";

function handleMetaOAuthCallback_(params) {
  const input = params || {};
  const state = String(input.state || "").trim();
  const stateContext = consumeMetaOAuthState_(state);

  if (!stateContext) {
    return metaOAuthCallbackPage_(false, "This connection request expired or was already used.");
  }

  if (input.error || input.error_reason) {
    return metaOAuthCallbackPage_(false, "Facebook authorization was cancelled or denied.");
  }

  const code = String(input.code || "").trim();
  if (!code || code.length > 4096) {
    return metaOAuthCallbackPage_(false, "Facebook did not return a valid authorization code.");
  }

  try {
    if (!isMetaOAuthSessionActive_(stateContext)) {
      return metaOAuthCallbackPage_(false, "Your SMM session has expired. Sign in and try again.");
    }

    const configuration = getMetaOAuthCallbackConfiguration_();
    const shortToken = exchangeMetaAuthorizationCode_(code, configuration);
    const longToken = exchangeMetaLongLivedUserToken_(
      shortToken.access_token,
      configuration
    );
    const userToken = longToken.access_token;
    const expiry = metaTokenExpiryIso_(longToken.expires_in);

    const profile = metaGraphGet_("/me", {
      fields: "id,name"
    }, userToken, configuration.appSecret);

    const userTokenReference = storeMetaProviderToken_({
      access_token: userToken,
      owner_user_id: stateContext.user_id,
      asset_type: "user",
      token_type: longToken.token_type || "bearer",
      expires_at: expiry
    });

    const discoveredPages = discoverMetaFacebookPages_(
      userToken,
      stateContext.user_id,
      expiry,
      configuration.appSecret
    );

    saveMetaUserTokenReference_(stateContext.user_id, userTokenReference);
    const pendingCount = saveMetaPendingPages_(
      stateContext.user_id,
      discoveredPages
    );

    console.log("META_OAUTH_CALLBACK_COMPLETED");
    return metaOAuthCallbackPage_(
      true,
      "Facebook authorization completed. " + pendingCount +
        " Page(s) were found. Return to SMM to select a Page and connect it to a brand."
    );
  } catch (error) {
    console.error("META_OAUTH_CALLBACK_FAILED");
    return metaOAuthCallbackPage_(
      false,
      "Facebook connection could not be completed. Return to SMM and try again."
    );
  }
}

function getMetaOAuthCallbackConfiguration_() {
  const appId = getRequiredPrivateProperty_(AppConfig.PROPERTY.META_APP_ID);
  const appSecret = getRequiredPrivateProperty_(AppConfig.PROPERTY.META_APP_SECRET);
  const redirectUri = getRequiredPrivateProperty_(AppConfig.PROPERTY.META_REDIRECT_URI);

  if (!/^\d+$/.test(appId)) throw new Error("META_APP_ID_INVALID");
  if (appSecret.length < 16) throw new Error("META_APP_SECRET_INVALID");
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec\?action=metaCallback$/.test(redirectUri)) {
    throw new Error("META_REDIRECT_URI_INVALID");
  }

  return {
    appId: appId,
    appSecret: appSecret,
    redirectUri: redirectUri
  };
}

function isMetaOAuthSessionActive_(context) {
  const userId = String(context && context.user_id || "");
  const sessionId = String(context && context.session_id || "");
  if (!userId || !sessionId) return false;

  const sessions = getRequiredSheet_(getMasterSpreadsheet_(), "Sessions");
  const match = findRecordByValue_(sessions, "session_id", sessionId);
  if (!match) return false;

  const session = rowToRecord_(sessions, match);
  if (String(session.user_id || "") !== userId || session.revoked_at) return false;
  const expiry = Date.parse(String(session.expires_at || ""));
  if (!Number.isFinite(expiry) || Date.now() >= expiry) return false;

  const user = getUserById_(userId);
  return Boolean(user && canAccountAuthenticate_(user));
}

function exchangeMetaAuthorizationCode_(code, configuration) {
  const url = "https://graph.facebook.com/" + META_GRAPH_API_VERSION +
    "/oauth/access_token?" + metaQueryString_({
      client_id: configuration.appId,
      client_secret: configuration.appSecret,
      redirect_uri: configuration.redirectUri,
      code: code
    });

  const result = metaFetchJson_(url);
  if (!result.access_token) throw new Error("META_CODE_EXCHANGE_FAILED");
  return result;
}

function exchangeMetaLongLivedUserToken_(shortToken, configuration) {
  const url = "https://graph.facebook.com/" + META_GRAPH_API_VERSION +
    "/oauth/access_token?" + metaQueryString_({
      grant_type: "fb_exchange_token",
      client_id: configuration.appId,
      client_secret: configuration.appSecret,
      fb_exchange_token: shortToken
    });

  const result = metaFetchJson_(url);
  if (!result.access_token) throw new Error("META_LONG_LIVED_TOKEN_EXCHANGE_FAILED");
  return result;
}

function discoverMetaFacebookPages_(userToken, ownerUserId, userExpiry, appSecret) {
  const response = metaGraphGet_("/me/accounts", {
    fields: "id,name,access_token,tasks",
    limit: "100"
  }, userToken, appSecret);

  const rows = Array.isArray(response.data) ? response.data : [];
  const pages = [];

  rows.forEach(function (page) {
    const pageId = String(page.id || "").trim();
    const pageName = String(page.name || "").trim();
    const pageToken = String(page.access_token || "");
    if (!pageId || !pageToken) return;

    const reference = storeMetaProviderToken_({
      access_token: pageToken,
      owner_user_id: ownerUserId,
      asset_type: "facebook_page",
      token_type: "bearer",
      // Page-token expiry is not assumed to match the user-token expiry.
      // Leave blank until a dedicated token-debug/validation flow records it.
      expires_at: ""
    });

    pages.push({
      page_id: pageId,
      page_name: pageName,
      tasks: Array.isArray(page.tasks) ? page.tasks : [],
      token_reference: reference
    });
  });

  return pages;
}

function metaGraphGet_(path, parameters, accessToken, appSecret) {
  const query = Object.assign({}, parameters || {});
  query.access_token = accessToken;
  query.appsecret_proof = metaAppSecretProof_(accessToken, appSecret);

  const url = "https://graph.facebook.com/" + META_GRAPH_API_VERSION +
    path + "?" + metaQueryString_(query);
  return metaFetchJson_(url);
}

function metaFetchJson_(url) {
  const response = UrlFetchApp.fetch(url, {
    method: "get",
    muteHttpExceptions: true,
    followRedirects: false
  });
  const status = response.getResponseCode();
  let body;
  try {
    body = JSON.parse(response.getContentText() || "{}");
  } catch (error) {
    throw new Error("META_RESPONSE_INVALID");
  }
  if (status < 200 || status >= 300 || body.error) {
    throw new Error("META_GRAPH_REQUEST_FAILED");
  }
  return body;
}

function metaAppSecretProof_(accessToken, appSecret) {
  const bytes = Utilities.computeHmacSha256Signature(
    String(accessToken),
    String(appSecret)
  );
  return bytes.map(function (byte) {
    return ("0" + (byte & 255).toString(16)).slice(-2);
  }).join("");
}

function metaQueryString_(values) {
  return Object.keys(values).map(function (key) {
    return encodeURIComponent(key) + "=" +
      encodeURIComponent(String(values[key]));
  }).join("&");
}

function metaTokenExpiryIso_(expiresIn) {
  const seconds = Number(expiresIn);
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  return new Date(Date.now() + seconds * 1000).toISOString();
}

function metaOAuthCallbackPage_(success, message) {
  const heading = success ? "Facebook connected" : "Connection not completed";
  const color = success ? "#166534" : "#991b1b";
  const safeMessage = String(message || "").replace(/[&<>"]/g, function (character) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[character];
  });
  return HtmlService.createHtmlOutput(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + heading + '</title></head><body style="font:16px Arial,sans-serif;max-width:560px;margin:12vh auto;padding:24px;line-height:1.5">' +
    '<h2 style="color:' + color + '">' + heading + '</h2><p>' + safeMessage + '</p>' +
    '<p>You can close this tab and return to your SMM workspace.</p></body></html>'
  ).setTitle(heading);
}
