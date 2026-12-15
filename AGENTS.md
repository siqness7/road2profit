# Road2Profit development instructions

- Work on develop or a feature branch based on develop; review before merging to main. Never force-push or overwrite existing history. Do not deploy without explicit approval.
- The plugin source lives in wordpress/road2profit-dashboard/. The source release is v1.1.1. Verify the installed version before deploying. Public brand: Road2profit by Siqness7; event heading: BEAT THE ODDS. The name describes a personal story, not a claim that casino odds can be overcome. Preserve the WordPress option r2p_dashboard_v1, shortcode [road2profit_dashboard], and public read-only REST interface unless an explicitly reviewed migration is required.
- English-only public UI; bilingual Czech/English administration. Preserve the red/gold/purple dark theme, responsive layout, legible currency values and user-supplied branding. Page-level styles and media assignments are separate from plugin code.
- Store amounts in integer euro cents, timestamps in Unix seconds; display times in Europe/Prague. A balance snapshot is not a transaction. Tips and withdrawals are separate; never mix tips with gambling gains. Never fabricate results or present the experiment as an earning strategy. Retain the 18+ and loss/addiction risk disclosures.
- Keep admin writes capability-checked and nonce-protected, validate inputs, escape output, and do not introduce automated gambling, payment handling or casino-account integrations.
- Never commit secrets, account credentials, private ledger rows or database dumps. Use synthetic data for tests.
- Run PHP lint and node --check; additionally test in staging on desktop/mobile, REST availability, timing boundaries, ledger calculations and Twitch embed before release. Document changes in docs/CHANGELOG.md and increment version consistently when releasing.
- Only a reviewed plugin-only snapshot belongs on deploy/plugin. Target /wp-content/plugins/road2profit-dashboard, never site root. Keep automatic deployment off until manual release and rollback have been verified.
- Keep user artwork attribution and do not imply that the plugin license also licenses the graphics.
