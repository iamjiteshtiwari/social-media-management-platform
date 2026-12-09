/**
 * Synthetic-only tests for Meta OAuth initiation.
 *
 * These tests replace the session/config/state dependencies temporarily and
 * restore them in finally. They do not read Script Properties, access Sheets
 * or Drive, make network requests, call Meta, or create real OAuth state rows.
 */

function testMetaOAuthInitiationService() {
  const originalValidateSessionToken = validateSessionToken_;
  const originalGetConfiguration = getMetaOAuthInitiationConfiguration_;
  const originalCreateState = createMetaOAuthState_;

  let passed = 0;
  let stateCreateCalls = 0;
  const failures = [];

  function check(name, condition) {
    if (condition) {
      passed++;
    } else {
      failures.push(name);
    }
  }

  try {
    validateSessionToken_ = function (token) {
      if (token !== "synthetic-session-token") return null;
      return {
        user: { user_id: "synthetic-user-001" },
        session_id: "synthetic-session-001"
      };
    };

    getMetaOAuthInitiationConfiguration_ = function () {
      return {
        appId: "123456789012345",
        configId: "987654321098765",
        redirectUri: "https://script.google.com/macros/s/SYNTHETIC_DEPLOYMENT/exec"
      };
    };

    createMetaOAuthState_ = function (userId, sessionId) {
      stateCreateCalls++;
      check("Server-side user ID passed to state service", userId === "synthetic-user-001");
      check("Server-side session ID passed to state service", sessionId === "synthetic-session-001");
      return {
        state: "synthetic-state-001",
        expires_at: "2026-12-09T12:10:00.000Z"
      };
    };

    const result = startMetaOAuth_("synthetic-session-token");
    check("Authenticated initiation succeeds", result.ok === true);
    check("Initiation success code returned", result.code === "META_OAUTH_INITIATED");
    check("Authorization URL returned", typeof result.authorization_url === "string");
    check("State expiry returned", result.expires_at === "2026-12-09T12:10:00.000Z");
    check("Login URL uses Meta OAuth endpoint", result.authorization_url.indexOf(META_OAUTH_DIALOG_BASE + "?") === 0);
    check("Login URL includes config ID", result.authorization_url.indexOf("config_id=987654321098765") !== -1);
    check("Login URL requests authorization code", result.authorization_url.indexOf("response_type=code") !== -1);
    check("Login URL includes state", result.authorization_url.indexOf("state=synthetic-state-001") !== -1);

    const callsBeforeInvalidSession = stateCreateCalls;
    const invalidResult = startMetaOAuth_("invalid-session-token");
    check("Invalid session is rejected", invalidResult.ok === false && invalidResult.code === "SESSION_INVALID");
    check("Invalid session does not create OAuth state", stateCreateCalls === callsBeforeInvalidSession);
  } catch (error) {
    failures.push("Unexpected test error: " + String(error && error.message || error));
  } finally {
    validateSessionToken_ = originalValidateSessionToken;
    getMetaOAuthInitiationConfiguration_ = originalGetConfiguration;
    createMetaOAuthState_ = originalCreateState;
  }

  const report = {
    ok: failures.length === 0,
    passed: passed,
    failed: failures.length,
    total: passed + failures.length,
    failures: failures
  };

  Logger.log("META OAUTH INITIATION TEST:");
  Logger.log(JSON.stringify(report, null, 2));
  return report;
}
