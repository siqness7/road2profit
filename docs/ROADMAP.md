# Roadmap

## Current release v1.1.1
Public event name: BEAT THE ODDS. Branding: Road2profit by Siqness7. No changes to the financial model or schedule.

## Baseline v1.1.0
English public UI, bilingual admin, countdown, manual ledger and SVG chart, optional Twitch player, social links, responsive layout, banner-inspired styling. Logo/banner are WordPress media; the site-level favicon is configured separately.

## Release acceptance checks
- Confirm correct page content and no language toggle on mobile and desktop.
- Check timer with a test schedule, actual-end behavior and second-phase start using non-production data.
- Validate separate sums for tips/withdrawals and chart of balance records; check absence of fabricated results.
- Confirm Twitch link and optional player work under the site's HTTPS hostname.
- Confirm domain, SSL, public visibility and correct homepage assignment.
- Review accessibility, privacy, age warning and gambling risk disclosures.

## Next development
- Add automated integration tests and a staging deployment.
- Improve data refresh error handling, cache behavior and accessibility of graph and timer.
- Document reviewed deployment and rollback process; consider enabling automated deployment only after successful manual release.
