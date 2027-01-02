import {lowestPrice,products} from '../config/products'
import {Price,Pic} from './bits'
import shop from '../config/shop.json'

export function Hero({batch}:{batch?:string}) {
 const available=products.filter(p=>p.price!=null&&p.tile.photo)
 const featured=available.filter(p=>p.featured)
 const photos=(featured.length?featured:available.slice().sort((a,b)=>Number(!!b.badge)-Number(!!a.badge))).slice(0,featured.length ? 5 : 2)
 return <section className="hero">
  <div className="hero-copy">
   <h1>Pili na!</h1>
   <p className="sells">Little hands. Big ideas.<br/>What will they build, draw or dream up today?</p>
   <p>Explore hands-on toys and creative kits{lowestPrice()!=null&&<> from <Price of={lowestPrice()!}/></>}.<br/>{shop.city} · Ask about same-day delivery.</p>
   <p className="go"><a className="button" href="#shop" onClick={()=>window.dispatchEvent(new Event('available'))}>Shop available toys</a>
   {batch&&<> <a className="link" href="#batch2">{batch.split('·')[0]} sneak peek</a></>}</p>
  </div>
  <div className={photos.length > 2 ? "showcase collection" : "showcase"}>
   {photos.length?photos.map(p=><a key={p.id} href={'#/toy/'+p.id}><img src={p.tile.photo} alt={p.name}/><strong>{p.name}</strong></a>):
   <Pic photo={{src:'group',alt:'A collection of puzzles, blocks and markers'}} eager sizes="540px"/>}
  </div>
 </section>
}
