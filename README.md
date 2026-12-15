# COTG-SECURE-BRIDGE

A read-only bridge between ChatGPT, a Cloudflare Worker, an Android SAF companion, and a CodeOnTheGo IDE plugin.

**Primary documentation (Arabic):** [README_AR.md](README_AR.md)

## Components

- `worker.js`: OAuth-protected MCP endpoint and device command queue.
- `android/app`: standalone Android companion; reads only the user-selected SAF document tree.
- `android/plugin`: CodeOnTheGo plugin; reads only files already open in the IDE editor.
- `src/security.js`: shared path, scope, and content-safety helpers.
- `migrations/`: additive D1 migrations. These are not automatic.

## Security boundary

The v1 bridge is read-only. It does not provide shell, Git, Gradle, remote test execution, file writes, or file deletion. The Android app and IDE plugin use separate device identities.

## Android builds

Use CodeOnTheGo's Gradle task runner. This repository does not include a Gradle wrapper.

- `:app:assembleDebug`
- `:plugin:assemblePluginDebug`

Both Debug artifacts fail closed by default: their Worker origin is `https://cotg-secure-bridge-test.invalid`. To point a Debug build at a separately provisioned test Worker, pass `-PCOTG_DEBUG_WORKER_ORIGIN=https://YOUR-TEST-WORKER` to the Gradle invocation. The build rejects the known production Worker origin.

Release builds also default to the non-resolving `.invalid` origin. A release endpoint must be supplied explicitly with `-PCOTG_RELEASE_WORKER_ORIGIN=https://YOUR-APPROVED-WORKER`.

Do not use production endpoints for Debug builds.

## Cloudflare safety

The checked-in `wrangler.toml` binds the production D1 and KV resources. Do not deploy from this configuration, run D1 migrations against it, or use it as a test environment.

An isolated device-API staging Worker, D1 database, and KV namespace now exist. They are described by `worker.staging.js` and `wrangler.staging.toml`. The staging Worker intentionally has no OAuth/MCP implementation. Its pairing endpoint remains disabled until a new staging-only `PAIRING_CODE` secret is configured in Cloudflare.

The main `worker.js` still has a production OAuth issuer/resource origin. OAuth/MCP staging is therefore not ready. Android device-route testing and OAuth/MCP testing are separate readiness checks.

## Tests

The project tests use Node's built-in test runner:

```sh
node --test tests/*.test.mjs
```

A passing static test suite does not replace Android builds or end-to-end tests against isolated Cloudflare test resources.


## Isolated staging environment

The repository includes `wrangler.staging.toml` and `worker.staging.js` for a separate Cloudflare Worker, D1 database, and KV namespace. The staging Worker intentionally exposes only the read-only device API; it does **not** implement OAuth or MCP. Its `/health` response reports `mcp: false`.

The Android Debug build defaults to the staging Worker. Before pairing, configure a new high-entropy `PAIRING_CODE` secret on the staging Worker only. Do not reuse production secrets. Release builds continue to default to the non-resolving `.invalid` endpoint unless an explicit approved origin is supplied.
