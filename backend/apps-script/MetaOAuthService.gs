
/**
 * Meta OAuth — TEST backend.
 * Starts Facebook Login for Business using the existing session
 * and one-time OAuth state lifecycle.
 */

function startMetaOAuth_(sessionToken) {
  const context = validateSessionToken_(sessionToken);

  if (!context || !context.user || !context.user.user_id) {
    return {
      ok: false,
      code: "SESSION_INVALID"
    };
  }

  const appId = getRequiredPrivateProperty_(
    AppConfig.PROPERTY.META_APP_ID
  );

  const configId = getRequiredPrivateProperty_(
    AppConfig.PROPERTY.META_CONFIG_ID
  );

  const redirectUri = getRequiredPrivateProperty_(
    AppConfig.PROPERTY.META_REDIRECT_URI
  );

  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec\?action=metaCallback$/.test(redirectUri)) {
    throw new Error("INVALID_PRIVATE_CONFIGURATION:META_REDIRECT_URI");
  }

  const sessionId = String(context.session_id || "").trim();

  if (!sessionId) {
    throw new Error("META_OAUTH_SESSION_CONTEXT_MISSING");
  }

  const stateRecord = createMetaOAuthState_(
    String(context.user.user_id),
    sessionId
  );

  const params = {
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: "code",
    state: stateRecord.state,
    config_id: configId
  };

  const query = Object.keys(params)
    .map(function (key) {
      return encodeURIComponent(key) + "=" +
        encodeURIComponent(params[key]);
    })
    .join("&");

  return {
    ok: true,
    authorization_url:
      "https://www.facebook.com/dialog/oauth?" + query,
    expires_at: stateRecord.expires_at
  };
}
