import { test, expect } from 'vitest'
import { adaptCatalog } from './catalog'

const variants = ['80','160'].map(id => ({
  id, name:id+' pcs', price:Number(id), in_stock:true,
  photo_url:'https://example.org/'+id+'.jpg',
  gallery:'https://example.org/'+id+'-a.jpg\nhttps://example.org/'+id+'-b.jpg',
  demo:'https://example.org/'+id+'.mp4'
}))
const product = {id:'blocks', name:'Blocks', category:'Blocks', status:'in_stock',
  gallery:'https://example.org/shared.jpg', variants}

test('option galleries and demos stay separate', () => {
  const toy = adaptCatalog([product])[0]!
  expect(toy.photos.map(p=>p.src)).toEqual([product.gallery])
  variants.forEach((v,i)=>{
    expect(toy.variants![i]!.photos?.map(p=>p.src)).toEqual(v.gallery.split('\n'))
    expect(toy.variants![i]!.demo).toBe(v.demo)
  })
})
test('a single option includes its own photos and the shared gallery', () => {
  const v = variants[0]!
  const toy = adaptCatalog([{...product,variants:[v]}])[0]!
  expect(toy.photos.map(p=>p.src)).toEqual([...v.gallery.split('\n'),product.gallery])
  expect(toy.demo).toBe(v.demo)
})
