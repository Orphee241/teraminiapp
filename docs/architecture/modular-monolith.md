# Teraminiapp modular monolith

Teraminiapp remains one Next.js application, one GitHub repository, one deployment, and the existing Turso database. Business capabilities are separated by in-process code boundaries; a module is not a separate service or database.

## Module ownership

- `src/modules/documents/` — document access policy and document-specific rules.
- `src/modules/conversations/` — Michelle conversations, messages, and their schema.
- `src/modules/profiles/` — identity/profile, presence, country configuration, branding, logo ownership, and profile schema.
- `src/modules/administration/` — admin directory, role policy, audit log, and administration schema. Its read models explicitly depend on the profile and conversation repositories.
- `src/modules/media/` — general user uploads and attachment metadata.
- `src/modules/teams/` — client organization memberships and team schema.
- `src/modules/billing/` — document credits, payments, idempotent credit events, and billing schema.
- `src/modules/teradoc/` — CV document persistence, rendering contracts, and TeraDoc schema.
- `src/modules/notifications/` — notification events/deliveries and notification schema.
- `src/modules/shared/server/database.ts` — generic Turso/libSQL query transport and bounded read cache only.
- `src/modules/shared/server/object-storage.ts` — generic S3-compatible client and bucket configuration only.
- `src/modules/shared/server/rate-limit-infrastructure.ts` — the shared rate-limit capability and its own table.

## Dependency rules

1. Every API route is an HTTP adapter: it authenticates/validates the request, calls module server repositories, and translates the result to an HTTP response. Routes must never import the database or object-storage adapters directly.
2. A module may use its own implementation and approved shared infrastructure. Cross-module calls must use the owning module's server repository boundary. Pure, client-safe domain contracts (such as administration role permissions) may be imported from the other module's root; imports of another module's internal `server/infrastructure.ts` or `server` policy files are forbidden.
3. Each module owns its schema creation and backward-compatible migrations. A module initializes only its own tables; when a read model spans modules, it explicitly requests the required schema through those modules' repository boundaries.
4. Shared database and S3 adapters contain no business tables, migrations, role/profile/logo rules, or domain CRUD operations.
5. Keep public API contracts, status codes, ownership/tenant filters, idempotency behavior, signed downstream requests, and document currency/history semantics unchanged.
6. Preserve one application, one deployment, and the current Turso database. Do not create repositories, databases, or network services per module without a separate scaling/isolation requirement.

## Current boundary status

- API route files are scanned automatically by `src/app/components/architecture-boundaries.test.tsx`; direct shared-storage imports are rejected.
- Module source imports are scanned automatically; cross-module dependencies must resolve through a repository boundary.
- Profiles, conversations, administration, rate limits, teams, billing, TeraDoc, and notifications own their table DDL/bootstrap.
- Profile identity and logo operations, including durable logo-key ownership, live in the profiles module; general uploads live in media.
- The former `src/lib/storage.ts` mixed kernel has been removed. Only generic Turso query/cache and object-store client functions remain under `modules/shared/server/`.
- Git history stays in the single `teraminiapp` repository; the production deployment branch remains `b2-crud`.

This is a modular monolith: modules have explicit code and persistence boundaries while sharing one process, deployment, and database.
