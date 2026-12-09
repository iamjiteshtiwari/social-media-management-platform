# Meta OAuth TEST patch — controlled import

Target: the existing **SMM Backend TEST** Apps Script project only.

## Important: do not replace the whole Apps Script project

The latest supplied TEST export contains 45 Apps Script files. The GitHub branch is a focused development branch and is not a complete replacement export. Do not use a full-project push from this folder and do not delete any existing Apps Script files.

## Files to update (8 existing files)

Copy the complete contents from this branch into the matching existing Apps Script files:

- Api.gs
- Config.gs
- LoginService.gs
- Schema.gs
- SessionService.gs
- SheetRepository.gs
- MetaOAuthStateService.gs
- MetaOAuthService.gs

## Files to add (3 new files)

Create these files in the existing Apps Script project and copy their complete contents from this branch:

- MetaTokenVaultService.gs
- MetaOAuthCallbackService.gs
- MetaConnectionService.gs

Do not create duplicate files if any of these names already exist. If one already exists, compare it before replacing.

## Scope

This patch implements the TEST Facebook OAuth callback, token vault bridge, Facebook Page discovery, and selected Page-to-brand connection endpoints.

It does not change the production deployment, live frontend branch, Meta app settings, or publish a real post.

## Before deployment

1. Confirm the target project is **SMM Backend TEST** (not SMM Gateway Signature Proof TEST, Social Platform Integration POC, or production).
2. Keep a copy of the current Apps Script project/export.
3. Apply the 8 updates and 3 additions only.
4. Save the project. Do not deploy until the project is reviewed and the required Script Properties are confirmed.
5. The callback URL must match the deployed TEST web app URL ending in `/exec?action=metaCallback`.

No Apps Script import or deployment has been performed by this patch.