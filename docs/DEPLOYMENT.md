# GitHub to WordPress.com deployment

1. Grant the WordPress.com GitHub app access to this repository. Grant the ChatGPT GitHub connector repository access separately if needed.
2. In WordPress.com site dashboard, open Settings > Repositories and connect siqness7/road2profit.
3. Select branch deploy/plugin, target directory /wp-content/plugins/road2profit-dashboard, and turn automatic deployment OFF. Only the plugin-only branch has the proper root structure. Never deploy the project root to / or /wp-content.
4. Review the files, confirm the WordPress site/database backup, then start a manual deployment only after approval. Verify the resulting version, dashboard, admin, and public REST endpoint. Connecting alone does not deploy or verify runtime behavior.
5. Keep main and develop for reviewed source. After a validated change on main, rebuild the plugin-only snapshot deliberately, reviewing its contents before updating the deployment branch. Reconcile histories without silently force-pushing. Test before enabling automatic deployment.

This document specifies the intended connection, not proof that the WordPress application has been authorized or that a deployment has succeeded. Check the actual site deployment status before release.
