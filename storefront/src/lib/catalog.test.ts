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
