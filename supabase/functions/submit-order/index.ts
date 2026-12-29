import { validateSubmission } from './validation.mjs'

// Public guest endpoint. The challenge is verified here, never in the browser.
Deno.serve(async (req) => {
  const origin = Deno.env.get('SHOP_ORIGIN')
  const hostname = Deno.env.get('SHOP_HOSTNAME')
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY')
  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const cors = { 'Access-Control-Allow-Origin': origin || 'null', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'apikey, content-type', 'Vary': 'Origin' }
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  if (!origin || !hostname || !secret || !url || !service) return reply(503, { message: 'Online ordering is not configured.' })
  if (req.headers.get('origin') !== origin) return reply(403, { message: 'Origin not allowed.' })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return reply(405, { message: 'Method not allowed.' })
  if (!req.headers.get('content-type')?.startsWith('application/json')) return reply(415, { message: 'JSON required.' })
  // Cap streamed bytes, not only the caller-controlled Content-Length header.
  let raw = ''
  try {
    const reader = req.body?.getReader()
    if (!reader) return reply(400, { message: 'Missing request.' })
    const decoder = new TextDecoder()
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 24_000) { await reader.cancel(); return reply(413, { message: 'Request too large.' }) }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
  } catch { return reply(400, { message: 'Invalid request.' }) }
  let validated
  try { validated = validateSubmission(JSON.parse(raw)) }
  catch (error) { return reply(400, { message: error instanceof SyntaxError ? 'Invalid JSON.' : (error as Error).message }) }
  try {
    const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({ secret, response: validated.challenge }), signal: AbortSignal.timeout(8000),
    })
    if (!check.ok) return reply(503, { message: 'Verification unavailable. Try again.' })
    const verified = await check.json()
    if (verified.success !== true || verified.hostname !== hostname || verified.action !== 'order') return reply(403, { message: 'Verification expired or failed. Please verify again.' })
    const response = await fetch(`${url}/rest/v1/rpc/submit_verified_order`, {
      method: 'POST', headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_request_id: validated.requestId, p_payload: validated.payload }), signal: AbortSignal.timeout(12000),
    })
    const data = await response.json()
    if (!response.ok) {
      if (data.message === 'Order rate limit reached') return reply(429, { message: 'Too many order requests. Please wait and try again or message us.' })
      if (data.code === 'P0001') return reply(400, { message: 'Order details, availability or schedule changed. Check your basket or message us.' })
      return reply(503, { message: 'Could not save order. Please try again.' })
    }
    const row = data[0]
    if (!row?.order_code || !row?.order_id) return reply(503, { message: 'Could not verify order. Please retry.' })
    return reply(200, { order_id: row.order_id, order_code: row.order_code })
  } catch { return reply(503, { message: 'Temporarily unavailable. Please verify and retry.' }) }
})
