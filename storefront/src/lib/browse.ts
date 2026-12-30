import type {Product} from './types'
export const budgets=['₱150 and below','₱151–₱250','₱251–₱350','₱351–₱500','Above ₱500']
export const groups=['Baby & Sensory Toys','Wooden Toys','Puzzles & Brain Games','Books & Flash Cards','Arts & Crafts','Building & Construction','Pretend Play','Math & Science','Musical Toys']
const tests=[/baby|sensory|rattle/i,/wood/i,/puzz|brain|tetris/i,/book|flash.?card/i,/art|craft|marker|painting/i,/build|construct|blocks/i,/pretend|food|salad/i,/math|science|ten frame/i,/music|xylophone/i]
export function matches(p:Product,group:string){
  if(!group || p.group===group)return true
  return tests[groups.indexOf(group)]?.test([p.group,p.name,p.materials].join(' '))??false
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
