/**
 * Meta OAuth initiation — TEST implementation.
 *
 * Authenticates the existing SMM session server-side, creates a short-lived
 * one-time OAuth state, and returns a Facebook Login for Business URL.
 *
 * This module does not exchange authorization codes, call the Graph API, save
 * provider tokens, or modify SocialConnections. Those are separate steps.
 *
 * Required private Script Properties:
 * - META_APP_ID
 * - META_CONFIG_ID
 * - META_REDIRECT_URI
 *
 * META_APP_SECRET is intentionally not read during initiation. It is required
 * only by the server-side authorization-code exchange step.
 */

const META_OAUTH_DIALOG_BASE = "https://www.facebook.com/v26.0/dialog/oauth";

/**
 * Starts the Meta connection flow for the currently authenticated SMM user.
 *
 * @param {string} sessionToken Browser session token from the existing login.
 * @return {{ok:boolean, code:string, authorization_url?:string, expires_at?:string}}
 */
function startMetaOAuth_(sessionToken) {
  const token = String(sessionToken || "");
  const context = validateSessionToken_(token);

  if (!context || !context.user || !context.user.user_id || !context.session_id) {
    return { ok: false, code: "SESSION_INVALID" };
  }

  const configuration = getMetaOAuthInitiationConfiguration_();

  // Identity is derived only from the validated server-side session context.
  const stateRecord = createMetaOAuthState_(
    String(context.user.user_id),
    String(context.session_id)
  );

  const authorizationUrl = buildMetaAuthorizationUrl_({
    appId: configuration.appId,
    configId: configuration.configId,
    redirectUri: configuration.redirectUri,
    state: stateRecord.state
  });

  return {
    ok: true,
    code: "META_OAUTH_INITIATED",
    authorization_url: authorizationUrl,
    expires_at: stateRecord.expires_at
  };
}

/** Reads and validates only the private values needed to start OAuth. */
function getMetaOAuthInitiationConfiguration_() {
  const appId = getRequiredPrivateProperty_(AppConfig.PROPERTY.META_APP_ID);
  const configId = getRequiredPrivateProperty_(AppConfig.PROPERTY.META_CONFIG_ID);
  const redirectUri = getRequiredPrivateProperty_(AppConfig.PROPERTY.META_REDIRECT_URI);

  if (!/^\d+$/.test(appId)) {
    throw new Error("INVALID_PRIVATE_CONFIGURATION:META_APP_ID");
  }
  if (!/^\d+$/.test(configId)) {
    throw new Error("INVALID_PRIVATE_CONFIGURATION:META_CONFIG_ID");
  }

  // The callback must be the fixed HTTPS Apps Script web-app endpoint.
  // Do not accept browser-supplied redirect destinations.
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(redirectUri)) {
    throw new Error("INVALID_PRIVATE_CONFIGURATION:META_REDIRECT_URI");
  }

  return {
    appId: appId,
    configId: configId,
    redirectUri: redirectUri
  };
}

/** Builds the authorization URL without exposing any private app secret. */
function buildMetaAuthorizationUrl_(values) {
  if (!values || !values.appId || !values.configId ||
      !values.redirectUri || !values.state) {
    throw new Error("META_OAUTH_URL_INPUT_REQUIRED");
  }

  const parameters = [
    ["client_id", values.appId],
    ["redirect_uri", values.redirectUri],
    ["config_id", values.configId],
    ["response_type", "code"],
    ["display", "page"],
    ["state", values.state]
  ];

  const query = parameters.map(function (entry) {
    return encodeURIComponent(entry[0]) + "=" + encodeURIComponent(entry[1]);
  }).join("&");

  return META_OAUTH_DIALOG_BASE + "?" + query;
}
