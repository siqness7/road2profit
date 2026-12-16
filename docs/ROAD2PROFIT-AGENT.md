# Road2Profit editorial agent – v0.1

Independent Vercel server-side assistant, not a ChatGPT Dot. Existing WordPress and Upload Post integration are unchanged. No tools for wagering, promoting gambling, accepting money, sending messages, editing messages or changing webhooks.

POST /api/agent, JSON, Authorization: Bearer <agent-only secret>. The owner must securely generate AGENT_CONTROL_SECRET (32 random bytes, e.g. openssl rand -hex 32) and store it as a production-only Secret. Use a separate secret from TELEGRAM_CONTROL_SECRET. Do not paste secrets into chat or commit them. Vercel deployment authentication must remain in force; use an authorized Vercel client.

Actions:
- {"action":"capabilities"} reports configuration without external requests.
- {"action":"status"} reads Telegram bot identity, channel and rights through the existing diagnostics handler. No webhook modification or publishing.
- {"action":"draft","language":"en","topic":"technical_update","facts":["The website is available."]} returns a reviewable draft. Other topics: project_update, community_rules, risk_notice. Languages en and cs. Never provide private personal data or credentials in facts.
- All other actions rejected. The agent has no tool calls or write capabilities.

Model: openai/gpt-5-mini via Vercel AI Gateway Chat Completions using the runtime x-vercel-oidc-token header (or VERCEL_OIDC_TOKEN in local/build contexts), with a fixed maximum of 800 completion tokens per call. AGENT_ENABLE_MODEL is disabled unless explicitly set to true. Before enabling, verify billing and configure an owner-approved project spending cap; review applicable provider privacy settings. No retries or automated paid calls. Human review is required for every draft. No persistent memory, database, scheduler, webhook receiver or autonomous publication in this phase.

Tests: node --test tests/*.test.cjs (synthetic data, no paid requests). Live Telegram and model calls must be verified by authorized owner after configuration. No production rollout without review.
