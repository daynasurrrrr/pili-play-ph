import { config, isConfigured } from './config.js'

const SESSION_KEY = 'pili.supabase.session'
const IDLE_MS = 30 * 60_000
const BASE = () => config.supabaseUrl.replace(/\/$/, '')
let generation = 0
let refreshing = null

class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}
function session() {
  try {
    const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')
    return value?.access_token && value?.refresh_token && Number.isFinite(value.expires_at)
      && Number.isFinite(value.lastActivity) ? value : null
  } catch { return null }
}
function clearSession(notify = true) {
  generation++
  sessionStorage.removeItem(SESSION_KEY)
  if (notify && typeof window !== 'undefined') window.dispatchEvent(new Event('pili:session-ended'))
}
function storeSession(data, lastActivity = Date.now()) {
  const expires_at = data.expires_at ?? (Date.now() / 1000 + Number(data.expires_in))
  if (!data.access_token || !data.refresh_token || !Number.isFinite(expires_at)) throw new Error('Invalid authentication response.')
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ access_token: data.access_token, refresh_token: data.refresh_token, expires_at, lastActivity }))
}
function checkIdle() {
  const active = session()
  if (active && Date.now() - active.lastActivity >= IDLE_MS) { clearSession(); return false }
  return Boolean(active)
}
async function rawRequest(path, { method = 'GET', body, token, prefer, headers = {} } = {}) {
  if (!isConfigured()) throw new Error('Database not configured. Follow the README.')
  const response = await fetch(`${BASE()}${path}`, {
    method,
    headers: {
      apikey: config.supabaseAnonKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(prefer ? { Prefer: prefer } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const raw = await response.text()
  let data
  try { data = raw ? JSON.parse(raw) : null } catch { data = raw }
  if (!response.ok) throw new ApiError(data?.message || data?.error_description || data?.error || `Request failed (${response.status})`, response.status)
  return data
}
async function freshSession(force = false) {
  if (!checkIdle()) throw new ApiError('Your session expired. Sign in again.', 401)
  const active = session()
  if (!force && active.expires_at * 1000 - Date.now() > 60_000) return active
  if (refreshing?.generation === generation) return refreshing.promise
  const epoch = generation
  const promise = (async () => {
    try {
      const next = await rawRequest('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: active.refresh_token } })
      if (epoch !== generation || !checkIdle()) throw new ApiError('Session ended. Sign in again.', 401)
      storeSession(next, session().lastActivity)
      return session()
    } catch (error) {
      if (epoch === generation && [400, 401, 403].includes(error.status)) clearSession()
      throw error
    }
  })()
  refreshing = { generation: epoch, promise }
  try { return await promise } finally { if (refreshing?.promise === promise) refreshing = null }
}
async function request(path, options = {}) {
  if (options.public) return rawRequest(path, options)
  const epoch = generation
  const active = await freshSession()
  try {
    return await rawRequest(path, { ...options, token: active.access_token })
  } catch (error) {
    // Only retry reads. Retrying mutations can duplicate side effects.
    if (error.status !== 401 || epoch !== generation) throw error
    if ((options.method || 'GET') !== 'GET') { clearSession(); throw error }
    try {
      const next = session()?.access_token !== active.access_token ? session() : await freshSession(true)
      if (!next || epoch !== generation) throw new ApiError('Session ended.', 401)
      return await rawRequest(path, { ...options, token: next.access_token })
    } catch (retryError) {
      if (retryError.status === 401 && epoch === generation) clearSession()
      throw retryError
    }
  }
}
const query = (params) => new URLSearchParams(params).toString()

export const api = {
  isConfigured,
  currentSession: session,
  checkIdle,
  touchSession() {
    if (checkIdle()) storeSession(session(), Date.now())
  },
  async verifyAdmin() {
    const allowed = await request('/rest/v1/rpc/is_shop_admin', { method: 'POST', body: {} })
    if (allowed !== true) { await this.signOut(); throw new Error('This account is not authorized as shop administrator.') }
    return true
  },
  async signIn(email, password) {
    clearSession(false)
    const epoch = generation
    const data = await rawRequest('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } })
    if (epoch !== generation) throw new Error('Sign-in cancelled.')
    try {
      const allowed = await rawRequest('/rest/v1/rpc/is_shop_admin', { method: 'POST', body: {}, token: data.access_token })
      if (epoch !== generation || allowed !== true) throw new Error('This account is not authorized as shop administrator.')
      storeSession(data)
    } catch (error) {
      if (epoch === generation) clearSession()
      void rawRequest('/auth/v1/logout?scope=local', { method: 'POST', token: data.access_token }).catch(() => {})
      throw error
    }
  },
  async signOut() {
    const active = session()
    clearSession()
    if (active?.access_token && isConfigured()) await rawRequest('/auth/v1/logout?scope=local', { method: 'POST', token: active.access_token }).catch(() => {})
  },
  counts() { return request('/rest/v1/shop_counts?select=product_id,event,hits') },
  track(item,action) { return request('/rest/v1/rpc/shop_click',{method:'POST',body:{item,action},public:true}).catch(()=>{}) },
  async products() {
    const rows = await request(`/rest/v1/products?${query({
      select: 'id,name,description,category,contents,skills,materials,badge,gallery,demo,age_label,min_age_months,warnings,status',
      status: 'in.(in_stock,coming_soon)',
      order: 'name.asc',
    })}`, { public: true })
    if (!rows.length) return []
    const ids = rows.map((item) => item.id).join(',')
    const [variants, stocks] = await Promise.all([
      request(`/rest/v1/product_variants?${query({ select: 'id,product_id,name,detail,price,photo_url,sort_order,active', product_id: `in.(${ids})`, active: 'eq.true', order: 'sort_order.asc' })}`, { public: true }),
      request('/rest/v1/rpc/shop_options', { method: 'POST', body: {}, public: true }),
    ])
    const stockById = new Map(stocks.map((stock) => [stock.variant_id, stock]))
    return rows.map((product) => ({
      ...product,
      variants: variants.filter((variant) => variant.product_id === product.id).map((variant) => ({ ...variant, in_stock:false, ...stockById.get(variant.id) })),
    }))
  },
  async submitOrder(order, cartLines, challenge, requestId) {
    const data = await request('/functions/v1/submit-order', {
      public: true,
      method: 'POST',
      body: {
        challenge, request_id: requestId,
        p_customer_name: order.customer_name,
        p_phone: order.phone,
        p_fulfillment: order.fulfillment,
        p_requested_date: order.requested_date,
        p_requested_time: order.requested_time,
        p_delivery_address: order.delivery_address,
        p_map_link: order.map_link,
        p_landmark: order.landmark,
        p_payment_method: order.payment_method,
        p_note: order.note,
        p_lines: cartLines.map((line) => ({ variant_id: line.id, quantity: line.quantity })),
      },
    })
    return data
  },
  canRequestQuantity(variantId, quantity) {
    return request('/rest/v1/rpc/can_request_quantity', { method: 'POST', body: { p_variant_id: variantId, p_quantity: quantity }, public: true })
  },
  async adminProducts() {
    return request('/rest/v1/products?select=*,product_codes(code),product_variants(*,variant_codes(code),inventory(*))&order=name.asc')
  },
  async saveProduct(product, variants, existingId) {
    const { product_code, ...productData } = product
    const publishStatus = productData.status
    const draftData = { ...productData, status: 'hidden' }
    const saved = await request(`/rest/v1/products${existingId ? `?id=eq.${existingId}` : ''}`, {
      method: existingId ? 'PATCH' : 'POST',
      body: draftData,
      prefer: 'return=representation',
    })
    const row = saved[0]
    await request('/rest/v1/product_codes', { method: 'POST', body: { product_id: row.id, code: product_code }, prefer: 'resolution=merge-duplicates,return=minimal' })
    const current = existingId ? await request(`/rest/v1/product_variants?select=id&product_id=eq.${row.id}`) : []
    const keep = new Set()
    for (const variant of variants) {
      const record = { product_id: row.id, name: variant.name, detail: variant.detail, price: Number(variant.price), photo_url: variant.photo_url || null, sort_order: variant.sort_order, active: true }
      const variantRow = variant.id
        ? (await request(`/rest/v1/product_variants?id=eq.${variant.id}`, { method: 'PATCH', body: record, prefer: 'return=representation' }))[0]
        : (await request('/rest/v1/product_variants', { method: 'POST', body: record, prefer: 'return=representation' }))[0]
      keep.add(variantRow.id)
      await request('/rest/v1/variant_codes', { method: 'POST', body: { variant_id: variantRow.id, code: variant.variant_code }, prefer: 'resolution=merge-duplicates,return=minimal' })
      const inventory = {
        variant_id: variantRow.id,
        purchase_cost_yuan: Number(variant.purchase_cost_yuan),
        yuan_to_peso: Number(variant.yuan_to_peso),
        purchase_cost: Math.round(Number(variant.purchase_cost_yuan) * Number(variant.yuan_to_peso)),
      }
      if (!variant.id) inventory.stock_on_hand = Number(variant.stock_on_hand)
      await request('/rest/v1/inventory', { method: 'POST', body: inventory, prefer: 'resolution=merge-duplicates,return=minimal' })
    }
    for (const old of current) {
      if (!keep.has(old.id)) await request(`/rest/v1/product_variants?id=eq.${old.id}`, { method: 'PATCH', body: { active: false } })
    }
    await request(`/rest/v1/products?id=eq.${row.id}`, { method: 'PATCH', body: { status: publishStatus } })
    return row
  },
  cleanup(ids, action, reason) {
    return request('/rest/v1/rpc/manage_order_cleanup', { method: 'POST', body: { p_ids: ids, p_action: action, p_reason: reason } })
  },
  async adminOrders() {
    const orders = await request('/rest/v1/orders?select=*&order=created_at.desc')
    if (!orders.length) return []
    const ids = orders.map((order) => order.id).join(',')
    const lines = await request(`/rest/v1/order_lines?select=*&order_id=in.(${ids})&order=created_at.asc`)
    return orders.map((order) => ({ ...order, lines: lines.filter((line) => line.order_id === order.id) }))
  },
  confirmOrder(id, fee, discount) {
    return request('/rest/v1/rpc/confirm_order', { method: 'POST', body: { p_order_id: id, p_delivery_fee: fee, p_discount: discount } })
  },
  setOrderStatus(id, status) {
    return request('/rest/v1/rpc/set_order_status', { method: 'POST', body: { p_order_id: id, p_status: status } })
  },
  releaseExpired() {
    return request('/rest/v1/rpc/release_expired_holds', { method: 'POST', body: {} })
  },
  adjustInventory(variantId, stock, reason) {
    return request('/rest/v1/rpc/adjust_inventory', { method: 'POST', body: { p_variant_id: variantId, p_stock_on_hand: stock, p_reason: reason } })
  },
  extendOrder(id, minutes) {
    return request('/rest/v1/rpc/extend_order_hold', { method: 'POST', body: { p_order_id: id, p_minutes: minutes } })
  },
  async expenses() {
    return request('/rest/v1/expenses?select=*&order=incurred_on.desc')
  },
  async inventoryAdjustments() {
    return request('/rest/v1/inventory_adjustments?select=*&order=created_at.desc&limit=20')
  },
  async addExpense(expense) {
    return request('/rest/v1/expenses', { method: 'POST', body: expense, prefer: 'return=minimal' })
  },
  async uploadPhoto(file) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) throw new Error('Upload a JPG, PNG, WebP or AVIF photo.')
    if (file.size > 10 * 1024 * 1024) throw new Error('Photos must be smaller than 10 MB.')
    const active = await freshSession()
    if (!active?.access_token) throw new Error('Your admin session expired. Sign in again before uploading photos.')
    const name = `${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
    const response = await fetch(`${BASE()}/storage/v1/object/product-photos/${name}`, {
      method: 'POST',
      headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${active.access_token}`, 'Content-Type': file.type, 'x-upsert': 'false' },
      body: file,
    })
    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      throw new Error(data.message || 'Photo upload failed')
    }
    return `${BASE()}/storage/v1/object/public/product-photos/${name}`
  },
}

