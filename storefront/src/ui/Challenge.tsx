import { useEffect, useRef } from 'react'
import { siteKey } from '../lib/catalog'
type Widget = { render: (el: HTMLElement, opts: Record<string, unknown>) => string; remove: (id:string)=>void }
declare global { interface Window { turnstile?: Widget } }
let ready: Promise<void> | undefined
export function Challenge({onToken}:{onToken:(s:string)=>void}) {
  const box=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if (!siteKey || !box.current) return
    const el=box.current
    let widget: string | undefined, cancelled=false
    ready ??= new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.async=true;s.onload=()=>resolve();s.onerror=reject;document.head.append(s)
    })
    void ready.then(()=>{
      if(!cancelled && window.turnstile) widget=window.turnstile.render(el,{sitekey:siteKey,action:'order',callback:onToken,'expired-callback':()=>onToken(''),'error-callback':()=>onToken('')})
    }).catch(()=>{if(!cancelled)el.textContent='Verification unavailable. Refresh and try again.'})
    return ()=>{cancelled=true;if(widget)window.turnstile?.remove(widget)}
  },[onToken])
  return siteKey ? <div ref={box} className="field" /> : <p className="hint">Messenger only for now. This request will not be logged automatically or reserve stock.</p>
}
