import test from 'node:test'
import assert from 'node:assert/strict'
import { validateSubmission } from '../supabase/functions/submit-order/validation.mjs'
import { config } from '../src/config.js'
import { api } from '../src/api.js'
const id = '11111111-1111-4111-8111-111111111111'
const details = { request_id: id, challenge: 'verified-by-edge', p_customer_name: 'Test Buyer', p_phone: '09171234567', p_fulfillment: 'pickup', p_payment_method: 'cash', p_requested_date: '2027-01-01', p_requested_time: '12:00', p_delivery_address: '', p_map_link: '', p_landmark: '', p_note: '', p_lines: [{ variant_id: id, quantity: 1 }] }

test('guest validation only forwards whitelisted fields; ignores client prices', () => {
  const result = validateSubmission({ ...details, subtotal: 1, admin: true })
  assert.equal(result.payload.subtotal, undefined)
  assert.equal(result.payload.admin, undefined)
  assert.equal(result.payload.p_lines[0].quantity, 1)
})
test('guest validation rejects no challenge, malicious URLs, excessive and fractional quantities', () => {
  for (const patch of [{ challenge: '' }, { p_map_link: 'javascript:alert(1)' }, { p_note: 'x'.repeat(501) }, { p_lines: [{ variant_id: id, quantity: 1.5 }] }, { p_lines: [{ variant_id: id, quantity: 11 }, { variant_id: id, quantity: 10 }] }]) {
    assert.throws(() => validateSubmission({ ...details, ...patch }))
  }
})
test('guest validation normalizes repeated variant IDs', () => {
  assert.deepEqual(validateSubmission({ ...details, p_lines: [{ variant_id: id, quantity: 1 }, { variant_id: id, quantity: 2 }] }).payload.p_lines, [{ variant_id: id, quantity: 3 }])
})

const response = (body, status = 200) => new Response(JSON.stringify(body), { status })
const session = (expires_at = Date.now()/1000 + 3600) => ({ access_token: 'user-jwt', refresh_token: 'refresh-token', expires_at })
function setup() {
  const map = new Map()
  globalThis.sessionStorage = { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) }
  config.supabaseUrl = 'https://example.supabase.co'
  config.supabaseAnonKey = 'sb_publishable_example'
  return map
}

async function completeLogin(email, password) {
  const backend = globalThis.fetch
  let verifiedSession
  globalThis.fetch = async (url, opts) => {
    if (url.includes('grant_type=password')) {
      verifiedSession = await (await backend(url, opts)).json()
      return response({ access_token: 'password-only' })
    }
    if (url.endsWith('/user')) return response({ factors: [{ id: 'test', factor_type: 'totp', status: 'verified' }] })
    if (url.endsWith('/test/challenge')) return response({ id: 'challenge' })
    if (url.endsWith('/test/verify')) {
      assert.deepEqual(JSON.parse(opts.body), { challenge_id: 'challenge', code: '123456' })
      return response(verifiedSession)
    }
    return backend(url, opts)
  }
  try {
    await api.signIn(email, password)
    assert.equal(api.currentSession(), null)
    await api.verifyCode('123456')
  } finally {
    globalThis.fetch = backend
  }
}

test('non-owner login fails closed and public catalog sends no user token', async () => {
  setup()
  let anonymous = false
  globalThis.fetch = async (url, opts) => {
    if (url.includes('grant_type=password')) {
      assert.equal(opts.headers.Authorization, undefined)
      return response(session())
    }
    if (url.includes('is_shop_admin')) return response(false)
    if (url.includes('logout')) return response({})
    if (url.includes('/products?')) { anonymous = true; assert.equal(opts.headers.Authorization, undefined); return response([]) }
    throw Error('Unexpected request')
  }
  await assert.rejects(completeLogin('user@example.invalid', 'password'), /Owner verification failed/)
  assert.equal(api.currentSession(), null)
  await api.products()
  assert.equal(anonymous, true)
  await assert.rejects(api.adminOrders(), /session expired/i)
})
test('failed admin RPC does not retain unverified tokens', async () => {
  setup()
  globalThis.fetch = async url => url.includes('grant_type=password') ? response(session()) : response({ message: 'unavailable' }, 503)
  await assert.rejects(completeLogin('owner@example.invalid', 'password'), /unavailable/)
  assert.equal(api.currentSession(), null)
})
test('parallel admin reads refresh once; guest reads never send owner token', async () => {
  setup()
  let refreshes = 0
  globalThis.fetch = async (url, opts) => {
    if (url.includes('grant_type=password')) return response(session(Date.now()/1000 + 10))
    if (url.includes('is_shop_admin')) return response(true)
    if (url.includes('grant_type=refresh_token')) { refreshes++; await new Promise(r => setTimeout(r, 20)); return response(session()) }
    if (url.includes('/products?') && !url.includes('inventory')) assert.equal(opts.headers.Authorization, undefined)
    else assert.equal(opts.headers.Authorization, 'Bearer user-jwt')
    return response([])
  }
  await completeLogin('owner@example.invalid', 'password')
  await Promise.all([api.adminOrders(), api.expenses(), api.inventoryAdjustments(), api.products()])
  assert.equal(refreshes, 1)
})
test('mutation is not retried after authentication error; local credentials are cleared', async () => {
  setup()
  let mutations = 0
  globalThis.fetch = async url => {
    if (url.includes('grant_type=password')) return response(session())
    if (url.includes('is_shop_admin')) return response(true)
    mutations++; return response({ message: 'Unauthorized' }, 401)
  }
  await completeLogin('owner@example.invalid', 'password')
  await assert.rejects(api.confirmOrder(id, 0, 0))
  assert.equal(mutations, 1)
  assert.equal(api.currentSession(), null)
})
test('idle timeout clears credentials before a protected request', async () => {
  const map = setup()
  map.set('pili.supabase.session', JSON.stringify({ ...session(), lastActivity: Date.now() - 31 * 60_000 }))
  globalThis.fetch = async () => { throw Error('Must not contact backend') }
  await assert.rejects(api.adminOrders(), /session expired/i)
  assert.equal(api.currentSession(), null)
})
test('guest submission calls edge only and never includes owner token', async () => {
  setup()
  globalThis.fetch = async (url, opts) => {
    assert.match(url, /\/functions\/v1\/submit-order$/)
    assert.equal(opts.headers.Authorization, undefined)
    const data = JSON.parse(opts.body)
    assert.equal(data.challenge, 'challenge')
    assert.equal(data.request_id, id)
    return response({ order_id: id, order_code: 'PP-TEST' })
  }
  assert.equal((await api.submitOrder({ customer_name: 'Guest' }, [{ id, quantity: 1 }], 'challenge', id)).order_code, 'PP-TEST')
})
test('transient refresh failure preserves session for a later retry', async () => {
  setup()
  let attempts = 0
  globalThis.fetch = async url => {
    if (url.includes('grant_type=password')) return response(session(Date.now()/1000 + 5))
    if (url.includes('is_shop_admin')) return response(true)
    if (url.includes('grant_type=refresh_token')) {
      if (++attempts === 1) return response({ message: 'Temporary outage' }, 503)
      return response(session())
    }
    return response([])
  }
  await completeLogin('owner@example.invalid', 'password')
  await assert.rejects(api.expenses(), /Temporary outage/)
  assert.ok(api.currentSession())
  assert.deepEqual(await api.expenses(), [])
  assert.equal(attempts, 2)
})
test('logout during refresh prevents late token restoration', async () => {
  setup()
  let finish, started
  const pending = new Promise(r => { started = r })
  globalThis.fetch = async url => {
    if (url.includes('grant_type=password')) return response(session(Date.now()/1000 + 5))
    if (url.includes('is_shop_admin')) return response(true)
    if (url.includes('grant_type=refresh_token')) { started(); return new Promise(r => { finish = r }) }
    if (url.includes('logout')) return response({})
    throw Error('Unexpected request')
  }
  await completeLogin('owner@example.invalid', 'password')
  const request = api.expenses()
  await pending
  await api.signOut()
  finish(response(session()))
  await assert.rejects(request, /Session ended/)
  assert.equal(api.currentSession(), null)
})

