const { timingSafeEqual } = require('node:crypto');

function authorized(header, key) {
  if (!key || key.length < 32 || typeof header !== 'string') return false;
  const a = Buffer.from(header), b = Buffer.from('Bearer ' + key);
  return a.length === b.length && timingSafeEqual(a, b);
}

function makeHandler({ env = process.env, fetcher = globalThis.fetch } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    }
    if (!authorized(req.headers.authorization, env.TELEGRAM_CONTROL_SECRET)) {
      return res.status(401).json({ ok: false, error: 'unauthorized' });
    }
    const token = env.TELEGRAM_BOT_API;
    const chat = env.TELEGRAM_CHAT_ID;
    if (!token || !/^\d+:[\w-]+$/.test(token) || !chat || !/^(@[A-Za-z0-9_]+|-\d+)$/.test(chat)) {
      return res.status(503).json({ ok: false, error: 'telegram_not_configured' });
    }
    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    } catch {
      return res.status(400).json({ ok: false, error: 'invalid_body' });
    }
    const action = body.action;
    if (!['status', 'send'].includes(action)) {
      return res.status(400).json({ ok: false, error: 'unsupported_action' });
    }
    if (action === 'send' && (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 4096)) {
      return res.status(400).json({ ok: false, error: 'invalid_text' });
    }
    async function telegram(method, args = {}) {
      const response = await fetcher('https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args), redirect: 'error', signal: AbortSignal.timeout(10000)
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        const error = new Error('telegram_error');
        error.telegramCode = Number.isInteger(data.error_code) ? data.error_code : response.status;
        throw error;
      }
      return data.result;
    }
    try {
      if (action === 'status') {
        const bot = await telegram('getMe');
        const channel = await telegram('getChat', { chat_id: chat });
        if (channel.type !== 'channel') return res.status(409).json({ ok: false, error: 'not_a_channel' });
        const member = await telegram('getChatMember', { chat_id: channel.id, user_id: bot.id });
        const hook = await telegram('getWebhookInfo');
        return res.status(200).json({ ok: true, bot: bot.username, channel: channel.username,
          channel_id: channel.id, status: member.status, can_post: member.can_post_messages === true,
          can_edit: member.can_edit_messages === true, can_delete: member.can_delete_messages === true,
          webhook_configured: Boolean(hook.url), pending_updates: hook.pending_update_count });
      }
      if (env.TELEGRAM_ENABLE_SEND !== 'true') {
        return res.status(403).json({ ok: false, error: 'sending_disabled' });
      }
      const channel = await telegram('getChat', { chat_id: chat });
      if (channel.type !== 'channel') return res.status(409).json({ ok: false, error: 'not_a_channel' });
      const sent = await telegram('sendMessage', { chat_id: channel.id, text: body.text, link_preview_options: { is_disabled: true } });
      return res.status(200).json({ ok: true, message_id: sent.message_id, channel_id: sent.chat.id });
    } catch (error) {
      // Never expose Telegram request URLs, raw errors, message text or tokens.
      return res.status(502).json({ ok: false, error: 'telegram_request_failed', telegram_code: error.telegramCode || null });
    }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
