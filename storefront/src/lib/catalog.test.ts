import { describe, expect, it, vi } from 'vitest'
import { adaptCatalog, previews, verifyBasket } from './catalog'
import { priceOf } from '../config/products'
vi.mock('../../backend/api.js',()=>({api:{products:vi.fn(),canRequestQuantity:vi.fn()}}))
// @ts-expect-error Shared JavaScript client has no TypeScript declarations.
import { api } from '../../backend/api.js'
const uuid='7bb4b8d7-2208-48d8-8822-413c320894a6'
const variant={id:uuid,name:'Standard',price:199,in_stock:true}
const row={id:'p',name:'8-in-1 Wooden Toy Set',category:'Learning',status:'in_stock',variants:[variant]}
describe('secure live catalog',()=>{
  it('keeps original artwork, but uses real variant UUID and database price',()=>{
    const p=adaptCatalog([row])[0]!
    expect(p.id).toBe('eight-in-one')
    expect(p.dbVariantId).toBe(uuid)
    expect(p.price).toBe(199)
    expect(p.tile.cuts.length).toBeGreaterThan(0)
  })
  it('never lets unavailable or coming-soon variants into the basket',()=>{
    expect(adaptCatalog([{...row,status:'coming_soon'}])[0]!.price).toBeNull()
    expect(adaptCatalog([{...row,variants:[{...variant,in_stock:false}]}])[0]!.price).toBeNull()
    expect(adaptCatalog([{...row,status:'hidden'}])).toEqual([])
    expect(previews().every(p=>p.price===null && (!p.variants || p.variants.every(v=>priceOf(p,v.id)===null)))).toBe(true)
  })
  it('checks basket quantity by database UUID and rejects a changed price',async()=>{
    vi.mocked(api.products).mockResolvedValue([row])
    vi.mocked(api.canRequestQuantity).mockResolvedValue(true)
    const line={productId:'eight-in-one',name:row.name,qty:2,price:199}
    await expect(verifyBasket([line])).resolves.toEqual([{id:uuid,quantity:2}])
    expect(api.canRequestQuantity).toHaveBeenCalledWith(uuid,2)
    await expect(verifyBasket([{...line,price:100}])).rejects.toThrow('Stock or price changed')
    vi.mocked(api.canRequestQuantity).mockResolvedValue(false)
    await expect(verifyBasket([line])).rejects.toThrow('quantity is unavailable')
  })
})

it('ignores sold-out prices and rejects a sold-out selection even with a matching price',async()=>{
  const item={...row,min_age_months:18,variants:[{...variant,in_stock:false},{...variant,id:'other',price:250}]}
  const p=adaptCatalog([item])[0]!
  expect(p.price).toBe(250)
  expect(p.minMonths).toBe(18)
  expect(priceOf(p,uuid)).toBeNull()
  vi.mocked(api.products).mockResolvedValue([item])
  await expect(verifyBasket([{productId:p.id,name:p.name,variantId:uuid,qty:1,price:199}])).rejects.toThrow('Stock or price changed')
})

import {pick, matches} from './browse'
it('shows the correct block size in each price band',()=>{
 const p=adaptCatalog([{...row,name:'DIY Building Blocks',category:'Blocks',variants:[{...variant,price:250},{...variant,id:'small',price:150}]}])[0]!
 expect(matches(p,'Building & Construction')).toBe(true)
 expect(pick(p,'0')?.price).toBe(150)
 expect(pick(p,'1')?.price).toBe(250)
 expect(pick(p,'2')).toBeNull()
})
it('distinguishes low, held and depleted stock',()=>{
 const status=(in_stock:boolean,held:boolean,remaining?:number)=>adaptCatalog([{...row,variants:[{...variant,in_stock,held,remaining}]}])[0]!
 expect(status(true,false,2).facts).toBe('Only 2 left!')
 expect(status(false,true).facts).toBe('Temporarily Reserved')
 expect(status(false,true).price).toBeNull()
 expect(status(false,false).facts).toBe('Sold Out')
})
