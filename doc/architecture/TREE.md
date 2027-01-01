# TREE — Estrutura Real em Disco (Talk2TM)

> **Gerada do disco (`find . -maxdepth 4 -not -path '*/node_modules*' -not -path '*/.aistudio*'`) em `2026-12-31`**.
> **`.git`:** `AUSENTE` | **Localização:** `doc/architecture/TREE.md` | **Referência estável:** artefactos com hash em `dist/assets/` são omitidos nominalmente por volatilidade entre builds.

```text
.
├── .env.example
├── .firebaserc
├── .github/
│   ├── copilot-instructions.md
│   └── workflows/
│       ├── ci.yml
│       ├── firebase-deploy.yml
│       ├── reset-accounts.yml
│       ├── supabase-deploy.yml
│       ├── supabase-keepalive.yml
│       └── sync-lockfile.yml
├── .gitignore
├── AGENTS.md
├── README.md
├── bun.lock
├── dist/ (saída de build gerada pelo Vite; nomes com hash omitidos por volatilidade)
│   ├── assets/ (bundles JS/CSS com content-hash + aistudio/ + lock-bg-editorial.webp)
│   ├── firebase-applet-config.json
│   ├── icon-talk2tm.svg
│   ├── index.html
│   ├── manifest.json
│   └── sw.js
├── doc/
│   ├── architecture/
│   │   ├── ARCHITECTURE.md
│   │   ├── DEPENDENCY-MAP.md
│   │   └── TREE.md
│   ├── audits/
│   │   └── VALIDATION.md
│   ├── execution/
│   │   ├── CHANGELOG.md
│   │   ├── CHECKIN-LIVE-RUNBOOK.md
│   │   ├── E2E-ISOLATION-RUNBOOK.md
│   │   ├── L3-EXERCISE.md
│   │   ├── L4-EXERCISE.md
│   │   ├── L4-R-FIX.md
│   │   └── L4-R-FORENSICS.md
│   ├── governance/
│   │   ├── AEG-CONSTITUTION.md
│   │   ├── CONTROL-TRACEABILITY.md
│   │   ├── DECISIONS.md
│   │   └── OPERATING-PROTOCOL.md
│   └── planning/
│       ├── MASTER-PLAN.md
│       └── TASKS.md
├── firebase-applet-config.json
├── firebase-blueprint.json
├── firebase.json
├── firestore.indexes.json
├── firestore.rules
├── index.html
├── metadata.json
├── package.json
├── playwright.config.ts
├── public/
│   ├── assets/
│   │   ├── aistudio/ (31 ficheiros estáticos + .gitignore)
│   │   └── lock-bg-editorial.webp
│   ├── firebase-applet-config.json
│   ├── icon-talk2tm.svg
│   ├── manifest.json
│   └── sw.js
├── render.yaml
├── scripts/
│   ├── check-governance.mjs
│   ├── check-governance.test.mjs
│   ├── reset-accounts.mjs
│   └── sync-phone-metadata.mjs
├── src/
│   ├── activities.ts
│   ├── app/
│   │   ├── auth-onboarding.ts
│   │   ├── connect-hub.ts
│   │   ├── dating-safety.ts
│   │   └── media-notifications.ts
│   ├── app.ts
│   ├── config.ts
│   ├── conversation.ts
│   ├── dating.ts
│   ├── firebase/
│   │   ├── admin.ts
│   │   ├── diagnostic.ts
│   │   └── firestore.ts
│   ├── geo.ts
│   ├── growth.ts
│   ├── i18n/
│   │   ├── index.ts
│   │   ├── locales/
│   │   │   ├── en.ts
│   │   │   ├── es.ts
│   │   │   ├── fr.ts
│   │   │   └── pt.ts
│   │   └── types.ts
│   ├── identity.ts
│   ├── liveness.ts
│   ├── main.ts
│   ├── media/
│   │   ├── engine/
│   │   │   ├── capture.ts
│   │   │   ├── coordinator.ts
│   │   │   ├── crypto.ts
│   │   │   ├── index.ts
│   │   │   ├── processor.ts
│   │   │   ├── transport.ts
│   │   │   ├── types.ts
│   │   │   └── vault.ts
│   │   └── photo.ts
│   ├── notifications.ts
│   ├── observability.ts
│   ├── privacy.ts
│   ├── referral.ts
│   ├── safety.ts
│   ├── storage/
│   │   └── indexeddb.ts
│   ├── style.css
│   ├── types.ts
│   ├── ui/
│   │   ├── admin.ts
│   │   ├── dating/
│   │   │   ├── avatar.ts
│   │   │   ├── dom-builder.ts
│   │   │   ├── photo-helpers.ts
│   │   │   ├── renderers.ts
│   │   │   └── types.ts
│   │   ├── dating-panel.ts
│   │   ├── dom/
│   │   │   ├── activity-modal.ts
│   │   │   ├── chat-renderer.ts
│   │   │   ├── connect-builder.ts
│   │   │   ├── entry-views.ts
│   │   │   ├── modals-core.ts
│   │   │   ├── modals-onboarding.ts
│   │   │   └── profile-drawer.ts
│   │   ├── dom.ts
│   │   ├── google-onboarding-wizard.ts
│   │   ├── lockscreen.ts
│   │   ├── media-exchange-modal.ts
│   │   ├── phone-input.ts
│   │   └── pwa-prompt.ts
│   ├── utils/
│   │   ├── build-info.ts
│   │   ├── phone-metadata.ts
│   │   ├── phone.ts
│   │   ├── sanitize.ts
│   │   └── unread.ts
│   ├── vault-provider.ts
│   └── vite-env.d.ts
├── storage.rules
├── supabase/
│   ├── README.md
│   ├── config.toml
│   ├── functions/
│   │   ├── activity-checkin/
│   │   │   └── index.ts
│   │   ├── dating-discovery/
│   │   │   └── index.ts
│   │   ├── dating-photo/
│   │   │   └── index.ts
│   │   └── liveness-verify/
│   │       └── index.ts
│   └── migrations/
│       ├── 20261204_photo_storage_quota.sql
│       ├── 20261211_universal_media_relay.sql
│       ├── 20261230_activity_checkin_ratelimit.sql
│       ├── 20270101_dating_geo_discovery.sql
│       └── 20270102_liveness_verification.sql
├── tests/
│   ├── e2e/
│   │   ├── account-isolation.spec.ts
│   │   ├── fixtures/
│   │   │   └── auth-isolation.fixture.ts
│   │   └── helpers/
│   │       ├── emulator-admin.ts
│   │       └── storage-inspector.ts
│   ├── firestore.rules.test.ts
│   ├── media-engine.test.ts
│   ├── talk2tm.test.ts
│   ├── test-diagnostic.ts
│   ├── test-realtime.ts
│   ├── verify-live-authz.ts
│   └── verify-live-checkin.ts
├── tsconfig.json
└── vite.config.ts
```
