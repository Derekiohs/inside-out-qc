# CRM integration — release checklist

This branch adds the owner-only CRM to the existing QC PWA. It reuses verified Firebase Auth and the existing Firestore service. It does not add a subscription, SMS gateway, new hosting service, or client-data migration. Actual Firestore usage may incur incremental costs under the existing billing plan.

- Clients, opportunities, pipeline, follow-ups and archived opportunities are separate from QC records. Records are scoped to the authenticated owner UID. The first release does not share records with staff or across owner accounts, convert opportunities to QC jobs, or support offline CRM writes. CRM reads are capped at 1,000 documents per collection per refresh and totals are flagged if incomplete. The CRM clears its in-memory records on session reset; no CRM PII is persisted in the PWA cache.
- Each client has a Google review draft button. Configure the actual Google Business Profile review link once under CRM → Review settings (Google Business Profile → Ask for reviews → Copy review link). The user copies/shares or opens an email draft and sends it themselves; only then should they mark it as sent. No automatic communications, incentivized reviews, or review gating.
- Authenticated active owner role, UID-scoped paths, explicit field validation, client-reference checks, timestamps, optimistic write preconditions, and denied deletes are covered in the local emulator. These prototype rules are intended to restrict CRM records to the owner; review and verify before broader use.

## Verification

- Existing full Node suite: 73 passed / 15 failed before and after integration (same failing test names). Resolve inherited test debt before claiming full regression coverage.
- Local Firestore emulator: CRM REST + adversarial rule checks and existing QC closeout integration both passed. Tests must use a local demo project, not production. With compatible Firebase CLI, Java and the Firebase test dependencies installed locally: `firebase emulators:exec --only firestore --project demo-iohs-crm "node --test crm-rules.emulator.cjs firestore-closeout.emulator.cjs"`.
- Chromium browser smoke test: `python tests/crm-ui.browser.py` (local Python Playwright and Chromium; optionally set CHROMIUM_EXECUTABLE). Uses synthetic data and blocks external network. Mobile and desktop viewports passed creation, stage update, review configuration, draft and manual sent tracking, pipeline figures, layout and role isolation. Physical iPhone/PWA testing remains outstanding.

## Release gate / rollback

1. Owner explicitly approves staging or production release. Before production, review Firebase rules changes against current deployed rules; save the previous rules and app commit; check current main and confirm no conflicting changes. Never overwrite live rules or deploy without exact approval.
2. Verify owner and non-owner account access using synthetic records on a safe staging build if available. Obtain approval before introducing staging infrastructure or charges.
3. Once approved for production, deploy additive Firestore rules first; merge the reviewed app branch only after successful rule deployment. Verify the versioned PWA update after refreshing/reopening it. On the physical iPhone, check current QC features, CRM navigation, client creation, opportunity updates, review draft and manual sent marker. Do not send a real review request during testing.
4. If the app release fails, revert app code with an appropriate new service-worker cache version after approval. Preserve CRM records; never delete records as part of rollback. Restore rules only after checking that the deployed app version and data remain compatible.
