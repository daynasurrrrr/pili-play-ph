import { config, isConfigured } from './config.js'

const SESSION_KEY = 'pili.supabase.session'
const BASE = () => config.supabaseUrl.replace(/\/$/, '')

function session() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null') } catch { return null }
}

async function freshSession() {
  const active = session()
  if (!active?.refresh_token || !active.expires_at || active.expires_at * 1000 - Date.now() > 60_000) return active
  const response = await fetch(`${BASE()}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: config.supabaseAnonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: active.refresh_token }),
  })
  if (!response.ok) {
    sessionStorage.removeItem(SESSION_KEY)
    return null
  }
  const next = await response.json()
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(next))
  return next
}

async function request(path, { method = 'GET', body, token, prefer, headers = {} } = {}) {
  if (!isConfigured()) throw new Error('The database is not configured yet. Follow the setup steps in the repository README.')
  const active = token || path.startsWith('/auth/v1/token') || path.startsWith('/auth/v1/logout') ? null : await freshSession()
  const response = await fetch(`${BASE()}${path}`, {
    method,
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${token || active?.access_token || config.supabaseAnonKey}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(prefer ? { Prefer: prefer } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const raw = await response.text()
  let data
  try { data = raw ? JSON.parse(raw) : null } catch { data = raw }
  if (!response.ok) throw new Error(data?.message || data?.error_description || data?.hint || `Request failed (${response.status})`)
  return data
}

const query = (params) => new URLSearchParams(params).toString()

export const api = {
  isConfigured,
  currentSession: session,
  async signIn(email, password) {
    const data = await request(`/auth/v1/token?grant_type=password`, { method: 'POST', body: { email, password }, token: config.supabaseAnonKey })
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(data))
    const allowed = await request('/rest/v1/rpc/is_shop_admin', { method: 'POST', body: {}, token: data.access_token })
    if (!allowed) {
      await this.signOut()
      throw new Error('This account is not set up as a shop administrator.')
    }
    return data
  },
  async signOut() {
    const active = session()
    if (active?.access_token && isConfigured()) {
      await request('/auth/v1/logout', { method: 'POST', token: active.access_token }).catch(() => {})
    }
    sessionStorage.removeItem(SESSION_KEY)
  },
  async products() {
    const rows = await request(`/rest/v1/products?${query({
      select: 'id,name,description,category,age_label,min_age_months,warnings,status',
      status: 'in.(in_stock,coming_soon)',
      order: 'name.asc',
    })}`)
    if (!rows.length) return []
    const ids = rows.map((item) => item.id).join(',')
    const [variants, stocks] = await Promise.all([
      request(`/rest/v1/product_variants?${query({ select: 'id,product_id,name,detail,price,photo_url,sort_order,active', product_id: `in.(${ids})`, active: 'eq.true', order: 'sort_order.asc' })}`),
      request('/rest/v1/rpc/public_stock', { method: 'POST', body: {} }),
    ])
    const stockById = new Map(stocks.map((stock) => [stock.variant_id, stock.in_stock]))
    return rows.map((product) => ({
      ...product,
      variants: variants.filter((variant) => variant.product_id === product.id).map((variant) => ({ ...variant, in_stock: stockById.get(variant.id) ?? false })),
    }))
  },
  async submitOrder(order, cartLines) {
    const data = await request('/rest/v1/rpc/submit_order_request', {
      method: 'POST',
      body: {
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
    return data[0]
  },
  canRequestQuantity(variantId, quantity) {
    return request('/rest/v1/rpc/can_request_quantity', { method: 'POST', body: { p_variant_id: variantId, p_quantity: quantity } })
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
