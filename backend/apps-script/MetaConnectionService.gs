/**
 * Facebook Page connection services — TEST backend.
 *
 * The browser receives only page metadata. Page tokens stay in the private
 * Meta token vault; SocialConnections stores only token_reference.
 */
function listMetaPendingPages_(sessionToken) {
  const context = validateSessionToken_(String(sessionToken || ""));
  if (!context || !context.user || !context.user.user_id) {
    return { ok: false, code: "SESSION_INVALID" };
  }

  const pages = getMetaPendingPages_(String(context.user.user_id));
  return {
    ok: true,
    code: "META_PENDING_PAGES_LISTED",
    pages: pages.map(function (page) {
      return {
        page_id: String(page.page_id || ""),
        page_name: String(page.page_name || ""),
        tasks: Array.isArray(page.tasks) ? page.tasks : []
      };
    })
  };
}

function connectMetaPage_(sessionToken, brandId, pageId) {
  const context = validateSessionToken_(String(sessionToken || ""));
  if (!context || !context.user || !context.user.user_id) {
    return { ok: false, code: "SESSION_INVALID" };
  }

  const userId = String(context.user.user_id);
  const selectedBrandId = String(brandId || "").trim();
  const selectedPageId = String(pageId || "").trim();
  if (!selectedBrandId || !selectedPageId) {
    return { ok: false, code: "BRAND_AND_PAGE_REQUIRED" };
  }

  const pendingPages = getMetaPendingPages_(userId);
  const page = pendingPages.filter(function (item) {
    return String(item.page_id || "") === selectedPageId;
  })[0];
  const pageTokenRecord = page && page.token_reference
    ? getMetaProviderToken_(page.token_reference) : null;
  if (!page || !pageTokenRecord ||
      String(pageTokenRecord.owner_user_id || "") !== userId ||
      String(pageTokenRecord.asset_type || "") !== "facebook_page") {
    return { ok: false, code: "META_PAGE_NOT_AVAILABLE" };
  }

  const operational = getOperationalContextForUser_(userId);
  const brands = getRequiredSheet_(operational.workbook, "Brands");
  const brandMatch = findRecordByValue_(brands, "brand_id", selectedBrandId);
  if (!brandMatch) return { ok: false, code: "BRAND_NOT_AVAILABLE" };
  const brand = rowToRecord_(brands, brandMatch);
  if (String(brand.status || "").toLowerCase() !== "active") {
    return { ok: false, code: "BRAND_NOT_AVAILABLE" };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, code: "TRY_AGAIN" };
  try {
    const master = getMasterSpreadsheet_();
    const connections = getRequiredSheet_(master, "SocialConnections");
    const records = readSheetRecords_(connections);
    let existing = null;

    records.forEach(function (record, index) {
      if (String(record.user_id || "") === userId &&
          String(record.platform || "").toLowerCase() === "facebook" &&
          String(record.platform_account_id || "") === selectedPageId) {
        existing = { record: record, rowNumber: index + 2 };
      }
    });

    const now = new Date().toISOString();
    const tokenRecord = pageTokenRecord;
    const fields = {
      user_id: userId,
      brand_id: selectedBrandId,
      platform: "facebook",
      platform_account_id: selectedPageId,
      account_display_name: String(page.page_name || ""),
      connection_status: "connected",
      granted_scopes: "",
      updated_at: now,
      token_reference: String(page.token_reference),
      token_expires_at: String(tokenRecord.expires_at || ""),
      last_validated_at: now,
      last_error_code: "",
      disconnected_at: ""
    };

    if (existing) {
      if (String(existing.record.brand_id || "") !== selectedBrandId) {
        return { ok: false, code: "META_PAGE_ALREADY_CONNECTED_TO_ANOTHER_BRAND" };
      }
      updateSheetRowFields_(connections, existing.rowNumber, fields);
      removeMetaPendingPage_(userId, selectedPageId);
      return {
        ok: true,
        code: "META_PAGE_CONNECTION_REFRESHED",
        social_connection_id: String(existing.record.social_connection_id || "")
      };
    }

    const connectionId = Utilities.getUuid();
    appendRecord_(connections, Object.assign({
      social_connection_id: connectionId,
      connected_at: now
    }, fields));

    removeMetaPendingPage_(userId, selectedPageId);
    appendAuditEvent_({
      user_id: userId,
      action: "facebook_page_connected",
      outcome: "success",
      details: { social_connection_id: connectionId, platform_account_id: selectedPageId }
    });

    return {
      ok: true,
      code: "META_PAGE_CONNECTED",
      social_connection_id: connectionId,
      page_id: selectedPageId,
      page_name: String(page.page_name || ""),
      brand_id: selectedBrandId
    };
  } finally {
    lock.releaseLock();
  }
}
