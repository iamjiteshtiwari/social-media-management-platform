
/**
 * Apps Script request router.
 *
 * Public registration/OTP routes require an explicit private feature flag.
 * Login/session routes use the existing server-side session service.
 *
 * Browser session transport:
 * - The client sends the session token in the JSON request body.
 * - The server validates the token through SessionService.
 * - The frontend stores the token in sessionStorage.
 *
 * Security hardening (including XSS protection) remains a later task.
 * Never expose secrets, raw tokens in logs, or internal exception details.
 */

function doGet(e) {
  const params = e && e.parameter ? e.parameter : {};
  const action = String(params.action || "health");

  // Public health endpoint
  if (action === "health") {
    return jsonResponse_(getPublicHealth_());
  }

  // Meta OAuth callback
  if (action === "metaCallback") {
    return handleMetaOAuthCallback_(params);
  }

  return jsonResponse_({
    ok: false,
    code: "ACTION_NOT_AVAILABLE",
    message: "This operation is not enabled."
  });
}

function doPost(e) {
  let payload;

  // 1. Parse and validate request body.
  try {
    const raw = e && e.postData && e.postData.contents;

    if (!raw) {
      throw new Error("EMPTY_BODY");
    }

    payload = JSON.parse(raw);

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("INVALID_BODY");
    }

  } catch (error) {
    return jsonResponse_({
      ok: false,
      code: "INVALID_REQUEST",
      message: "A valid JSON request body is required."
    });
  }

  const action = String(payload.action || "");

  // 2. Public health endpoint.
  if (action === "health") {
    return jsonResponse_(getPublicHealth_());
  }

  // 3. Route operations.
  try {

    // PUBLIC REGISTRATION AND EMAIL OTP
    if (
      action === "register" ||
      action === "verifyEmail" ||
      action === "resendEmailCode"
    ) {
      if (
        getPrivateProperty_(
          AppConfig.PROPERTY.ENABLE_PUBLIC_REGISTRATION
        ) !== "YES"
      ) {
        return jsonResponse_({
          ok: false,
          code: "REGISTRATION_NOT_ENABLED",
          message: "Account registration is not available yet."
        });
      }

      if (action === "register") {
        return jsonResponse_(
          registerAccount_(normalizeCaptchaField_(payload))
        );
      }

      if (action === "verifyEmail") {
        return jsonResponse_(
          verifyRegistrationEmailOtp_(payload)
        );
      }

      return jsonResponse_(
        resendRegistrationEmailOtp_(normalizeCaptchaField_(payload))
      );
    }


    // PASSWORD RECOVERY
    if (
      action === "requestPasswordReset" ||
      action === "resetPassword"
    ) {
      if (
        getPrivateProperty_(
          AppConfig.PROPERTY.ENABLE_PUBLIC_RECOVERY
        ) !== "YES"
      ) {
        return jsonResponse_({
          ok: false,
          code: "RECOVERY_NOT_ENABLED",
          message: "Password recovery is not available yet."
        });
      }

      if (action === "requestPasswordReset") {
        return jsonResponse_(
          requestPasswordReset_(normalizeCaptchaField_(payload))
        );
      }

      return jsonResponse_(
        resetPassword_(normalizeCaptchaField_(payload))
      );
    }


    // LOGIN
    if (action === "login") {
      return jsonResponse_(
        loginAccount_(normalizeCaptchaField_(payload))
      );
    }


    // LOGOUT
    if (action === "logout") {
      const sessionToken = String(payload.sessionToken || "");

      return jsonResponse_(
        logoutAccount_(sessionToken)
      );
    }


    // VALIDATE CURRENT SESSION
    if (action === "getSession") {
      const sessionToken = String(payload.sessionToken || "");

      return jsonResponse_(
        getCurrentSession_(sessionToken)
      );
    }
    // START META OAUTH
    if (action === "startMetaOAuth") {
      const sessionToken = String(payload.sessionToken || "");

      return jsonResponse_(
        startMetaOAuth_(sessionToken)
      );
    }

    // LIST BRANDS FOR THE AUTHENTICATED USER
    if (action === "listBrands") {
      const context = validateSessionToken_(String(payload.sessionToken || ""));
      if (!context || !context.user || !context.user.user_id) {
        return jsonResponse_({ ok: false, code: "SESSION_INVALID" });
      }
      return jsonResponse_(listUserBrands_(String(context.user.user_id)));
    }

    // CREATE A BRAND FOR THE AUTHENTICATED USER
    if (action === "createBrand") {
      const context = validateSessionToken_(String(payload.sessionToken || ""));
      if (!context || !context.user || !context.user.user_id) {
        return jsonResponse_({ ok: false, code: "SESSION_INVALID" });
      }
      try {
        return jsonResponse_(
          createUserBrand_(String(context.user.user_id), payload)
        );
      } catch (brandError) {
        const code = String(brandError && brandError.message || "");
        if (["INVALID_BRAND", "USER_RESOURCES_NOT_READY", "TRY_AGAIN"].indexOf(code) >= 0) {
          return jsonResponse_({ ok: false, code: code });
        }
        throw brandError;
      }
    }

    // LIST FACEBOOK PAGES DISCOVERED DURING META OAUTH
    if (action === "listMetaPendingPages") {
      return jsonResponse_(
        listMetaPendingPages_(String(payload.sessionToken || ""))
      );
    }

    // CONNECT A SELECTED FACEBOOK PAGE TO A USER BRAND
    if (action === "connectMetaPage") {
      return jsonResponse_(
        connectMetaPage_(
          String(payload.sessionToken || ""),
          String(payload.brandId || ""),
          String(payload.pageId || "")
        )
      );
    }

    // ACCOUNT ADMINISTRATION NOT ENABLED THROUGH THIS ROUTER
    if (
      action === "deleteOwnAccount" ||
      action === "adminApproveUser" ||
      action === "adminSetAccountStatus"
    ) {
      return jsonResponse_({
        ok: false,
        code: "ACTION_NOT_AVAILABLE",
        message: "This operation is not enabled."
      });
    }


    // UNKNOWN ACTION
    return jsonResponse_({
      ok: false,
      code: "ACTION_NOT_AVAILABLE",
      message: "This operation is not enabled."
    });

  } catch (error) {

    // 4. Safe error handling.
    const errorCode = String(error && error.message || "");

    if (errorCode === "INVALID_REGISTRATION") {
      return jsonResponse_({
        ok: false,
        code: "INVALID_REGISTRATION",
        message: "Check the required fields and try again."
      });
    }

    // Do not expose internal errors, spreadsheet details or stack traces.
    console.error("API_OPERATION_FAILED");

    return jsonResponse_({
      ok: false,
      code: "TEMPORARILY_UNAVAILABLE",
      message: "The request could not be completed. Please try again later."
    });
  }
}


/**
 * Normalize CAPTCHA field names received from the frontend.
 */
function normalizeCaptchaField_(payload) {
  const normalized = Object.assign({}, payload);

  if (!normalized.captchaToken) {
    normalized.captchaToken = String(
      payload.captcha_token || ""
    );
  }

  return normalized;
}


/**
 * Return JSON response.
 */
function jsonResponse_(value) {
  return ContentService
    .createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
