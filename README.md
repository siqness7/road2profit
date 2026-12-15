# Road2profit by Siqness7 | BEAT THE ODDS

WordPress dashboard documenting a personal gambling experiment. Current release: Road2Profit Dashboard v1.1.1, 15 December 2026. English public UI, bilingual administration, manually reported balances, tips and withdrawals. Gambling involves risk of financial loss and addiction. This is not an earning strategy. The plugin does not accept payments, execute wagers or connect to a casino account.

## Repository layout
- wordpress/road2profit-dashboard/: PHP, JS and CSS of the dashboard
- wordpress/site/: site setup and page styling
- assets/: artwork inventory and import instructions (binary files must be added separately unless verified present)
- docs/: installation, architecture, deployment, changelog and roadmap
- AGENTS.md: development rules

main is the reviewed baseline; develop is the development branch; deploy/plugin is intended to contain plugin files at its root for controlled WordPress deployments. Do not deploy the full project root to WordPress.

The repository is public. Do not commit credentials, private financial records, database dumps or private personal information. The plugin declares GPL-2.0-or-later; artwork is not covered by that declaration.

## Local checks
    php -l wordpress/road2profit-dashboard/road2profit-dashboard.php
    node --check wordpress/road2profit-dashboard/dashboard.js
