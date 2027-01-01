import {useState,useEffect} from 'react'
// @ts-expect-error Shared dashboard API
import {api} from '../../backend/api.js'
import {messengerLink} from '../lib/message'
import shop from '../config/shop.json'
const picks=['Baby Vision Cards','Rainbow Spinning Stacker','Talking Flash Cards','Busy Books','208-Piece Art Sets','Solar System Painting Kit','8-in-1 Wooden Learning Set']

type Batch={label:string;heading:string;intro:string;items:{name:string;photo:string}[]}
export function usePreview(){
 const [batch,setBatch]=useState<Batch|null>(null)
 useEffect(()=>{api.preview().then((result:Batch|null)=>setBatch(result??{label:'Batch 2 · January 2027',heading:'Something new is coming!',intro:'Prices and availability will be announced on arrival.',items:picks.map(name=>({name,photo:''}))})).catch(()=>setBatch(null))},[])
 return batch?.items?.length?batch:null
}
export function Peek({batch}:{batch:Batch|null}){
 if(!batch)return null
 return <section className="extra peek" id="batch2">
 <strong>{batch.label}</strong><h2>{batch.heading}</h2>
 <p>{batch.intro}</p>
 <div className="picks">{batch.items.map(({name,photo},i)=>
 <a key={i} href={messengerLink(`Hi Pili Play PH! I’m interested in ${name} from ${batch.label}. Please let me know when it arrives.`)}>
 {photo?.startsWith('https://')&&<img src={photo} loading="lazy" alt={name}/>}<strong>{name}</strong><span>I’m interested →</span></a>)}</div>
 <p>Preview only. Send your message in Messenger to let us know which toys you like.</p></section>
}
const faq=[
 ['Are all toys on hand?', 'Check the status on each design. Coming Soon items are previews. We confirm stock before payment.'],
 ['How do I place an order?', 'Choose a design and quantity, open your basket and complete the form. Copy the summary and send it to us in Messenger.'],
 ['Can I reserve an item?', 'Yes, once we confirm your order. Adding a toy to the basket does not reserve it.'],
 ['How long is my reservation valid?', 'Pay online within 30 minutes of confirmation. Unpaid holds are released after the deadline. Cash pickup holds end at 8 PM the same day.'],
 ['Do you accept COD?', 'We don’t offer COD. You can book a rider who pays us in full at pickup and collects reimbursement from you.'],
 ['Can I pay in cash upon pickup?', 'Yes, for pickup today by 8 PM. For later dates, pay in full online. To switch to delivery, ask before 8 PM and pay the revised total before dispatch.'],
 ['Where is pickup?', 'Cebu, Philippines. We send the exact pin privately after confirmation.'],
 ['Do you offer same-day delivery?', 'We can arrange it in Mandaue, Cebu City and Lapu-Lapu City until 9 PM if a rider is available.'],
 ['Do you ship outside Cebu?', 'Message us with your city or municipality so we can check shipping options and rates.'],
 ['How much is delivery?', 'The customer covers the actual fee. We’ll confirm the courier quote for your destination before payment.'],
 ['How can I pay?', 'MariBank, bank transfer or cash for same-day pickup. Please wait for our confirmation before paying.'],
 ['What if a toy arrives damaged or incomplete?', 'Contact us in Messenger with a photo so we can check the issue. We do not accept returns or exchanges for a change of mind.'],
 ['Are there bulk discounts?', 'Send the toy names and quantities so we can check stock and pricing.'],
 ['When will a toy be restocked?', 'Tap Ask about restock and send the message. We’ll share an arrival estimate when we have one.']
]
export function Help(){
 return <section className="extra" id="faq"><h2>Frequently asked questions</h2>
 {faq.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
 <aside><h2>Little smiles, happy parents.</h2><p>How did playtime go? Send us your feedback or a photo of your order. We’ll ask before sharing.</p>
 <a className="link" href={shop.facebookUrl}>Visit our Facebook page</a> · <a className="link" href={messengerLink('Hi! I’d like to share feedback on my Pili Play order.')}>Send feedback</a></aside></section>
}
