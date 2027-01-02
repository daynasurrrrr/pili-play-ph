import { originalArtwork, setProducts, findProduct, priceOf } from '../config/products'
import type { Product, TileArt, Variant, OrderLine, Order } from './types'
// @ts-expect-error Shared, tested JavaScript backend client from the owner dashboard.
import { api } from '../../backend/api.js'
// @ts-expect-error Public browser configuration, never a service role key.
import { config } from '../../backend/config.js'

type LiveVariant = { gallery?:string; demo?:string; remaining?:number; held?:boolean; code?:string; option_code?:string; id: string; name: string; detail?: string; price: number; photo_url?: string; in_stock: boolean }
type LiveProduct = { featured?:boolean; contents?:string; skills?:string; materials?:string; gallery?:string; demo?:string; badge?:string; id: string; name: string; category: string; description?: string; min_age_months?: number | null; age_label?: string; warnings?: string; status: string; variants: LiveVariant[] }
const list=(s?:string)=>s?.split('\n').map(x=>x.trim()).filter(Boolean)??[]
export function track(id:string,action:string){
  const item=findProduct(id)?.dbId
  if(item) void api.track(item,action)
}
const tidy = (s: string) => s.toLowerCase().trim()
const fallbackArt = (photo: string | undefined, name: string, bg: TileArt['bg'] = 'teal'): TileArt => ({bg, alt: name, photo: photo && /^https:\/\//.test(photo) ? photo : undefined, cuts: []})
export function adaptCatalog(rows: LiveProduct[]): Product[] {
  const used = new Set<string>()
  return rows.filter(row => ['in_stock','coming_soon'].includes(row.status)).map(row => {
    const original = originalArtwork.find(p => tidy(p.name) === tidy(row.name) && !used.has(p.id))
    if (original) used.add(original.id)
    const buyable = (v: LiveVariant) => row.status === 'in_stock' && v.in_stock && Number.isFinite(v.price)
    const available = row.variants.filter(buyable)
    const cheapest = available.length ? Math.min(...available.map(v => v.price)) : null
    const variants: Variant[] = row.variants.map(v => {
      const old = original?.variants?.find(x => tidy(x.name) === tidy(v.name))
      const art = (v.photo_url ? fallbackArt(v.photo_url, v.name, original?.tile.bg) : old?.tile ?? original?.tile ?? fallbackArt(undefined, v.name))
      return {
        photos:list(v.gallery).filter(src=>src.startsWith('https://')).map(src=>({src,alt:row.name+' · '+v.name})),
        demo:v.demo?.startsWith('https://')?v.demo:undefined,
        stock:row.status==='coming_soon'?'Coming Soon':buyable(v)?v.remaining?`Only ${v.remaining} left!`:'In Stock':v.held?'Temporarily Reserved':'Sold Out',limit:v.remaining,code:v.option_code,id:v.id, name:v.name, detail:v.detail, price:buyable(v) ? v.price : null, tile:art, pick:v.photo_url ?? old?.pick ?? ''}
    })
    // Always map real variant UUIDs; keep single-option Kit cards visually unchanged.
    const single = variants.length === 1
    const categoryName = tidy(row.category)
    const category = categoryName.includes('puzzle') ? 'puzzles' : categoryName.includes('pretend') ? 'pretend' : /art|building|making/.test(categoryName) ? 'making' : original?.category ?? 'learning'
    const gallery=[...(single?variants[0]?.photos??[]:[]), ...list(row.gallery).filter(x=>x.startsWith('https://')).map(src=>({src,alt:row.name}))]
    return {featured:row.featured,dbId:row.id,group:categoryName==='blocks'||(categoryName==='puzzles'&&tidy(row.name)==='diy building blocks')?'Building & Construction':categoryName==='arts'?'Arts & Crafts':categoryName==='puzzles'?'Puzzles & Brain Games':row.category,code:(single?row.variants[0]?.option_code:undefined)||row.variants[0]?.code,skills:list(row.skills),materials:row.materials,demo:(single && variants[0]?.demo) || (row.demo?.startsWith('https://')?row.demo:undefined),badge:row.badge,limit:single?variants[0]?.limit:undefined,id:original?.id ?? row.id, dbVariantId:single ? variants[0]?.id : undefined, name:row.name, price:cheapest, category,
      blurb:row.description ?? '', includes:list(row.contents), preview:row.status === 'coming_soon', minMonths:row.min_age_months ?? undefined,
      age:row.min_age_months == null ? undefined : row.age_label?.trim() || (row.min_age_months < 12 || row.min_age_months % 12 ? row.min_age_months+' months+' : (row.min_age_months/12)+' years+'), safety:row.warnings || undefined,
      facts:row.status === 'coming_soon' ? 'Coming soon · Expected January 2027' : cheapest === null ? variants.some(v=>v.stock==='Temporarily Reserved')?'Temporarily Reserved':'Sold Out' : variants.length===1?variants[0]!.stock!:'In Stock',
      tile:variants.find(v=>v.price===cheapest)?.tile ?? original?.tile ?? variants[0]?.tile ?? fallbackArt(undefined,row.name), round:original?.round, wide:row.variants.some(v=>v.photo_url) ? undefined : original?.wide,
      photos:gallery.length?gallery:row.variants.some(v=>v.photo_url) ? [] : original?.photos ?? [], variantLabel:variants.every(v=>/pcs|pieces/i.test(v.name))?'Choose a set':'Choose an option', variants:single ? undefined : variants}
  })
}
/** Empty catalog still displays Kit's artwork as clearly identified inquiry-only previews, not stock. */
export function previews(): Product[] {
  return originalArtwork.map(p => ({...p, price:null, age:undefined, safety:undefined, facts:'Preview — ask availability', includes:[], preview:true,
    variants:p.variants?.map(v=>({...v,price:null}))}))
}
export async function loadCatalog() {
  try { const rows = await Promise.race([api.products(),new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Catalog timeout')),10000))]) as LiveProduct[]; setProducts(adaptCatalog(rows),rows.length ? 'ready':'preview') }
  catch { setProducts([], 'error') }
}
export async function verifyBasket(lines: OrderLine[]) {
  const rows = adaptCatalog(await api.products() as LiveProduct[])
  const resolved = lines.map(line => {
    const product = rows.find(p => p.id===line.productId)
    const variantId = product?.dbVariantId ?? line.variantId
    if (!product || !variantId || priceOf(product,line.variantId) !== line.price) throw new Error('Stock or price changed. Refresh your basket before ordering.')
    return {id:variantId, quantity:line.qty}
  })
  const results = await Promise.all(resolved.map(l=>api.canRequestQuantity(l.id,l.quantity)))
  if(results.some((x:unknown)=>x!==true)) throw new Error('A requested quantity is unavailable. Refresh your basket.')
  return resolved
}
export const siteKey: string = config.turnstileSiteKey
export async function recordOrder(order: Order, time: string, token: string, requestId:string) {
  const lines=await verifyBasket(order.lines)
  if (!siteKey) return null
  if (!token) throw new Error('Please complete verification.')
  const result=await api.submitOrder({customer_name:order.name, phone:order.phone, fulfillment:order.fulfilment, requested_date:order.day,
    requested_time:time, delivery_address:order.address, map_link:order.mapLink ?? '', landmark:order.landmark ?? '', payment_method:order.payment, note:order.note},lines,token,requestId)
  if (!result?.order_code || !result?.order_id) throw new Error('Could not confirm your request. Please retry.')
  return result.order_code as string
}
export function currentBuyable(id:string, variantId?:string) {
  const p=findProduct(id); return p && priceOf(p,variantId)!==null
}
