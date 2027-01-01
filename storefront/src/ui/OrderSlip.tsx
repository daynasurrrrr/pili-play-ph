import type { orderRows } from '../lib/message'

export function OrderSlip({ rows }: { rows: ReturnType<typeof orderRows> }) {
  return (
    <section className="slip" aria-label="Your order">
      {rows.map((row, index) => typeof row === 'string'
        ? <div key={index}>{row}</div>
        : <div key={index} className="slip-field"><span>{row[0]}:</span><span>{row[1]}</span></div>
      )}
    </section>
  )
}
