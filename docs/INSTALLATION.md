# Installation and site setup

1. Back up the WordPress site and database. Do not uninstall the existing plugin to upgrade it.
2. Requires WordPress with permission to install plugins and PHP 7.4+ (prefer a maintained PHP version). Package the wordpress/road2profit-dashboard directory as an installable ZIP, including the directory itself. Install/update via Plugins > Add New > Upload Plugin; activate it if necessary.
3. Add a Shortcode block containing [road2profit_dashboard] to the challenge page. For the existing site, preserve page ID 3, its media and its configuration. Use the no-title page template if supported.
4. In Road2Profit administration configure start time in Europe/Prague, Twitch username, and HTTPS social URLs. Leave actual end empty until the event ends. A second phase start is optional and is manually configured.
5. Upload the logo and banner and apply the page styling described in wordpress/site/PAGE-SETUP.md. Set the logo or derived icon as the WordPress site icon.
6. Preview and verify on desktop and mobile before publishing. Publishing and making the page the static homepage are separate operations. Verify the public domain and valid HTTPS before enabling the embedded player.

### Updating safely
The option r2p_dashboard_v1 holds configuration and ledger entries. The source files do not contain this data. Back up that option/database before changes; do not delete the option or overwrite it with test data. Keep the v1.1.0 ZIP available for rollback.
