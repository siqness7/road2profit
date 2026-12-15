# Technical architecture

## Plugin
- road2profit-dashboard.php: registers admin menu r2p-dashboard, nonce-protected admin POST actions, shortcode and a public read-only REST endpoint. Admin writes require manage_options. Settings and rows are stored in the r2p_dashboard_v1 option. Amounts are represented in integer euro cents; timestamps in Unix seconds, displayed in Europe/Prague. A maximum of 5,000 ledger rows is accepted.
- dashboard.js: English UI, DOM-based rendering, 30-second state refresh and one-second timer; graph from recorded balances; optional Twitch iframe with the current hostname as parent. The player is loaded by user action on eligible widths, with an external link available on mobile. No Twitch live status API is implemented by this plugin.
- dashboard.css: responsive grid and dark red/gold/purple overrides. WordPress page-level styling is separate.

## REST API
GET /wp-json/road2profit/v1/state exposes start, phase2, ended, Twitch username, public social links, serverNow and ledger rows (kind, cents, time). Row UUIDs are removed from the response. The endpoint is intentionally public and requests no-store caching. Do not store sensitive or identifying financial data in these entries.

## Operational semantics
balance is an actual balance snapshot, not an incremental gain. tip and withdrawal are individual transactions summed independently. The graph uses only balance snapshots. No external financial integration or payments. The €350 start and €3,500 target are hardcoded display values, not verified earnings or guaranteed outcomes. The timer is schedule-driven, not a verification that streaming or gambling occurred. Phase 2 starts only when its configured timestamp is reached; there is no automated condition checking target attainment. Never infer actual results from the countdown.

## Known limitations
Syntax checks are not a full browser or integration test. Confirm REST accessibility, saved options, mobile viewport, countdown around boundaries, embed availability, and caching in a non-production environment. The timestamp of the last rendered refresh may not change when the state is otherwise unchanged. The v1.1.1 release changes event text and asset cache versions only, based on the verified v1.1.0 source. Installed server-side bytes have not been independently compared.
