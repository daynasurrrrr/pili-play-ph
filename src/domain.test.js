import test from 'node:test'
import assert from 'node:assert/strict'
import { filterProducts, orderMessage, peso } from './domain.js'

const blocks = {
  id: 'blocks',
  name: 'DIY Building Blocks',
  category: 'making',
  status: 'in_stock',
  min_age_months: 36,
  variants: [
    { id: '80', name: '80 pieces', price: 150, in_stock: true },
    { id: '160', name: '160 pieces', price: 250, in_stock: true },
  ],
}

test('budget filters only matching available variants and exclude the threshold', () => {
  const result = filterProducts([blocks], { budget: '200' })
  assert.equal(result.length, 1)
  assert.deepEqual(result[0].eligibleVariants.map((variant) => variant.id), ['80'])
  assert.equal(filterProducts([{ ...blocks, variants: [blocks.variants[1]] }], { budget: '200' }).length, 0)
  const mixed = { ...blocks, variants: [{ ...blocks.variants[0], in_stock: false }, blocks.variants[1]] }
  assert.equal(filterProducts([mixed], { budget: '200' }).length, 0)
})

test('age filters exclude unverified minimum ages', () => {
  const unknownAge = { ...blocks, min_age_months: null }
  assert.equal(filterProducts([blocks, unknownAge], { age: '3-4' }).length, 1)
  assert.equal(filterProducts([blocks], { age: '5-6' }).length, 0)
})

test('sold-out choices do not hide a matching in-stock option', () => {
  const product = { ...blocks, variants: [{ ...blocks.variants[0], in_stock: false }, blocks.variants[1]] }
  const [result] = filterProducts([product], { budget: '300' })
  assert.deepEqual(result.eligibleVariants.map((variant) => variant.id), ['80', '160'])
  const soldOut = filterProducts([{ ...product, variants: product.variants.map((variant) => ({ ...variant, in_stock: false })) }])
  assert.equal(soldOut.length, 1)
  assert.equal(soldOut[0].eligibleVariants.every((variant) => !variant.in_stock), true)
})

test('the unfiltered catalog can show a fully sold-out product without offering it in budget results', () => {
  const soldOut = { ...blocks, variants: blocks.variants.map((variant) => ({ ...variant, in_stock: false })) }
  assert.equal(filterProducts([soldOut]).length, 1)
  assert.equal(filterProducts([soldOut], { budget: '300' }).length, 0)
})

test('order messages clearly state that a request is not confirmed', () => {
  const order = {
    customer_name: 'Customer', phone: '09123456789', fulfillment: 'pickup', requested_date: '2026-12-30',
    requested_time: '', payment_method: 'cash', note: '', subtotal: 300,
    lines: [{ product_name: 'Building Blocks', variant_name: '80 pieces', quantity: 2, unit_price: 150 }],
  }
  const message = orderMessage(order)
  assert.match(message, /2 × Building Blocks — 80 pieces/)
  assert.match(message, /Subtotal before delivery: ₱300/)
  assert.match(message, /Payment: Cash \(same-day pickup only\)/)
  assert.match(message, /not a confirmed order/)
  assert.match(orderMessage({ ...order, payment_method: 'maribank' }), /Payment: MariBank/)
  assert.match(orderMessage({ ...order, payment_method: 'bank' }), /Payment: Bank transfer/)
  assert.equal(peso(380), '₱380')
})
