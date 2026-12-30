import {budget,budgets,groups,matches,pick,setBudget} from '../lib/browse'
import {track} from '../lib/catalog'
import { useState, useLayoutEffect, useRef } from 'react'
import { catalogStatus, pricesVary, products } from '../config/products'
import { useBasket } from '../lib/basket'
import { filters, fits, setFilter, useFilter, type Filter } from '../lib/filter'
import { flyToBasket } from '../lib/fly'
import { messengerLink } from '../lib/message'
import { transition } from '../lib/router'
import type { Product } from '../lib/types'
import { AddOrStep, Price, Tile } from './bits'

export function Shop() {
  const filter = useFilter()
  const bar = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLUListElement>(null)
  const [age,setAge] = useState('')
  const [query,setQuery] = useState('')
  const [group,setGroup]=useState('')
  const [range,setRange]=useState(budget)
  const [available,only]=useState(false)
  const shown = products.flatMap(p=>{
    if(!fits(p,filter)||!matches(p,group)||(available&&p.price===null))return []
    if(age && (p.minMonths==null || p.minMonths>Number(age)))return []
    if(![p.name,p.code,...(p.variants??[]).map(v=>v.code)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))return []
    const choice=pick(p,range)
    return choice?[choice]:[]
  })
  const reset=()=>{setBudget('');setRange('');setGroup('');setAge('');setQuery('');setFilter('all');only(false)}
  useLayoutEffect(()=>{
    const show=()=>{reset();only(true)}
    window.addEventListener('available',show)
    return ()=>window.removeEventListener('available',show)
  },[])
  // The pill's front edge leads and its back edge catches up, so it reads as one thing sliding.
  useLayoutEffect(() => {
    const place = () => {
      const el = bar.current
      const on = el?.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!el || !on) return
      const left = on.offsetLeft
      // Measured from the visible box, so it goes negative for tabs scrolled out of view.
      const right = el.clientWidth - left - on.offsetWidth
      const before = el.style.getPropertyValue('--l')
      // No slide the first time: until then the chosen tab colours itself.
      if (before) el.dataset.dir = left > parseFloat(before) ? 'right' : 'left'
      el.dataset.ready = ''
      el.style.setProperty('--l', `${left}px`)
      el.style.setProperty('--r', `${right}px`)
    }
    place()
    document.fonts?.ready.then(place)
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [filter])

  const choose = (id: Filter) => {
    if (id === filter) return
    grid.current?.classList.add('reflow')
    void transition(() => setFilter(id)).then(() => grid.current?.classList.remove('reflow'))
  }

  return (
    <section className="shop" id="shop" aria-labelledby="shop-title">
      <div className="shop-head">
        <h2 id="shop-title">Toys</h2>
        <div className="tabs-wrap">
          <div className="tabs" ref={bar} role="group" aria-label="Filter toys">
            <span className="pill" aria-hidden="true" />
            {filters.map((t) => (
              <button key={t.id} type="button" aria-pressed={filter === t.id} onClick={(e) => { setGroup('');setRange('');setBudget('');choose(t.id); e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
        <p className="sr" role="status">{shown.length} toys</p>
      </div>
      <div className="find-toys">
        <label>Shop by age <select value={age} onChange={e=>setAge(e.target.value)}>
          <option value="">Any age</option>
          {['Babies · 0–12 months','Toddlers · 1–2 years','Preschoolers · 3–4 years','Kindergarten · 5–6 years','Young learners · 7–9 years','Big kids · 10+ years'].map((label,i)=><optgroup key={label} label={label}>{[[0,3,6,9,12],[12,18,24,30],[36,48],[60,72],[84,96,108],[120,132,144,156,168]][i]!.map(m=><option key={m} value={m}>{m===0?'Birth':m<24||m%12?m+' months':m/12+' years'}</option>)}</optgroup>)}
        </select></label>
        <label>Category <select value={group} onChange={e=>{setGroup(e.target.value);setFilter('all')}}><option value="">All categories</option>{Array.from(new Set([...groups,...products.map(p=>p.group).filter((x):x is string=>!!x)])).map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Budget <select value={range} onChange={e=>{setRange(e.target.value);setBudget(e.target.value);if(filter==='budget')setFilter('all')}}><option value="">All prices</option>{budgets.map((x,i)=><option key={x} value={i}>{x}</option>)}</select></label>
        <label><input type="checkbox" checked={available} onChange={e=>only(e.target.checked)}/> In stock only</label>
        <input type="search" aria-label="Search toys" placeholder="Toy name or code" value={query} onChange={e=>setQuery(e.target.value)} />
        <span aria-live="polite">{shown.length} results</span>
        <button className="link" onClick={reset}>Clear filters</button>
      </div>
      {age && <p className="hint">Check the minimum age on each toy for your child’s exact age.</p>}
      {catalogStatus === 'preview'  && <p className="hint">Our collection is being prepared. Check back soon!</p>}
      {catalogStatus === 'error' && <p role="alert">Catalog could not be loaded. Refresh or contact us in Messenger.</p>}
      {!shown.length && catalogStatus==='ready' && <p>No matches. Try a different filter or ask us about the age label.</p>}
      <ul className="grid" ref={grid}>
        {shown.map((p) => <Card key={p.id} toy={p} wide={!range && filter === 'all' && !!p.wide} />)}
      </ul>
    </section>
  )
}

function Card({ toy, wide }: { toy: Product; wide: boolean }) {
  const { qtyOf, setQty } = useBasket()
  const card = useRef<HTMLLIElement>(null)
  const change = (qty: number) => {
    if (qty > qtyOf(toy.id)) flyToBasket(card.current?.querySelector('.tile'))
    setQty(toy.id, undefined, qty)
  }
  return (
    <li ref={card} className={wide ? 'card wide' : 'card'} style={{ '--vt': `card-${toy.id}` } as React.CSSProperties}>
      <a className="card-art" href={`#/toy/${toy.id}`} tabIndex={-1} aria-hidden="true">
        <Tile art={(wide && toy.wide) || toy.tile} sizes={wide ? '(min-width: 900px) 600px, 100vw' : '(min-width: 900px) 430px, 50vw'} data-card-photo={toy.id} className={toy.round ? 'round' : ''} />
      </a>
      <div className="card-text">
        <h3><a href={`#/toy/${toy.id}`}>{toy.name}</a></h3>
        <p className="facts" data-stock={toy.facts?.split(' ')[0]}>{toy.facts}{toy.price!=null && toy.badge && ' · '+toy.badge}</p>
        <p className="price">{toy.price === null ? toy.preview ? 'Preview' : 'Unavailable' : <>{pricesVary(toy) && 'From '}<Price of={toy.price} /></>}{toy.age && <span>Ages {toy.age.replace(' and up', '+')}</span>}</p>
        {toy.price === null ? (
          <a className="button small toy-button plain" onClick={()=>track(toy.id,"interest")} href={messengerLink(`Hi! Please let me know when ${toy.name} becomes available.`)} target="_blank" rel="noreferrer">{toy.preview ? 'I’m interested' : 'Ask about restock'}<span className="sr"> about {toy.name}, opens Messenger</span></a>
        ) : toy.variants ? (
          <a className="button small toy-button plain" href={`#/toy/${toy.id}`}>Choose {toy.variantLabel?.toLowerCase()}<span className="sr"> of {toy.name}</span></a>
        ) : (
          <AddOrStep qty={qtyOf(toy.id)} label={toy.name} onChange={change}>Add<span className="sr"> {toy.name} to basket</span></AddOrStep>
        )}
      </div>
    </li>
  )
}
