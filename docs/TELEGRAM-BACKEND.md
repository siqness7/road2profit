# Telegram integration — phase 1

Isolated Vercel Node.js function, no WordPress code changes. Endpoint: POST /api/telegram (application/json). Authenticate with Authorization: Bearer <control secret>. Never use the bot token as the control secret.

Production environment variables:
- TELEGRAM_BOT_API: existing bot token (Secret).
- TELEGRAM_CHAT_ID: existing channel username or numeric ID.
- TELEGRAM_CONTROL_SECRET: independent randomly generated secret (at least 32 characters); keep in Vercel and the authorized caller only.
- TELEGRAM_ENABLE_SEND: omit or false initially. Set true only after status verification and approval to publish.

Request {"action":"status"} checks bot identity, channel, administrator permissions and whether another webhook exists. It does not change Telegram state or expose the webhook URL. Request {"action":"send","text":"Testovací příspěvek."} sends plain text to the configured channel only when enabled. No automatic retries of writes. A timeout does not prove a send failed; verify before retrying.

Local synthetic tests: node --test tests/telegram.test.cjs. No real credentials required. Do not merge or deploy production without review. For preview integration tests use a separate test bot and channel, not production credentials. Vercel deployment protection may additionally require authorized access. Live status test follows approved deployment and secret setup.

Webhook registration is deliberately deferred until current webhook ownership is known and a durable update store, deduplication, and secret-header verification exist. No polling, registration, edits, deletes, autonomous scheduling, or agent integration in phase 1. Do not publish until the owner explicitly approves the particular content. Telegram Bot API is not a full historical message reader. Runtime logs are not a durable audit trail.
