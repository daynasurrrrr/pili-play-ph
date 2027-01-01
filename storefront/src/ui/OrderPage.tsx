import { useEffect, useRef, useState, type FormEvent } from 'react'
import shop from '../config/shop.json'
import { useBasket } from '../lib/basket'
import { recordOrder, siteKey } from '../lib/catalog'
import { Challenge } from './Challenge'
import { OrderSlip } from './OrderSlip'
import { orderRows, orderMessage } from '../lib/message'
import { createOrder, saveOrder } from '../lib/orders'
import { useLatestOrder } from '../lib/latest'
import { afterPress } from '../lib/press'
import { go } from '../lib/router'
import { shopNow, clock, dayLabel, dayOptions, fieldError, normalisePhone, paymentOptions, validate } from '../lib/rules'
import type { OrderDraft } from '../lib/types'
import { BasketLines } from './BasketLines'
import { PageTitle, Price } from './bits'

const DRAFT = 'pili.draft'
const REPLACES = 'pili.replaces'
const blank: OrderDraft = { name: '', phone: '', fulfilment: 'pickup', day: '', address: '', mapLink: '', landmark: '', payment: '', note: '' }

function loadDraft(): OrderDraft {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(DRAFT) ?? '{}')
    const draft = { ...blank }
    if (saved && typeof saved === 'object')
      for (const k of Object.keys(blank) as (keyof OrderDraft)[]) {
        const v = (saved as Record<string, unknown>)[k]
        if (typeof v === 'string') Object.assign(draft, { [k]: v })
      }
    return draft
  } catch {
    return blank
  }
}

export function saveDraft(draft: OrderDraft) {
  try { sessionStorage.setItem(DRAFT, JSON.stringify(draft)) } catch { /* private mode */ }
}
/** Remembers which order is being changed, so the shop doesn't pack both. */
export function setReplaces(id: string | null) {
  try { if (id) sessionStorage.setItem(REPLACES, id); else sessionStorage.removeItem(REPLACES) } catch { /* private mode */ }
}
function getReplaces() {
  try { return sessionStorage.getItem(REPLACES) ?? undefined } catch { return undefined }
}

type Errors = Partial<Record<keyof OrderDraft, string>>

export function OrderPage() {
  const { lines, total, replace } = useBasket()
  const [draft, setDraft] = useState(loadDraft)
  const [requestedTime, setTime] = useState('')
  const [token,setToken]=useState('')
  const [challengeVersion,setChallengeVersion]=useState(0)
  const [sending,setSending]=useState(false)
  const [sendError,setSendError]=useState('')
  const attempt=useRef({fingerprint:'',key:''})
  const [errors, setErrors] = useState<Errors>({})
  const [now, setNow] = useState(() => new Date())
  const [replaces, setReplacing] = useState(getReplaces)
  const form = useRef<HTMLFormElement>(null)
  const latest = useRef(draft)
  latest.current = draft

  useEffect(() => { document.title = `Order form: ${shop.name}`; return () => { document.title = `${shop.name}: wooden toys and puzzles in ${shop.city}` } }, [])
  // Keeps "Today" honest when the page is still open at closing time.
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t) }, [])
  useEffect(() => saveDraft(draft), [draft])

  const last = useLatestOrder(lines.length === 0)
  const days = dayOptions(draft.fulfilment, now)
  const payments = paymentOptions(draft.fulfilment, draft.day, now)

  const set = (patch: Partial<OrderDraft>) => {
    const next = { ...draft, ...patch }
    // Choices that the shop's rules no longer allow are cleared, not left to fail later.
    if (dayOptions(next.fulfilment, now).find((d) => d.day === next.day)?.disabled) next.day = ''
    if (paymentOptions(next.fulfilment, next.day, now).find((p) => p.id === next.payment)?.disabled) next.payment = ''
    setDraft(next)
    // Fix errors as they are typed away, but only raise new ones on leaving a field or sending.
    setErrors((e) => Object.fromEntries(Object.entries(e).flatMap(([k]) => { const m = fieldError(k as keyof OrderDraft, next, now); return m ? [[k, m]] : [] })))
  }
  // Leaving a field empty is not a mistake yet; Send points those out.
  const check = (field: keyof OrderDraft) => {
    if (!draft[field]?.trim()) return
    afterPress(() => {
      const message = fieldError(field, latest.current, new Date())
      setErrors((e) => { const { [field]: _, ...rest } = e; return message ? { ...rest, [field]: message } : rest })
    })
  }

  const review=useRef<HTMLDialogElement>(null)
  const [summary,setSummary]=useState<ReturnType<typeof orderRows>>([])
  const reviewed=useRef('')
  const busy=useRef(false)
  const send = async (confirmed=false) => {
    if(sending||busy.current)return
    if(confirmed)review.current?.close()
    setSendError('')
    const at = new Date()
    setNow(at)
    const found = validate(draft, at)
    setErrors(found)
    if (Object.keys(found).length) {
      // The first problem in the order people see them
      const el = [...(form.current?.elements ?? [])].find((x): x is HTMLInputElement => x instanceof HTMLElement && (x.getAttribute('name') ?? '') in found && !x.matches(':disabled'))
      el?.focus({ preventScroll: true })
      el?.closest('.field')?.scrollIntoView({ block: 'center' })
      return
    }
    const order = { ...createOrder(draft, lines.map(({ productId, variantId, name, variant, qty, price }) => ({ productId, variantId, name, variant, qty, price })), at), replaces }
    const local = shopNow(at)
    if (draft.day===local.day && requestedTime <= [local.hour,local.minute].map(n=>String(n).padStart(2,'0')).join(':')) {setSendError('Choose a later time in Cebu.');return}
    if (!requestedTime || (draft.fulfilment==='pickup' && requestedTime>'20:00') || (draft.fulfilment==='delivery' && requestedTime>'21:00')) { setSendError('Choose a preferred time before the shop cut-off.'); return }
    const fingerprint=JSON.stringify({draft,lines,requestedTime,replaces})
    if(!confirmed || fingerprint!==reviewed.current){
      reviewed.current=fingerprint
      setSummary([...orderRows(order).slice(1), ['Preferred time', requestedTime]])
      review.current?.showModal()
      if(review.current) review.current.scrollTop=0
      return
    }
    if (siteKey && !token) { setSendError('Complete verification first, then review your order again.'); return }
    if(attempt.current.fingerprint!==fingerprint) attempt.current={fingerprint,key:crypto.randomUUID()}
    busy.current=true
    setSending(true)
    try {
      const code=await recordOrder(order,requestedTime,token,attempt.current.key)
      const finished={...order,recorded:!!code,id:code ?? order.id,note:[order.note,`Preferred time: ${requestedTime}`,...(!code?['Messenger request only — not yet recorded']:[])].filter(Boolean).join(' | ')}
      const text=orderMessage(finished)
      await saveOrder(finished)
      void navigator.clipboard?.writeText(text).catch(()=>{})
      setReplaces(null)
      replace([])
      go(`#/order/${finished.id}`)
    } catch(e) { setSendError(e instanceof Error?e.message:'Could not prepare the request. Try again.');setToken('');setChallengeVersion(x=>x+1) }
    finally {busy.current=false;setSending(false)}
  }

  if (lines.length === 0)
    return (
      <main className="order empty-order" id="main">
        {last ? (
          <>
            <PageTitle key={last.id}>Your order is ready</PageTitle>
            <p>If you haven’t yet, press send in Messenger so we get order {last.id}.</p>
            <p className="sent-actions"><a className="button" href={`#/order/${last.id}`}>See my order</a><a className="link" href="#shop">Shop toys</a></p>
          </>
        ) : (
          <>
            <PageTitle key="empty">Order form</PageTitle>
            <p>Your basket is empty. Add a toy first.</p>
            <a className="button" href="#shop">Shop toys</a>
          </>
        )}
      </main>
    )

  const props = (field: keyof OrderDraft) => ({
    name: field,
    value: draft[field],
    onBlur: () => check(field),
    'aria-invalid': !!errors[field],
    'aria-describedby': errors[field] ? `${field}-error` : undefined,
  })
  const error = (field: keyof OrderDraft) => errors[field] && <p className="error" id={`${field}-error`}>{errors[field]}</p>

  return (
    <main className="order" id="main">
      <PageTitle key="form">Order form</PageTitle>
      {replaces && <p className="changing">You’re changing order {replaces}. <button type="button" className="link" onClick={() => { setReplaces(null); setReplacing(undefined) }}>Make a new order instead</button></p>}
      <section className="order-summary" aria-label="Your toys">
        <BasketLines />
        <p className="total"><span>Subtotal before delivery</span><b><Price of={total} /></b></p>
        {draft.fulfilment === 'delivery' && <p className="total fee"><span>Delivery fee</span><span>{shop.samples.deliveryFee}</span></p>}
        <dl aria-hidden="true">
          {[
            ['Name', draft.name.trim()],
            ['Mobile', normalisePhone(draft.phone)],
            [draft.fulfilment === 'delivery' ? 'Deliver on' : 'Pick up', draft.day && dayLabel(draft.day)],
            ['Address', draft.fulfilment === 'delivery' && draft.address.trim()],
            ['Payment', payments.find((p) => p.id === draft.payment)?.name],
            ['Note', draft.note.trim()],
          ].map(([term, value]) => value && <div key={String(term)}><dt>{term}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>

      <form ref={form} onSubmit={(e:FormEvent)=>{e.preventDefault();void send()}} noValidate>
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" type="text" autoComplete="name" {...props('name')} onChange={(e) => set({ name: e.target.value })} />
          {error('name')}
        </div>
        <div className="field">
          <label htmlFor="phone">Mobile number</label>
          <input id="phone" type="tel" inputMode="tel" autoComplete="tel" {...props('phone')} onChange={(e) => set({ phone: e.target.value })}
            onBlur={() => { const tidy = normalisePhone(draft.phone); if (tidy) set({ phone: tidy }); else check('phone') }} />
          {error('phone')}
        </div>

        <fieldset className="field">
          <legend>Pick-up or delivery</legend>
          <div className="choices two">
            {([['pickup', 'Pick up', shop.city], ['delivery', 'Delivery', shop.samples.deliveryFee]] as const).map(([id, name, detail]) => (
              <label key={id} className="choice">
                <input type="radio" name="fulfilment" checked={draft.fulfilment === id} onChange={() => set({ fulfilment: id })} />
                <span>{name}<small>{detail}</small></span>
              </label>
            ))}
          </div>
          {draft.fulfilment === 'pickup' && <p className="hint">{shop.address}, until {clock(shop.pickupCutoffHour)}. We’ll send the pickup pin privately after confirmation.</p>}
          {draft.fulfilment === 'delivery' && <p className="hint">Delivery: {shop.samples.deliveryAreas}. We confirm the exact fee before you pay.</p>}
        </fieldset>

        {draft.fulfilment === 'delivery' && (
          <div className="field">
            <label htmlFor="address">Delivery address</label>
            <textarea id="address" rows={3} autoComplete="street-address" {...props('address')} onChange={(e) => set({ address: e.target.value })} />
            {error('address')}
            <label htmlFor="maps">Google Maps link (optional)</label>
            <input id="maps" type="url" value={draft.mapLink ?? ''} onChange={e=>set({mapLink:e.target.value})}/>
            <label htmlFor="landmark">Nearest landmark (optional)</label>
            <input id="landmark" value={draft.landmark ?? ''} onChange={e=>set({landmark:e.target.value})}/>
          </div>
        )}

        <fieldset className="field" aria-describedby={errors.day ? 'day-error' : undefined}>
          <legend>Day</legend>
          <div className="choices days">
            {days.map((d) => (
              <label key={d.day} className="choice">
                <input type="radio" name="day" disabled={d.disabled} checked={draft.day === d.day} onChange={() => set({ day: d.day })} />
                <span>{d.label}</span>
              </label>
            ))}
          </div>
          {days.filter((d) => d.reason).map((d) => <p key={d.day} className="hint">{d.reason}.</p>)}
          {error('day')}
        </fieldset>

        <fieldset className="field" aria-describedby={errors.payment ? 'payment-error' : undefined}>
          <legend>Payment</legend>
          <div className="choices">
            {payments.map((p) => (
              <label key={p.id} className="choice">
                <input type="radio" name="payment" disabled={p.disabled} checked={draft.payment === p.id} onChange={() => set({ payment: p.id })} />
                <span>{p.name}{p.reason && <small>{p.reason}</small>}</span>
              </label>
            ))}
          </div>
          {error('payment')}
          <p className="hint">{draft.payment==='cash' ? 'Pay at pickup by 8 PM today. No overnight holds.' : 'Please pay within 30 minutes after we confirm your total. Unpaid reservations will be released after that.'}</p>
          <p className="hint">Double-check your toys, designs and quantities. You cover delivery. No COD. No returns or exchanges for a change of mind.</p>
        </fieldset>

        <div className="field">
          <label htmlFor="note">Note <span className="optional">optional</span></label>
          <textarea id="note" rows={2} name="note" value={draft.note} onChange={(e) => set({ note: e.target.value })} />
        </div>

        <div className="field"><label htmlFor="requested-time">Preferred time</label><input id="requested-time" type="time" value={requestedTime} onChange={e=>setTime(e.target.value)} required /></div>
        <Challenge key={challengeVersion} onToken={setToken}/>
        {sendError && <p role="alert" className="hint">{sendError}</p>}
        <div className="send">
          <button type="submit" className="button" disabled={sending}>{sending ? 'Submitting…' : 'Review order'}</button>
          <p>Review your details before submitting. Then send the summary in Messenger, and we’ll check stock and reply {shop.samples.replyTime} with your total{draft.fulfilment === 'delivery' && ', delivery fee included'}. {draft.payment === 'cash' ? 'Bring your cash after that.' : `${draft.payment ? 'You' : 'If you pay online, you'} then have ${shop.payWithinMinutes} minutes to pay.`}</p>
          <p className="fine">You’ll be chatting with <a href={shop.facebookUrl} target="_blank" rel="noreferrer">our Facebook page</a>. Contact us about any concern. No returns for a change of mind.</p>
        </div>
      </form>
      <dialog ref={review} className="review-request" aria-labelledby="review-title">
        <h2 id="review-title">Review your order</h2>
        <p>Nothing has been sent yet. Check your items and details.</p>
        <OrderSlip rows={summary} />
        <div className="review-actions">
          <button type="button" className="button quiet" onClick={()=>review.current?.close()}>Back to edit</button>
          <button type="button" className="button" disabled={sending} onClick={()=>void send(true)}>{siteKey?'Submit order request':'Prepare for Messenger'}</button>
        </div>
      </dialog>
    </main>
  )
}
