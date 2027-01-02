import {budget,inRange} from '../lib/browse'
import {track} from '../lib/catalog'
import { useLayoutEffect, useRef, useState } from 'react'
import { useFilter } from '../lib/filter'
import { priceOf } from '../config/products'
import { useBasket } from '../lib/basket'
import { flyToBasket } from '../lib/fly'
import { messengerLink } from '../lib/message'
import { closeToy } from '../lib/router'
import type { Product } from '../lib/types'
import { AddOrStep, arrowKeys, photoUrl, Pic, Price, Tile, useJustAdded } from './bits'
import { Share } from './Share'

export function ToySheet({ toy }: { toy: Product }) {
  const { qtyOf, setQty } = useBasket()
  const dialog = useRef<HTMLDialogElement>(null)
  const slides = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const filter = useFilter()
  useLayoutEffect(()=>{track(toy.id,'view')},[toy.id])
  const [variantId, setVariantId] = useState(() => {
    const cheapest = toy.variants?.filter(v=>v.price!=null&&inRange(v.price,budget)).sort((a,b)=>a.price!-b.price!)[0]??toy.variants?.find(v=>v.price===toy.price)
    const saved = toy.variants?.find(v=>v.price!=null && qtyOf(toy.id,v.id)>0)
    return ((budget||filter==='budget' ? cheapest : saved) ?? cheapest ?? toy.variants?.[0])?.id
  })
  const [slide, setSlide] = useState(0)
  const variant = toy.variants?.find((v) => v.id === variantId)
  const art = variant?.tile ?? toy.tile
  const qty = qtyOf(toy.id, variant?.id)
  const price = priceOf(toy, variant?.id)
  const zoom=useRef<HTMLDialogElement>(null)
  const demo = variant?.demo || toy.demo
  const photos = [...(variant?.photos ?? []), ...toy.photos]
  const src=slide?photos[slide-1]?.src:art.photo
  const count = photos.length + 1
  const anyInBasket = toy.variants ? toy.variants.some((v) => qtyOf(toy.id, v.id) > 0) : qty > 0
  // "Order now" waits a moment, so the second half of a double tap can't land on it.
  const [added, justAdded] = useJustAdded()

  useLayoutEffect(() => {
    const d = dialog.current
    d?.showModal()
    // Start on the toy's name, so a screen reader says what opened.
    title.current?.focus({ preventScroll: true })
    return () => d?.close()
  }, [])

  const show = (i: number) => slides.current?.scrollTo({ left: i * slides.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  const change = (q: number) => {
    if (q > qty) flyToBasket(slides.current?.querySelector('.tile'))
    if (qty === 0) justAdded()
    setQty(toy.id, variant?.id, q)
  }

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="toy-name"
      onCancel={(e) => { e.preventDefault(); closeToy() }}
      onClick={(e) => { if (e.target === e.currentTarget) closeToy() }}
    >
      <div className="sheet-top"><button type="button" className="close" onClick={closeToy}><span className="on-desk">Close</span><span className="on-phone">All toys</span></button></div>
      <div className="sheet-body">
        <div className={(toy.variants?.length ?? 0) > 4 ? 'sheet-photos roomy' : 'sheet-photos'}>
          <div key={variantId} className="slides" onClick={()=>src && zoom.current?.showModal()} ref={slides} tabIndex={count > 1 ? 0 : undefined} role={count > 1 ? 'region' : undefined} aria-label={count > 1 ? 'Photos' : undefined}
            onScroll={(e) => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
            <Tile key={variant?.id} art={art} className={toy.variants ? 'swap' : ''} sizes="(min-width: 900px) 600px, 100vw" large named />
            {photos.map((p,i) => <figure key={i+p.src} className={toy.tile.bg}><Pic photo={p} sizes="(min-width: 900px) 600px, 100vw" /></figure>)}
          </div>
          {src && <><button type="button" className="link enlarge" onClick={()=>zoom.current?.showModal()}>Zoom photo</button>
          <dialog className="zoom" ref={zoom} onCancel={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();zoom.current?.close()}} aria-label="Enlarged product photo">
            <button type="button" className="button">Close ×</button><img src={photoUrl(src,'l')} alt={toy.name}/>
          </dialog></>}
          {count > 1 && (
            <div className="thumbs" onKeyDown={arrowKeys}>
              <button type="button" aria-label={art.alt} aria-pressed={slide === 0} tabIndex={slide === 0 ? 0 : -1} onFocus={() => show(0)} onClick={() => show(0)}><Tile art={art} sizes="80px" /></button>
              {photos.map((p, i) => (
                <button key={i+p.src} type="button" aria-label={p.alt} aria-pressed={slide === i + 1} tabIndex={slide === i + 1 ? 0 : -1} onFocus={() => show(i + 1)} onClick={() => show(i + 1)}><Pic photo={{ src: p.src, alt: '' }} sizes="80px" /></button>
              ))}
            </div>
          )}
        </div>
        <div className="sheet-text">
          <h2 id="toy-name" tabIndex={-1} ref={title}>{toy.name}</h2>
          <p className="price big">{price === null ? toy.preview ? 'Coming soon · Expected January 2027' : (variant?.stock??toy.facts) : <Price of={price} />}{toy.age && <span>Ages {toy.age}</span>}</p>
          {toy.safety && <p className="safety">{toy.safety}</p>}
          {toy.variants && (
            <fieldset className="variants">
              <legend>{toy.variantLabel || 'Choose an option'}</legend>
              <div className={toy.variants.length > 4 ? 'variant-grid' : 'variant-grid few'}>
                {toy.variants.map((v) => (
                  <label key={v.id}>
                    <input type="radio" name="variant" checked={v.id === variantId} onChange={() => { setVariantId(v.id); setSlide(0) }} />
                    <img src={photoUrl(v.pick, 's')} alt="" loading="lazy" />
                    <span>{v.name}{v.price!=null && <small>₱{v.price} · {v.stock}</small>}{/^\d/.test(v.detail ?? '') && <small>{v.detail}</small>}{qtyOf(toy.id, v.id) > 0 && <small className="in">In basket</small>}{v.price === null && <small>{v.stock}</small>}</span>
                  </label>
                ))}
              </div>
              {!/^\d/.test(variant?.detail ?? '') && <p className="variant-detail" aria-live="polite">{variant?.detail}</p>}
            </fieldset>
          )}
          <p className="blurb">{toy.blurb}</p>
          {(variant?.code||toy.code) && <p>SKU · {variant?.code||toy.code}</p>}
          {toy.materials && <p>{toy.materials}</p>}
          {!!toy.skills?.length && <><h3>Skills to practice</h3><ul className="includes">{toy.skills.map((x,i)=><li key={i}>{x}</li>)}</ul></>}
          {demo && (/\.(mp4|webm)$/i.test(demo) ? <video key={demo} controls playsInline preload="metadata" src={demo} aria-label="Toy demonstration"/> : <p><a className="link" href={demo} target="_blank" rel="noreferrer">Watch demo</a></p>)}
          {toy.includes.length > 0 && <><h3>In the box</h3><ul className="includes">{toy.includes.map((x) => <li key={x}>{x}</li>)}</ul></>}
          <Share toy={toy} />
          <div className="sheet-buy">
            {price === null ? (
              <a className="button" href={messengerLink(`Hi! Please notify me when ${toy.name} ${variant?.name??""} becomes available.`)} target="_blank" rel="noreferrer">{toy.preview ? 'I’m interested' : 'Ask about restock'}</a>
            ) : (
              <>
                <AddOrStep key={variant?.id} qty={qty} label={[toy.name, variant?.name].filter(Boolean).join(', ')} price={price} onChange={change}>Add to basket</AddOrStep>
                {anyInBasket && !added && <a className={qty > 0 ? 'button' : 'link'} href="#/order">Order now</a>}
              </>
            )}
          </div>
        </div>
      </div>
    </dialog>
  )
}
