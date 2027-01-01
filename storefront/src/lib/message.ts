import shop from '../config/shop.json'
import { peso } from './money'
import { dayLabel } from './rules'
import type { Order } from './types'

export function orderRows(order: Order): (string | [string, string])[] {
  const delivery = order.fulfilment === 'delivery'
  const payment = shop.payments.find((p) => p.id === order.payment)?.name ?? order.payment
  return [
    `ORDER ${order.id}`,
    ...(order.replaces ? [`Replaces order ${order.replaces}`] : []),
    '',
    ['Name', order.name],
    ['Mobile', order.phone],
    '',
    ...order.lines.map(
      (l) => `${l.qty} x ${l.name}${l.variant ? ` (${l.variant})` : ''} - ${peso(l.price * l.qty)}`,
    ),
    `Subtotal before delivery: ${peso(order.subtotal)}`,
    '',
    [delivery ? 'Deliver on' : 'Pick up', dayLabel(order.day)],
    ...(delivery ? [['Address', order.address],
      ...(order.mapLink ? [['Map', order.mapLink] as [string,string]] : []),
      ...(order.landmark ? [['Landmark', order.landmark] as [string,string]] : []), 'Delivery fee: to be confirmed'] as (string | [string,string])[] : []),
    ['Payment', payment],
    ...(order.note ? [['Note', order.note] as [string,string]] : []),
  ]
}

export function orderMessage(order: Order): string {
  return orderRows(order).map(row => typeof row === 'string' ? row : row.join(': ')).join('\n')
}

export function messengerLink(text: string): string {
  return `${shop.messengerUrl}?text=${encodeURIComponent(text)}`
}

export function emailLink(subject: string, body: string): string {
  const crlf = body.replace(/\r?\n/g, '\r\n')
  return `mailto:${shop.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(crlf)}`
}
