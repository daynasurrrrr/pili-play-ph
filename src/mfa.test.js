import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from './api.js'

test('owner enrollment, challenges, failed verification, sign out and denied authorization', async t => {
  const data = new Map()
  globalThis.sessionStorage = {getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k)}
  let enrolled=false, permitted=true
  const session={access_token:'mock',refresh_token:'mock',expires_in:3600}
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const path=new URL(url).pathname
    let value
    if (path.endsWith('/token')) value=session
    else if(path.endsWith('/user')) value={factors:enrolled?[{id:'test',factor_type:'totp',status:'verified'}]:[]}
    else if(path.endsWith('/factors')) value={id:'test',totp:{qr_code:'sample',secret:'fixture'}}
    else if(path.endsWith('/test/challenge')) value={id:'sample'}
    else if(path.endsWith('/test/verify')){
      if(JSON.parse(options.body).code!=='012345')return new Response('{}',{status:422})
      enrolled=true
      value={...session,access_token:'verified'}
    } else if(path.endsWith('/is_shop_admin')) value=permitted && options.headers.Authorization==='Bearer verified'
    else assert.ok(path.endsWith('/logout'))
    return new Response(JSON.stringify(value))
  })
  t.after(()=>api.signOut())
  await api.signIn('test@example.invalid','mock')
  assert.ok(api.mfaStep().setup)
  assert.equal(data.size,0)
  await assert.rejects(api.verifyCode('111111'))
  assert.equal(data.size,0)
  await api.verifyCode('012345')
  assert.equal(api.currentSession().access_token,'verified')
  assert.equal(api.mfaStep(),null)
  await api.signOut()
  await api.signIn('test@example.invalid','mock')
  assert.equal(api.mfaStep().setup,null)
  assert.equal(data.size,0)
  permitted=false
  await assert.rejects(api.verifyCode('012345'))
  assert.equal(data.size,0)
  await api.signIn('test@example.invalid','mock')
  await api.signOut()
  await assert.rejects(api.verifyCode('012345'))
})
