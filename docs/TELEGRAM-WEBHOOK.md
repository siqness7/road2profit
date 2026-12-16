# Telegram webhook – phase 1 (disabled by default)

POST /api/telegram-webhook receives only channel_post and edited_channel_post for the exact numeric channel ID. It verifies Telegram's X-Telegram-Bot-Api-Secret-Token using a separate secret. It stores a minimal event record in a **private** Vercel Blob store, with a deterministic update-ID path, non-overwriting writes, duplicate confirmation and 30-day TTL. No sender profile, private messages, raw payload, media download, AI call, publication or Telegram mutation. On storage failure return 503 for retry. This is a receiver, not an autonomous agent or a complete message history.

Activation prerequisites (do not activate until verified):
- Confirm storage usage/cost and create/connect a dedicated private Blob store (production only, verify BLOB_READ_WRITE_TOKEN). Blob billing is separate from AI Gateway. TTL 30 days is a proposed initial retention policy; confirm before activation.
- Store TELEGRAM_WEBHOOK_SECRET as a distinct production-only Secret generated with openssl rand -hex 32 on a trusted device. Configure TELEGRAM_CHANNEL_ID as the exact numeric ID verified by the owner; do not use usernames for access checks. Set TELEGRAM_WEBHOOK_ENABLED=true only when ready.
- Verify the production receiver is reachable from Telegram without disabling existing Control Center protection. Use a dedicated receiver domain/project or an already approved public production domain; never disclose a global Vercel bypass secret to Telegram.
- Verify no other service (including Upload Post) uses getUpdates/long polling; getWebhookInfo alone cannot prove this. Telegram supports only one webhook per bot, and getUpdates cannot run concurrently. Confirm owner authorization before setWebhook. Preserve pending updates (drop_pending_updates=false).
- Register webhook via secure server-side operation with allowed_updates ["channel_post","edited_channel_post"], secret_token equal to the independent webhook secret, and max_connections=1 initially. Never put bot token or webhook secret in URLs, chat, source or logs. Review getWebhookInfo after registration and test with a neutral owner-created channel post; verify private storage and deduplication. No automatic registration implemented in this phase.
- For rollback, use deleteWebhook with drop_pending_updates=false, after coordination with other clients; disable receiver only after successful removal.

Run node --test tests/*.test.cjs. Tests use synthetic data and mocked storage; live private Blob and Telegram delivery require separate verification.
