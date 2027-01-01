import type { orderRows } from '../lib/message'

export function OrderSlip({ rows }: { rows: ReturnType<typeof orderRows> }) {
  const text = rows.map(row => typeof row === 'string' ? row : row.join(': ')).join('\n')
  return <pre className="slip" aria-label="Your order">{text.trimStart()}</pre>
}
