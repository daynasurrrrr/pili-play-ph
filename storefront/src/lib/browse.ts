import type {Product} from './types'
export const budgets=['₱150 and below','₱151–₱250','₱251–₱350','₱351–₱500','Above ₱500']
export const groups=['Baby & Sensory Toys','Wooden Toys','Puzzles & Brain Games','Books & Flash Cards','Arts & Crafts','Building & Construction','Pretend Play','Math & Science','Musical Toys','Busy Boards & Fine Motor','Vehicles & Active Play','Bestseller','Back in Stock']
export function matches(p:Product,group:string){
 if(!group)return true
 if(group==='Bestseller')return p.badge==='Best Seller'
 if(group==='Back in Stock')return p.badge===group && p.price!==null
 return p.group===group
}
export function inRange(n:number,b:string){
  if(!b)return true
  const i=Number(b)
  return n>[-1,150,250,350,500][i]! && n<=[150,250,350,500,Infinity][i]!
}
export function pick(p:Product,b:string){
  if(!b)return p
  const options=p.variants?.filter(v=>v.price!=null&&inRange(v.price,b)).sort((a,c)=>a.price!-c.price!)
  if(options?.length)return {...p,price:options[0]!.price!,tile:options[0]!.tile}
  return !p.variants&&p.price!=null&&inRange(p.price,b)?p:null
}
export let budget=''
export function setBudget(b:string){budget=b}
