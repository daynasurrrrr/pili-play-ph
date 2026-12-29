export const peso = (amount) => `₱${Number(amount || 0).toLocaleString('en-PH')}`

export const AGE_GROUPS = [
  { id: 'under-1', label: 'Under 1', min: 0, max: 11 },
  { id: '1-2', label: '1–2 years', min: 12, max: 35 },
  { id: '3-4', label: '3–4 years', min: 36, max: 59 },
  { id: '5-6', label: '5–6 years', min: 60, max: 83 },
  { id: '7-9', label: '7–9 years', min: 84, max: 119 },
  { id: '10-plus', label: '10+ years', min: 120, max: Infinity },
]

export function filterProducts(products, { category = 'all', age = 'all', budget = 'all', query = '' } = {}) {
  const search = query.trim().toLocaleLowerCase()
  return products.flatMap((product) => {
    if (category !== 'all' && product.category !== category) return []
    if (search && !`${product.name} ${product.description} ${product.category}`.toLocaleLowerCase().includes(search)) return []
    const ageGroup = AGE_GROUPS.find((group) => group.id === age)
    if (ageGroup && (product.min_age_months == null || product.min_age_months < ageGroup.min || product.min_age_months > ageGroup.max)) return []
    if (product.status !== 'in_stock' && product.status !== 'coming_soon') return []
    const eligibleVariants = (product.variants ?? []).filter((variant) => budget === 'all' || variant.price < Number(budget))
    const hasAvailableMatch = eligibleVariants.some((variant) => product.status === 'coming_soon' || variant.in_stock)
    const showSoldOut = product.status === 'in_stock' && age === 'all' && budget === 'all' && eligibleVariants.length > 0
    return hasAvailableMatch || showSoldOut ? [{ ...product, eligibleVariants }] : []
  })
}

export function orderMessage(order) {
  const lines = order.lines.map((line) => `• ${line.quantity} × ${line.product_name}${line.variant_name && line.variant_name !== 'Standard' ? ` — ${line.variant_name}` : ''} (${peso(line.unit_price * line.quantity)})`).join('\n')
  const payment = { cash: 'Cash (same-day pickup only)', maribank: 'MariBank', bank: 'Bank transfer' }[order.payment_method] || order.payment_method
  return [
    'Pili Play PH — order request (not confirmed)',
    `Name: ${order.customer_name}`,
    `Contact: ${order.phone}`,
    `Fulfillment: ${order.fulfillment === 'pickup' ? 'Pickup' : 'Delivery'}`,
    `Preferred date/time: ${order.requested_date}${order.requested_time ? `, ${order.requested_time}` : ''}`,
    order.fulfillment === 'delivery' ? `Address: ${order.delivery_address}${order.landmark ? `; landmark: ${order.landmark}` : ''}${order.map_link ? `; map: ${order.map_link}` : ''}` : '',
    `Payment: ${payment}`,
    '',
    'Items:',
    lines,
    `Subtotal before delivery: ${peso(order.subtotal)}`,
    'Please confirm availability, delivery fee and final total before payment.',
    order.note ? `Note: ${order.note}` : '',
    'I understand this request is not a confirmed order and no stock is held until the shop confirms.',
  ].filter(Boolean).join('\n')
}
