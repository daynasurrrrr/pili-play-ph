// Shared with node:test. Keep all customer data out of logs.
export function validateSubmission(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid request.')
  const field = (name, max, min = 0) => {
    const value = input[name]
    if (typeof value !== 'string' || value.trim().length < min || value.length > max) throw new Error('Check your order details.')
    return value.trim()
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const requestId = field('request_id', 36, 36)
  if (!uuid.test(requestId)) throw new Error('Invalid request identifier.')
  const challenge = field('challenge', 2048, 1)
  const p_customer_name = field('p_customer_name', 120, 2)
  const p_phone = field('p_phone', 32, 7)
  if (!/^[+0-9 ()-]+$/.test(p_phone) || p_phone.replace(/\D/g, '').length < 7 || p_phone.replace(/\D/g, '').length > 15) throw new Error('Enter a valid contact number.')
  const p_fulfillment = field('p_fulfillment', 8, 1)
  const p_payment_method = field('p_payment_method', 8, 1)
  if (!['pickup', 'delivery'].includes(p_fulfillment) || !['cash', 'maribank', 'bank'].includes(p_payment_method)) throw new Error('Check fulfillment and payment method.')
  const p_requested_date = field('p_requested_date', 10, 10)
  const p_requested_time = field('p_requested_time', 5, 5)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p_requested_date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p_requested_time)) throw new Error('Check your pickup or delivery schedule.')
  const p_delivery_address = field('p_delivery_address', 500, p_fulfillment === 'delivery' ? 6 : 0)
  const p_map_link = field('p_map_link', 1000)
  if (p_map_link) {
    try { if (new URL(p_map_link).protocol !== 'https:') throw new Error() }
    catch { throw new Error('Use an HTTPS map link.') }
  }
  const p_landmark = field('p_landmark', 200)
  const p_note = field('p_note', 500)
  if (!Array.isArray(input.p_lines) || input.p_lines.length < 1 || input.p_lines.length > 100) throw new Error('Check your basket.')
  const quantities = new Map()
  for (const line of input.p_lines) {
    if (!line || typeof line.variant_id !== 'string' || !uuid.test(line.variant_id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 20) throw new Error('Check your basket quantities.')
    const id = line.variant_id.toLowerCase()
    quantities.set(id, (quantities.get(id) || 0) + line.quantity)
    if (quantities.get(id) > 20) throw new Error('Maximum 20 of each option.')
  }
  const p_lines = [...quantities.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([variant_id, quantity]) => ({ variant_id, quantity }))
  return { requestId, challenge, payload: { p_customer_name, p_phone, p_fulfillment, p_payment_method, p_requested_date, p_requested_time, p_delivery_address, p_map_link, p_landmark, p_note, p_lines } }
}
