import { api } from './api.js'
import { config } from './config.js'
import { AGE_GROUPS, filterProducts, orderMessage, peso } from './domain.js'

const CART_KEY = 'pili.cart.v1'
const app = document.querySelector('#app')
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
const phDateTime = (value) => new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }).format(new Date(value))
const state = {
  page: 'home',
  products: [],
  cart: loadCart(),
  category: 'all',
  age: 'all',
  budget: 'all',
  search: '',
  selected: {},
  loading: false,
  error: '',
  submitted: null,
  admin: false,
  adminTab: 'dashboard',
  adminProducts: [],
  orders: [],
  expenses: [],
  adjustments: [],
  orderDraft: {},
  notice: '',
  reportPeriod: 'month',
  reportBatch: 'all',
}

function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

let audioContext
const tones = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25]

function playNote(index) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  const status = document.querySelector('.xylo-status')
  if (!AudioContextClass || !tones[index]) {
    if (status) status.textContent = 'This browser cannot play the xylophone sound.'
    return
  }
  audioContext ||= new AudioContextClass()
  if (audioContext.state === 'suspended') void audioContext.resume()
  const oscillator = audioContext.createOscillator()
  const gain = audioContext.createGain()
  const now = audioContext.currentTime
  oscillator.type = 'sine'
  oscillator.frequency.value = tones[index]
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.22, now + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65)
  oscillator.connect(gain)
  gain.connect(audioContext.destination)
  oscillator.start(now)
  oscillator.stop(now + 0.66)
  if (status) status.textContent = `Note ${index + 1} played.`
}

function loadCart() {
  try {
    const items = JSON.parse(localStorage.getItem(CART_KEY) || '[]')
    return Array.isArray(items) ? items.filter((line) => line && typeof line.id === 'string' && Number.isInteger(line.quantity) && line.quantity > 0) : []
  } catch {
    return []
  }
}

function saveCart() {
  try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)) } catch { /* The basket remains available for this page visit. */ }
}

function allVariants() {
  return state.products.flatMap((product) => (product.variants || []).map((variant) => ({ ...variant, product })))
}

function cartLines() {
  const index = new Map(allVariants().map((variant) => [variant.id, variant]))
  return state.cart.flatMap((line) => {
    const match = index.get(line.id)
    return match ? [{ ...match, quantity: line.quantity, oldPrice: line.priceAtAdd }] : []
  })
}

function basketTotal() {
  return cartLines().reduce((sum, line) => sum + Number(line.price) * line.quantity, 0)
}

function go(page) {
  location.hash = page === 'home' ? '#/' : page === 'order' ? '#/order' : '#/admin'
}

function route() {
  if (api.currentSession()) api.checkIdle()
  const hash = location.hash.replace(/^#\/?/, '')
  if (location.pathname.endsWith('/admin.html') && !hash.startsWith('admin')) { location.replace('./'); return }
  state.page = hash.startsWith('admin') ? 'admin' : hash === 'order' ? 'order' : 'home'
  state.error = ''
  render()
  if (state.page === 'home' || state.page === 'order') void refreshCatalog()
  if (state.page === 'admin' && api.currentSession()) void loadAdmin()
}

async function refreshCatalog() {
  if (!api.isConfigured()) return
  try {
    state.products = await api.products()
    render()
  } catch (error) {
    state.error = error.message
    render()
  }
}

function header() {
  const count = state.cart.reduce((sum, line) => sum + line.quantity, 0)
  return `<header class="site-header">
    <a class="brand" href="#/" aria-label="Pili Play PH home"><img class="brand-mark-image" src="./assets/mark.svg" alt=""><img class="wordmark" src="./assets/wordmark.webp" alt="Pili Play PH"></a>
    <nav aria-label="Main navigation"><a href="#shop">Shop toys</a><a href="#how-to-order">How to order</a><a href="#contact">Contact</a></nav>
    <button class="cart-button" data-action="basket">Basket <span>${count}</span></button>
  </header>`
}

function footer() {
  return `<footer class="site-footer" id="contact">
    <div><a class="brand footer-brand" href="#/"><img class="brand-mark-image" src="./assets/mark.svg" alt=""><img class="wordmark" src="./assets/wordmark.webp" alt="Pili Play PH"></a><p>Thoughtful toys for curious little hands.</p></div>
    <div><strong>Need a hand?</strong><a href="${esc(config.facebookUrl)}" target="_blank" rel="noreferrer">Message us on Facebook</a></div>
    <p class="footer-note">Please wait for our Messenger confirmation before paying. Your request does not reserve stock.</p>
  </footer>`
}

function productCard(product) {
  const variants = product.eligibleVariants || product.variants || []
  const selectedId = state.selected[product.id]
  const chosen = variants.find((variant) => variant.id === selectedId) || variants.find((variant) => variant.in_stock) || variants[0]
  if (chosen) state.selected[product.id] = chosen.id
  const availableVariants = variants.filter((variant) => variant.in_stock)
  const lowest = availableVariants.length ? Math.min(...availableVariants.map((variant) => variant.price)) : Math.min(...variants.map((variant) => variant.price))
  const from = availableVariants.length > 1 && new Set(availableVariants.map((variant) => variant.price)).size > 1
  const isPreview = product.status === 'coming_soon'
  const isAvailable = chosen?.in_stock && product.status === 'in_stock'
  const art = chosen?.photo_url || product.photo_url || ''
  const options = variants.map((variant) => `<option value="${esc(variant.id)}" ${variant.id === chosen?.id ? 'selected' : ''}>${esc(variant.name)}${isPreview ? '' : ` · ${peso(variant.price)}`}${variant.in_stock || isPreview ? '' : ' · Sold out'}</option>`).join('')
  return `<article class="product-card">
    <div class="product-art ${art ? '' : 'art-placeholder'}">
      ${art ? `<img src="${esc(art)}" alt="${esc(product.name)} — ${esc(chosen?.name || '')}" loading="lazy">` : `<span aria-hidden="true">${esc((product.name || 'P').slice(0, 1))}</span>`}
      <span class="stock-pill ${isPreview ? 'preview' : isAvailable ? 'available' : 'sold'}">${isPreview ? 'Coming soon · Expected January 2027' : isAvailable ? 'In stock' : 'Sold out'}</span>
    </div>
    <div class="product-body"><div class="product-heading"><div><p class="eyebrow">${esc(product.category || 'Toys')}</p><h3>${esc(product.name)}</h3></div>
      <p class="product-price">${isPreview ? 'Coming soon' : `${from ? 'From ' : ''}${peso(lowest)}`}</p></div>
      ${product.age_label ? `<p class="age-label">${esc(product.age_label)}</p>` : ''}
      <p class="product-description">${esc(product.description || 'A new favorite for little hands.')}</p>
      ${product.warnings ? `<p class="product-warning">${esc(product.warnings)}</p>` : ''}
      ${variants.length > 1 ? `<label class="option-label">Choose an option<select data-option-for="${esc(product.id)}">${options}</select></label>` : ''}
      ${isPreview
        ? `<button class="button outline full" data-action="interest" data-product="${esc(product.id)}">I’m interested</button>`
        : `<button class="button full" data-action="add" data-product="${esc(product.id)}" ${isAvailable ? '' : 'disabled'}>${isAvailable ? `Add to basket · ${peso(chosen.price)}` : 'Sold out'}</button>`}
    </div>
  </article>`
}

function shop() {
  const filtered = filterProducts(state.products, { category: state.category, age: state.age, budget: state.budget, query: state.search })
  const categories = [...new Set(state.products.map((product) => product.category).filter(Boolean))]
  return `<section class="shop-section" id="shop">
    <div class="section-heading"><div><p class="eyebrow">The toy shelf</p><h2>Find your next favorite.</h2></div><label class="search"><span class="sr-only">Search toys</span><input data-filter="search" type="search" placeholder="Search toys…" value="${esc(state.search)}"></label></div>
    <div class="filter-bar" aria-label="Shop filters">
      <label>Category<select data-filter="category"><option value="all">All toys</option>${categories.map((category) => `<option value="${esc(category)}" ${state.category === category ? 'selected' : ''}>${esc(category)}</option>`).join('')}</select></label>
      <label>Shop by age<select data-filter="age"><option value="all">Any age</option>${AGE_GROUPS.map((group) => `<option value="${group.id}" ${state.age === group.id ? 'selected' : ''}>${group.label}</option>`).join('')}</select></label>
      <label>Budget<select data-filter="budget"><option value="all">Any price</option><option value="200" ${state.budget === '200' ? 'selected' : ''}>Under ₱200</option><option value="350" ${state.budget === '350' ? 'selected' : ''}>Under ₱350</option><option value="500" ${state.budget === '500' ? 'selected' : ''}>Under ₱500</option></select></label>
      ${(state.age !== 'all' || state.category !== 'all' || state.budget !== 'all' || state.search) ? '<button class="text-button" data-action="clear-filters">Clear filters</button>' : ''}
    </div>
    <p class="result-count">${filtered.length} ${filtered.length === 1 ? 'toy' : 'toys'}</p>
    ${filtered.length ? `<div class="product-grid">${filtered.map(productCard).join('')}</div>` : `<div class="empty-state"><span aria-hidden="true">✳</span><h3>${state.products.length ? 'No toys match those filters.' : 'The shelf is being prepared.'}</h3><p>${state.products.length ? 'Try another age or budget, or clear your filters.' : 'We’re checking the new arrivals and quantities. Please check back soon.'}</p><button class="button outline" data-action="clear-filters">Clear filters</button></div>`}
  </section>`
}

function homePage() {
  return `${header()}
    <main>
      <section class="hero"><div class="hero-copy"><p class="eyebrow">Play is a little kind of magic</p><h1>Big ideas.<br><span>Little hands.</span></h1><p>Thoughtful toys, puzzles and playful learning for the curious kids in your life.</p><a class="button" href="#shop">Explore the toy shelf</a></div>
        <div class="hero-art" aria-hidden="true"><span class="shape circle"></span><span class="shape triangle"></span><span class="shape block"></span><span class="toy-star">✳</span><span class="hero-caption">Made for<br>happy play</span></div>
      </section>
      ${shop()}
      <section class="xylo-section" id="play">
        <div class="xylo-copy"><p class="eyebrow">A little play break</p><h2>Try the xylophone.</h2><p>Tap a bar or press a number key from 1 to 8. What tune will you make?</p><p class="xylo-status" aria-live="polite">Choose a note to play.</p></div>
        <div class="xylo-keys" role="group" aria-label="Playable xylophone">
          ${['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'].map((note, index) => `<button class="xylo-key key-${index + 1}" data-note="${index}" aria-label="Play ${note}${index === 7 ? '5' : '4'}" title="Key ${index + 1}"><span>${index + 1}</span></button>`).join('')}
        </div>
      </section>
      <section class="how-section" id="how-to-order"><p class="eyebrow">Easy as play</p><h2>How to order</h2><div class="steps">
        <article><span>01</span><h3>Choose your toys</h3><p>Add available options to your basket. Your basket does not reserve stock.</p></article>
        <article><span>02</span><h3>Send your request</h3><p>We’ll check stock, confirm the delivery fee and send your final total through Messenger.</p></article>
        <article><span>03</span><h3>Wait for confirmation</h3><p>Please wait for our confirmation before paying. Online payment is due within 30 minutes after confirmation.</p></article>
      </div><p class="policy-note">Cash is for same-day pickup only and is due by 8 PM. We don’t offer cash on delivery. The customer pays the courier fee. We don’t accept returns for a change of mind.</p></section>
      <section class="condition-section"><div><p class="eyebrow">A little note from us</p><h2>We’ll show you the details.</h2></div><p>If we spot a torn box or a missing piece, we’ll show you a photo, explain exactly what’s missing and confirm the price before you decide. Spare parts may not be available separately. We don’t accept returns for a change of mind.</p></section>
    </main>${footer()}${state.error ? toast(state.error) : ''}${basketDrawer()}`
}

function basketDrawer() {
  const lines = cartLines()
  if (!lines.length) return ''
  return `<aside class="basket-bar" aria-label="Your basket"><span>${lines.reduce((sum, line) => sum + line.quantity, 0)} items · <strong>${peso(basketTotal())}</strong></span><a class="button" href="#/order">Review basket</a></aside>`
}

function basketPage() {
  const lines = cartLines()
  if (state.submitted) return submittedPage()
  const draft = state.orderDraft
  const deliverySelected = draft.fulfillment === 'delivery'
  const defaultPayment = deliverySelected ? 'maribank' : 'cash'
  return `${header()}<main class="order-page"><a class="back-link" href="#/">← Back to toys</a><div class="order-title"><p class="eyebrow">Almost there</p><h1>Your basket</h1></div>
    ${state.error ? toast(state.error) : ''}
    ${lines.length ? `<div class="order-layout"><section class="basket-lines"><h2>Your toys</h2>${lines.map((line) => `<article class="basket-line">
      <div class="basket-thumb">${line.photo_url ? `<img src="${esc(line.photo_url)}" alt="">` : `<span>${esc(line.product.name.slice(0, 1))}</span>`}</div>
      <div class="basket-line-info"><h3>${esc(line.product.name)}</h3><p>${esc(line.name)}${line.detail ? ` · ${esc(line.detail)}` : ''}</p><p>${peso(line.price)} each</p>${line.oldPrice != null && line.oldPrice !== line.price ? `<p class="changed-price">Price changed from ${peso(line.oldPrice)}. Review before sending.</p>` : ''}${!line.in_stock ? '<p class="changed-price">This option is no longer available.</p>' : ''}</div>
      <div class="qty-control"><button data-action="qty" data-id="${esc(line.id)}" data-delta="-1" aria-label="Remove one">−</button><span>${line.quantity}</span><button data-action="qty" data-id="${esc(line.id)}" data-delta="1" aria-label="Add one">+</button></div>
      <strong>${peso(line.price * line.quantity)}</strong>
    </article>`).join('')}
      <div class="subtotal"><span>Subtotal before delivery</span><strong>${peso(basketTotal())}</strong><p>The shop confirms availability, delivery fee and final total through Messenger.</p></div>
    </section><form class="order-form" id="order-form"><h2>Your details</h2><p class="form-intro">Hello! Kindly fill out the details below para ma-process nato inyong order.</p>
      <label>Full name<input required name="customer_name" autocomplete="name" minlength="2" value="${esc(draft.customer_name || '')}"></label>
      <label>Contact number<input required name="phone" autocomplete="tel" inputmode="tel" minlength="7" value="${esc(draft.phone || '')}"></label>
      <fieldset><legend>Preferred method</legend><label class="choice"><input type="radio" name="fulfillment" value="pickup" ${!deliverySelected ? 'checked' : ''}> Pickup</label><label class="choice"><input type="radio" name="fulfillment" value="delivery" ${deliverySelected ? 'checked' : ''}> Delivery</label></fieldset>
      <label>Preferred date<input required type="date" min="${today}" name="requested_date" value="${esc(draft.requested_date || today)}"></label>
      <label>Preferred time<input required type="time" name="requested_time" value="${esc(draft.requested_time || '')}"></label>
      <div class="delivery-fields" ${deliverySelected ? '' : 'hidden'}><label>Complete delivery address<textarea name="delivery_address" rows="3" autocomplete="street-address" ${deliverySelected ? 'required' : ''}>${esc(draft.delivery_address || '')}</textarea></label><label>Google Maps link<input type="url" name="map_link" placeholder="https://maps.google.com/…" value="${esc(draft.map_link || '')}"></label><label>Nearest landmark<input name="landmark" value="${esc(draft.landmark || '')}"></label></div>
      <fieldset><legend>Payment method</legend><label class="choice"><input type="radio" name="payment_method" value="cash" ${!draft.payment_method || draft.payment_method === 'cash' ? (deliverySelected ? '' : 'checked') : ''}> Cash <small>Same-day pickup only</small></label><label class="choice"><input type="radio" name="payment_method" value="maribank" ${draft.payment_method === 'maribank' || (deliverySelected && !draft.payment_method) ? 'checked' : ''}> MariBank</label><label class="choice"><input type="radio" name="payment_method" value="bank" ${draft.payment_method === 'bank' ? 'checked' : ''}> Bank transfer</label></fieldset>
      <label>Note <span class="muted">(optional)</span><textarea name="note" rows="2">${esc(draft.note || '')}</textarea></label>
      <p class="policy-note compact">Please double-check your choices. Wait for our confirmation before paying. Online payment is due within 30 minutes after we confirm your total. For cash pickup, pay by 8 PM today. No COD. Customer pays the courier fee.</p>
      <div id="order-challenge"></div><p class="fine-print" id="challenge-status" role="status"></p>
      <button class="button full" type="submit" ${state.loading ? 'disabled' : ''}>${state.loading ? 'Preparing request…' : config.turnstileSiteKey ? 'Send order request' : 'Prepare Messenger order'}</button>
      <p class="fine-print">Sending a request does not confirm an order or reserve stock. We’ll verify availability and send the confirmed total before payment.</p>
    </form></div>` : `<div class="empty-state"><h2>Your basket is empty.</h2><p>Pick a toy you love and it’ll be waiting here.</p><a class="button" href="#shop">Browse toys</a></div>`}
  </main>${footer()}${basketDrawer()}`
}

function submittedPage() {
  const data = state.submitted
  const message = orderMessage(data)
  return `${header()}<main class="order-page submitted">${state.error ? toast(state.error) : ''}<div class="success-mark">✓</div><p class="eyebrow">${data.manual ? 'Messenger order preview' : 'Order request created'}</p><h1>Thanks, ${esc(data.customer_name)}!</h1><p>${data.manual ? 'Your message is ready to copy. It has not been sent or saved as an order yet.' : `Your request <strong>${esc(data.order_code)}</strong> is not confirmed yet.`} No items are held. Copy the message below and send it in Messenger so we can check stock and confirm your total.</p>
    <div class="message-preview"><pre>${esc(message)}</pre></div>
    <div class="button-row"><button class="button" data-action="copy-request">Copy order message</button><a class="button outline" href="${esc(config.messengerUrl)}" target="_blank" rel="noreferrer">Open Messenger</a></div>
    <a class="back-link" href="#/">Back to the shop</a></main>${footer()}`
}

function adminShell(content) {
  return `<div class="admin-shell"><aside class="admin-sidebar"><a class="admin-brand" href="#/"><img class="brand-mark-image" src="./assets/mark.svg" alt=""><span>Owner dashboard</span></a>
    <nav aria-label="Owner dashboard">${[['dashboard', 'Overview'], ['products', 'Products & stock'], ['preview','Batch preview'], ['orders', 'Orders'], ['reports', 'Sales & expenses']].map(([id, label]) => `<button data-admin-tab="${id}" class="${state.adminTab === id ? 'active' : ''}">${label}</button>`).join('')}</nav>
    <button class="admin-signout" data-action="logout">Log out</button></aside><main class="admin-main">${content}</main></div>`
}

function loginPage() {
  const step = api.mfaStep()
  if (step) {
    const setup = step.setup
    const qr = setup && (setup.qr_code.startsWith('data:image/svg+xml') ? setup.qr_code : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(setup.qr_code))
    return `<main class="login-screen"><form class="login-card" id="mfa-form">
      <p class="eyebrow">Pili Play PH · Step 2 of 2</p>
      <h1>${setup ? 'Set up your authenticator' : 'Verify your login'}</h1>
      ${setup ? `<p>In Google Authenticator, tap + and scan this QR code. Keep your existing Supabase entry. This adds a separate Pili Play PH code.</p>
        <img src="${esc(qr)}" width="208" height="208" style="margin:auto;background:white;padding:8px" alt="Private QR code for Pili Play PH admin setup">
        <details><summary>Using the same phone?</summary><p>Choose Enter a setup key, name it Pili Play PH Admin and select Time based. Keep this key private.</p><code style="overflow-wrap:anywhere;user-select:all">${esc(setup.secret)}</code></details>`
        : '<p>Open your authenticator and use the current Pili Play PH code.</p>'}
      ${step.count>1 ? `<label>Authenticator<select name="factor">${Array.from({length:step.count},(_,i)=>`<option value="${i}">Authenticator ${i+1}</option>`).join('')}</select></label>` : ''}
      <label>Six-digit code<input type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" name="code" maxlength="6" required></label>
      <p class="error" role="alert">${esc(state.error)}</p>
      <button type="submit" class="button full">Verify &amp; continue</button>
      <button type="button" class="button outline" data-action="logout">Back to sign in</button>
      <p>Finish within five minutes. Never share your code or QR image.</p>
      <details><summary>Lost your phone?</summary><p>Use your secured Supabase dashboard to manage factors under Authentication → Users for your shop account. After removing the lost factor, sign in here again to pair your replacement device. Supabase dashboard recovery codes are separate.</p></details>
    </form></main>`
  }
  return `<main class="login-screen"><a class="back-link" href="#/">← Customer shop</a><form class="login-card" id="login-form"><span class="brand-mark">P</span><p class="eyebrow">Private owner access</p><h1>Welcome back.</h1><p>Step 1 of 2 · Enter your email and password. Your authenticator comes next.</p><label>Email<input type="email" name="email" autocomplete="username" required></label><label>Password<input type="password" name="password" autocomplete="current-password" required></label>${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}<button class="button full">Sign in</button><p class="fine-print">Access is protected by Supabase authentication and database policies. No admin password is stored in this website.</p></form></main>`
}

let adminLoad = 0
function resetAdmin() {
  adminLoad++
  Object.assign(state, { admin: false, adminTab: 'dashboard', adminProducts: [], orders: [], expenses: [], adjustments: [], notice: '' })
  document.querySelectorAll('.modal-backdrop').forEach(el => el.remove())
}
window.addEventListener('pili:session-ended', () => { resetAdmin(); render() })
async function loadAdmin() {
  if (!api.isConfigured() || !api.currentSession()) return
  const attempt = ++adminLoad
  try {
    await api.verifyAdmin()
    const [products, orders, expenses, adjustments, counts] = await Promise.all([api.adminProducts(), api.adminOrders(), api.expenses(), api.inventoryAdjustments(),api.counts().catch(()=>[])])
    if (attempt !== adminLoad || !api.currentSession()) return
    state.preview=await api.ownerPreview().then(rows=>rows[0]?.content??defaultPreview).catch(()=>null)
    if (attempt !== adminLoad || !api.currentSession()) return
    state.counts = counts
    state.adminProducts = products
    state.orders = orders
    state.expenses = expenses
    state.adjustments = adjustments
    state.admin = true
    state.error = ''
  } catch (error) {
    if (attempt !== adminLoad) return
    resetAdmin()
    state.error = error.message
  }
  render()
}

function dashboardPage() {
  const orderTotal = state.orders.filter(o=>o.status!=='cancelled').reduce((sum, order) => sum + Number(order.subtotal || 0), 0)
  const completed = state.orders.filter((order) => order.status === 'completed')
  const salesToday = completed.filter((order) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(order.updated_at)) === today)
    .reduce((sum, order) => sum + order.subtotal - order.discount, 0)
  const salesMonth = completed.filter((order) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(order.updated_at)).slice(0, 7) === today.slice(0, 7))
    .reduce((sum, order) => sum + order.subtotal - order.discount, 0)
  const pending = state.orders.filter((order) => order.status === 'request_submitted').length
  const expired = state.orders.filter((order) => ['awaiting_payment', 'cash_due_at_pickup'].includes(order.status) && order.hold_expires_at && new Date(order.hold_expires_at) <= new Date()).length
  const reserved = state.adminProducts.flatMap((product) => product.product_variants || []).flatMap((variant) => variant.inventory || []).reduce((sum, item) => sum + item.reserved, 0)
  const low = state.adminProducts.filter((product) => ['in_stock', 'coming_soon'].includes(product.status)).flatMap((product) => product.product_variants || []).flatMap((variant) => variant.inventory || []).filter((item) => item.stock_on_hand - item.reserved > 0 && item.stock_on_hand - item.reserved <= 2).length
  return `<header class="admin-heading"><div><p class="eyebrow">Your shop, at a glance</p><h1>Welcome back, Faye.</h1></div><button class="button outline" data-action="refresh-admin">Refresh</button></header>
    <details class="admin-panel"><summary>Shop activity · all-time clicks</summary><div class="table-wrap"><table class="data-table"><thead><tr><th>Toy</th><th>Views</th><th>Basket increases</th><th>Messenger orders clicked</th><th>Inquiries clicked</th></tr></thead><tbody>${state.adminProducts.map(p=>`<tr><td>${esc(p.name)}</td>${['view','add','message','interest'].map(e=>`<td>${state.counts?.find(c=>c.product_id===p.id && c.event===e)?.hits||0}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
    <div class="metric-grid"><article><span>Products</span><strong>${state.adminProducts.filter((product) => product.status === 'in_stock').length}</strong></article><article><span>Pending requests</span><strong>${pending}</strong></article><article><span>Units reserved</span><strong>${reserved}</strong></article><article><span>Expired holds · release</span><strong>${expired}</strong></article><article><span>Low stock options</span><strong>${low}</strong></article><article><span>Sales today</span><strong>${peso(salesToday)}</strong></article><article><span>Sales this month</span><strong>${peso(salesMonth)}</strong></article><article><span>Order requests</span><strong>${state.orders.filter(o=>o.status!=='cancelled').length}</strong></article><article><span>Non-cancelled subtotals</span><strong>${peso(orderTotal)}</strong></article></div>
    <section class="admin-panel"><div class="panel-title"><div><p class="eyebrow">Needs your attention</p><h2>Incoming requests</h2></div><button class="text-button" data-admin-tab="orders">See all orders →</button></div>
    ${pending ? `<div class="table-wrap">${ordersTable(state.orders.filter((order) => order.status === 'request_submitted').slice(0, 5), true)}</div>` : '<p class="empty-admin">Nothing waiting for confirmation right now.</p>'}</section>
    <p class="setup-reminder">Stock and prices stay hidden from customers until you publish the product. Only confirm an order after checking its options and total.</p>`
}

function productsPage() {
  return `<header class="admin-heading"><div><p class="eyebrow">Owner controls</p><h1>Products & stock</h1></div><button class="button" data-action="new-product">+ Add product</button></header>
    <div class="admin-panel"><p class="panel-note">Costs and exact stock are visible only in your signed-in admin account. Customers see availability labels, not counts.</p>
    ${state.adminProducts.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Product / option</th><th>SKU</th><th>Stock</th><th>Reserved</th><th>Available</th><th>Cost</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>${state.adminProducts.flatMap((product) => (product.product_variants || []).map((variant) => {
      const inventory = variant.inventory?.[0] || { stock_on_hand: 0, reserved: 0, purchase_cost: 0 }
      return `<tr><td><strong>${esc(product.name)}</strong><small>${esc(variant.name)}</small></td><td>${esc(variant.variant_codes?.[0]?.code || '—')}</td><td>${inventory.stock_on_hand}</td><td>${inventory.reserved}</td><td><strong>${inventory.stock_on_hand - inventory.reserved}</strong></td><td><span>${peso(inventory.purchase_cost)}</span></td><td>${peso(variant.price)}</td><td><span class="status-tag ${esc(product.status)}">${esc(product.status.replace('_', ' '))}</span></td><td><button class="text-button" data-action="edit-product" data-id="${esc(product.id)}">Edit</button></td></tr>`
    })).join('')}</tbody></table></div>` : '<p class="empty-admin">No products yet. Add the verified products and quantities before making them available to customers.</p>'}
    ${state.adjustments.length ? `<div class="adjustment-history"><h2>Recent stock changes</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>When</th><th>Product / option</th><th>Change</th><th>Reason</th></tr></thead><tbody>${state.adjustments.map((adjustment) => {
      const match = state.adminProducts.flatMap((product) => (product.product_variants || []).map((variant) => ({ product, variant }))).find(({ variant }) => variant.id === adjustment.variant_id)
      return `<tr><td>${phDateTime(adjustment.created_at)}</td><td>${match ? `${esc(match.product.name)} · ${esc(match.variant.name)}` : 'Archived option'}</td><td>${adjustment.adjustment > 0 ? '+' : ''}${adjustment.adjustment}</td><td>${esc(adjustment.reason)}</td></tr>`
    }).join('')}</tbody></table></div></div>` : ''}</div>`
}

const statusLabel = (status) => ({
  request_submitted: 'Pending review',
  awaiting_payment: 'Awaiting payment',
  cash_due_at_pickup: 'Cash due at pickup',
  paid: 'Paid',
  for_pickup: 'For pickup / dispatch',
  completed: 'Completed',
  cancelled: 'Cancelled',
}[status] || status)

function ordersTable(orders, compact = false) {
  return `<table class="data-table"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Subtotal</th><th>Status</th>${compact ? '' : '<th>Next step</th>'}</tr></thead><tbody>${orders.map((order) => `<tr><td><strong>${esc(order.order_code)}</strong><small>${order.hold_expires_at ? `${new Date(order.hold_expires_at) <= new Date() ? 'EXPIRED · release' : 'Hold until'} ${phDateTime(order.hold_expires_at)}` : phDateTime(order.created_at)}</small></td><td>${esc(order.customer_name)}<small>${esc(order.phone)}</small></td><td>${order.lines?.reduce((sum, line) => sum + line.quantity, 0) ?? 0} items</td><td>${peso(order.subtotal)}</td><td><span class="status-tag ${esc(order.status)}">${esc(order.refunded_at?'Refunded':statusLabel(order.status))}</span></td>${compact ? '' : `<td><button class="button small outline" data-action="order-detail" data-id="${esc(order.id)}">Review</button></td>`}</tr>`).join('')}</tbody></table>`
}

const reasons = ["Customer changed their mind","No response / Ghost buyer","Payment deadline expired","Duplicate order","Fake order","Test / Dummy order","Out of stock","Others"]
const folders = ['Pending','Reserved','Paid','Completed','Refunded','Cancelled','Archived','Trash']
function folder(o) {
  if(o.refunded_at)return 'Refunded'
  return o.cleanup_folder || ({ request_submitted:'Pending', awaiting_payment:'Reserved', cash_due_at_pickup:'Reserved', paid:'Paid', for_pickup:'Paid', completed:'Completed', cancelled:'Cancelled' })[o.status]
}
function cleanupButtons(f, id='') {
  const ops = {Cancelled:['Archive','Trash'], Archived:['Restore','Trash'], Trash:['Restore','Delete']}[f] || []
  return ops.map(op => `<button type="button" class="button small outline" data-action="cleanup" data-op="${op}" data-id="${esc(id)}">${({Trash:'Move to Trash',Delete:'Delete permanently'})[op] || op}</button>`).join('')
}
function ordersPage() {
  const f = state.folder || 'Pending'
  const rows = state.orders.filter(o=>folder(o)===f)
  const bulk = cleanupButtons(f)
  return `<header class="admin-heading"><div><p class="eyebrow">Messenger requests</p><h1>Orders</h1></div><button class="button outline" data-action="release-expired">Release expired holds</button></header>
    <div class="admin-panel"><p class="panel-note">An incoming request is not confirmed. Confirm availability, set the delivery fee and final total to start a reservation.</p>
    <div class="button-row wrap" style="display:flex;flex-wrap:wrap">${folders.map(t=>`<button class="button small ${t===f?'':'outline'}" aria-pressed="${t===f}" data-action="folder" data-id="${t}">${t} (${state.orders.filter(o=>folder(o)===t).length})</button>`).join('')}</div>
    ${bulk && rows.length ? `<p>Select up to 100 cancelled orders. Restore returns them to Cancelled.</p><div class="button-row wrap"><button class="text-button" data-action="select-orders">Select all / clear</button>${bulk}</div>` : ''}
    ${rows.map(o=>`<article style="border-top:1px solid #ddd;padding:16px 0;margin-top:12px;overflow-wrap:anywhere">
      <label>${bulk?`<input style="width:22px;height:22px" type="checkbox" data-clean-id="${esc(o.id)}">` : ''} <strong>${esc(o.order_code)}</strong></label>
      <p>${esc(o.customer_name)} · ${peso(o.subtotal)} · ${o.lines.reduce((n,l)=>n+l.quantity,0)} items<br>${esc(o.refunded_at?'Refunded':statusLabel(o.status))} · ${phDateTime(o.created_at)}
      ${o.hold_expires_at ? '<br>'+(new Date(o.hold_expires_at)<=new Date()?'Expired · release ':'Hold until ')+phDateTime(o.hold_expires_at):''}
      ${o.cancellation_reason?'<br>'+esc(o.cancellation_reason):''}</p>
      <button class="button small outline" data-action="order-detail" data-id="${esc(o.id)}">Review</button></article>`).join('') || '<p>No orders here.</p>'}</div>`
}

function reportsPage() {
  const startOfToday = Date.parse(`${today}T00:00:00Z`)
  const orderDay = (order) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(order.updated_at))
  const inPeriod = (day) => {
    const dayMs = Date.parse(`${day}T00:00:00Z`)
    if (state.reportPeriod === 'today') return day === today
    if (state.reportPeriod === 'week') return dayMs >= startOfToday - 6 * 86400000 && dayMs <= startOfToday
    if (state.reportPeriod === 'month') return day.startsWith(today.slice(0, 7))
    return true
  }
  const completed = state.orders.filter((order) => order.status === 'completed' && inPeriod(orderDay(order)))
  const filteredLines = completed.flatMap((order) => order.lines.filter((line) => state.reportBatch === 'all' || line.product_batch === state.reportBatch).map((line) => ({ ...line, order })))
  const selectedSubtotal = filteredLines.reduce((sum, line) => sum + line.quantity * line.unit_price, 0)
  const selectedDiscount = filteredLines.reduce((sum, line) => sum + (line.order.subtotal ? line.order.discount * line.quantity * line.unit_price / line.order.subtotal : 0), 0)
  const revenue = Math.round(selectedSubtotal - selectedDiscount)
  const cost = filteredLines.reduce((sum, line) => sum + line.quantity * line.unit_cost, 0)
  const expenses = state.expenses.filter((expense) => inPeriod(expense.incurred_on)).reduce((sum, expense) => sum + expense.amount, 0)
  const batches = [...new Set(state.orders.flatMap((order) => order.lines.map((line) => line.product_batch).filter(Boolean)))].sort()
  return `<header class="admin-heading"><div><p class="eyebrow">Keep the books close</p><h1>Sales & expenses</h1></div><div class="button-row"><button class="button outline" data-action="export-orders">Export orders</button><button class="button outline" data-action="export-inventory">Export inventory</button></div></header>
    <div class="filter-bar report-filters"><label>Period<select data-filter="report-period"><option value="today" ${state.reportPeriod === 'today' ? 'selected' : ''}>Today</option><option value="week" ${state.reportPeriod === 'week' ? 'selected' : ''}>Last 7 days</option><option value="month" ${state.reportPeriod === 'month' ? 'selected' : ''}>This month</option><option value="all" ${state.reportPeriod === 'all' ? 'selected' : ''}>All time</option></select></label><label>Batch<select data-filter="report-batch"><option value="all">All batches</option>${batches.map((batch) => `<option value="${esc(batch)}" ${state.reportBatch === batch ? 'selected' : ''}>${esc(batch)}</option>`).join('')}</select></label></div>
    <details class="admin-panel"><summary>Shop activity · all-time clicks</summary><div class="table-wrap"><table class="data-table"><thead><tr><th>Toy</th><th>Views</th><th>Basket increases</th><th>Messenger orders clicked</th><th>Inquiries clicked</th></tr></thead><tbody>${state.adminProducts.map(p=>`<tr><td>${esc(p.name)}</td>${['view','add','message','interest'].map(e=>`<td>${state.counts?.find(c=>c.product_id===p.id && c.event===e)?.hits||0}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
    <div class="metric-grid"><article><span>Completed product sales</span><strong>${peso(revenue)}</strong></article><article><span>Cost of goods sold</span><strong>${peso(cost)}</strong></article><article><span>Gross profit</span><strong>${peso(revenue - cost)}</strong></article><article><span>Recorded expenses</span><strong>${peso(expenses)}</strong></article><article><span>Net profit (before other costs)</span><strong>${peso(revenue - cost - expenses)}</strong></article></div>
    <section class="admin-panel"><div class="panel-title"><div><p class="eyebrow">Shop costs</p><h2>Expenses</h2></div></div><form id="expense-form" class="inline-form"><label>Description<input required name="description" placeholder="Packaging, shipping, ads…"></label><label>Amount (₱)<input required name="amount" type="number" min="0" step="1"></label><label>Category<select name="category"><option>International shipping</option><option>Local courier</option><option>Packaging</option><option>Advertising</option><option>Customs and fees</option><option>Other</option></select></label><button class="button small">Add expense</button></form>
    ${state.expenses.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Amount</th></tr></thead><tbody>${state.expenses.map((item) => `<tr><td>${esc(item.incurred_on)}</td><td>${esc(item.description)}</td><td>${esc(item.category)}</td><td>${peso(item.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty-admin">No expenses recorded yet.</p>'}</section>`
}

function adminContent() {
  if (!api.isConfigured()) return `<main class="login-screen"><a class="back-link" href="#/">← Customer shop</a><section class="login-card"><span class="brand-mark">P</span><p class="eyebrow">Almost ready</p><h1>Admin setup needed.</h1><p>Connect the Supabase project and run the secure database setup before signing in. Follow the step-by-step guide in the repository README.</p></section></main>`
  if (!api.currentSession() || !state.admin) return loginPage()
  const content = state.adminTab==='preview'?previewEditor():state.adminTab === 'products' ? productsPage()
    : state.adminTab === 'orders' ? ordersPage()
      : state.adminTab === 'reports' ? reportsPage()
        : dashboardPage()
  return adminShell(`${state.error ? toast(state.error) : ''}${state.notice ? toast(state.notice, true) : ''}${content}`)
}

const categories=['Baby & Sensory Toys','Wooden Toys','Puzzles & Brain Games','Books & Flash Cards','Arts & Crafts','Building & Construction','Pretend Play','Math & Science','Musical Toys','Busy Boards & Fine Motor','Vehicles & Active Play']
function suggested(code){
 const n=Number(/^PP-(\d{3})[A-Z]?$/i.exec(code.trim())?.[1])
 return categories[[[15,20,31,32,36,45,52,53,54],[3,33],[5,24,25,49,59,60,61,65,66,68],[6,14,16,17,18,19,23,29,30,34,37,39,41,43,57],[1,11,21,22,38,40,46,58,62,63,64,67,69,70,71],[2,26,35],[27,28,47],[4,42,44,48,50,51],[],[12],[55,56]].findIndex(g=>g.includes(n))]||''
}
function productForm(product = null) {
  const variants = product?.product_variants?.length ? product.product_variants : [{
    name: 'Standard', detail: '', price: '', variant_code: '', stock_on_hand: 0,  photo_url: '', sort_order: 0,
  }]
  const getInventory = (variant) => variant.inventory?.[0] || { stock_on_hand: 0, reserved: 0, purchase_cost: 0 }
  return `<div class="modal-backdrop" data-action="close-modal"><section class="editor-modal" role="dialog" aria-modal="true" aria-labelledby="product-editor-title">
    <header><div><p class="eyebrow">${product ? 'Edit catalog listing' : 'New listing'}</p><h2 id="product-editor-title">${product ? 'Edit product' : 'Add product'}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></header>
    <form id="product-form" data-id="${esc(product?.id || '')}">
      <div class="form-grid"><label>Product name<input required name="name" value="${esc(product?.name || '')}"></label><label>SKU (optional for the whole product)<input name="product_code" value="${esc(product?.product_codes?.[0]?.code || '')}" pattern="[A-Za-z0-9._\\-]+" title="Use letters, numbers, dot, dash or underscore."></label>
      <label>Category<input required name="category" list="categories" value="${esc((['Arts','Puzzles'].includes(product?.category) && suggested(product.product_codes?.[0]?.code||'')) || product?.category || '')}" placeholder="Choose a category"><datalist id="categories">${categories.map(c=>`<option value="${c}"></option>`).join('')}</datalist></label><label>Batch<input name="batch" value="${esc(product?.batch || '')}" placeholder="Batch 1"></label>
      <label>Minimum age (months)<input name="min_age_months" type="number" min="0" value="${esc(product?.min_age_months ?? '')}" placeholder="Leave blank if unverified"></label>
      <label>Age label<input name="age_label" value="${esc(product?.age_label || '')}" placeholder="e.g. 3+"></label><label>Product status<select name="status"><option value="hidden" ${product?.status === 'hidden' || !product ? 'selected' : ''}>Hidden</option><option value="in_stock" ${product?.status === 'in_stock' ? 'selected' : ''}>In stock</option><option value="coming_soon" ${product?.status === 'coming_soon' ? 'selected' : ''}>Coming soon</option><option value="archived" ${product?.status === 'archived' ? 'selected' : ''}>Archived</option></select></label></div>
      <p>Use the manufacturer’s age and warnings. Leave unverified fields blank.</p>
      <label>Shared extra photos · up to 10 MB each<input type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" name="gallery_files"></label>
      <label>Shared demo video · up to 50 MB, replaces existing video<input type="file" accept="video/mp4,video/webm" name="video_file"></label>
      ${[['contents' ,'In the box · one item per line'],['skills','Skills to practice · one per line'],['materials','Material and quantity'],['gallery','Extra photo URLs · HTTPS, one per line, delete a line to remove'],['demo','Demo video URL · HTTPS']].map(([k,label])=>`<label>${label}<textarea name="${k}" rows="2">${esc(product?.[k]||'')}</textarea></label>`).join('')}
      <label><input type="checkbox" name="featured" style="width:auto" ${product?.featured?'checked':''}> Feature the product photo beside Pili na! (1–5 in-stock products, one cover each)</label>
      <label>Highlight<select name="badge"><option value="">None</option>${['New Arrival','Back in Stock','Best Seller'].map(b=>`<option ${product?.badge===b?'selected':''}>${b}</option>`).join('')}</select></label>
      <label>Description<textarea name="description" rows="3">${esc(product?.description || '')}</textarea></label><label>Safety warnings<textarea name="warnings" rows="2">${esc(product?.warnings || '')}</textarea></label>
      <div class="variant-editor-head"><div><h3>Sellable options</h3><p>Each set or design has its own SKU, price and stock.</p></div><button type="button" class="button small outline" data-action="add-variant">+ Add option</button></div>
      <div class="variant-rows">${variants.map((variant, index) => variantEditor(variant, getInventory(variant), index)).join('')}</div>
      <div class="preview-box"><p class="eyebrow">Customer preview</p><strong data-preview-name>${esc(product?.name || 'Your product name')}</strong><p data-preview-desc>${esc(product?.description || 'Product description preview.')}</p></div>
      <p class="fine-print">Publishing shows this item to customers. Verify codes, photos, warnings, stock and prices first.</p>
      <div class="button-row"><button type="button" class="button outline" data-action="close-modal">Cancel</button><button class="button" type="submit">Save product</button></div>
    </form>
  </section></div>`
}

function variantEditor(variant, inventory, index) {
  return `<fieldset class="variant-row"><legend>Option ${index + 1}</legend><input type="hidden" name="variant_id" value="${esc(variant.id || '')}">
    <div class="form-grid"><label>Option name<input required name="variant_name" value="${esc(variant.name || '')}" placeholder="Blue / 80 pieces"></label><label>Option SKU<input required name="variant_code" value="${esc(variant.variant_codes?.[0]?.code || variant.variant_code || '')}" pattern="[A-Za-z0-9._\\-]+"></label>
    <label>Price (₱)<input required name="price" type="number" min="0" step="1" value="${esc(variant.price ?? '')}"></label><label>Unit cost (₱)<input required name="purchase_cost" type="number" min="0" step="1" value="${esc(inventory.purchase_cost ?? 0)}"></label>
    <label>Sellable stock (including reserved)<input required name="stock_on_hand" type="number" min="${esc(inventory.reserved || 0)}" step="1" value="${esc(inventory.stock_on_hand ?? 0)}" ></label><label>Option detail<input name="detail" value="${esc(variant.detail || '')}"></label>
    <label class="photo-upload">Cover photo<input type="file" name="photo_file" accept="image/*"><input type="hidden" name="photo_url" value="${esc(variant.photo_url || '')}"><span data-photo-status>${variant.photo_url ? 'Photo uploaded' : 'Choose a photo to upload when saving.'}</span></label>
    <label class="photo-upload">Extra photos for this option<input type="file" multiple name="option_photos" accept="image/jpeg,image/png,image/webp,image/avif"><span>Select multiple images together · 10 MB each</span></label>
    <div style="grid-column:1/-1;display:flex;flex-wrap:wrap;gap:12px">
      ${[variant.photo_url,...(variant.gallery||'').split('\n')].map((url,i)=>url ? `<div><img width="88" height="88" style="object-fit:cover;border-radius:10px" src="${esc(url)}" alt="Option photo ${i+1}">${i===0?'Cover':`<label style="display:block"><input type="checkbox" name="remove_extra" value="${esc(url)}"> Remove</label>`}</div>`:'').join('')}
    </div>
    <label class="photo-upload">Video for this option<input type="file" name="option_video" accept="video/mp4,video/webm"><span>One MP4 or WebM · 50 MB max. Replaces this option’s video.</span></label>
    ${variant.demo?`<div><video controls playsinline preload="none" style="max-width:100%;max-height:150px" src="${esc(variant.demo)}"></video><label><input type="checkbox" name="remove_video"> Remove video</label></div>`:''}
    <button type="button" class="text-button danger-text" data-action="remove-variant">Remove option</button></div></fieldset>`
}

function safeHttps(value) {
  try { const url = new URL(value); return url.protocol === 'https:' ? url.href : '' } catch { return '' }
}

function orderDetail(order) {
  const paid = ['paid','for_pickup','completed'].includes(order.status)
  const pendingFee = order.fulfillment === 'delivery' && order.delivery_fee == null
  const total = order.subtotal - order.discount + Number(order.delivery_fee || 0)
  const due = order.status==='cancelled'?peso(0):pendingFee ? 'Pending quote' : peso(paid ? Math.max(0,total - order.paid_amount) : total)
  const isRequest = order.status === 'request_submitted'
  const canPay = ['awaiting_payment', 'cash_due_at_pickup'].includes(order.status)
  const canDispatch = order.status === 'paid'
  const canComplete = ['paid', 'for_pickup'].includes(order.status)
  const canExtend = ['awaiting_payment', 'cash_due_at_pickup'].includes(order.status)
  const method = {cash:'Cash upon pickup',maribank:'MariBank transfer',bank:'Bank transfer'}[order.payment_method]
  const schedule = order.requested_date + (order.requested_time ? ' · ' + order.requested_time : '')
  const msg = [
    '🧩PILI PLAY PH | ORDER CONFIRMATION',
    '',
    'Order No.: ' + order.order_code,
    'Customer Name: ' + order.customer_name.replace(/[\r\n]+/g,' '),
    'Order Date: ' + phDateTime(order.created_at),
    'Quantity: ' + order.lines.reduce((n,l)=>n+Number(l.quantity),0),
    'Item/s: '.trimEnd(), ...order.lines.map(line => {
      const variant = String(line.variant_name || '').trim()
      const option = variant && variant.toLowerCase() !== 'standard' ? ' · ' + variant : ''
      return (line.quantity + ' × ' + line.product_name + option).replace(/[\r\n]+/g, ' ')
    }),
    '',
    'Subtotal: ' + peso(order.subtotal),
    ...(order.discount > 0 ? ['Discount: −' + peso(order.discount)] : []),
    'Delivery Fee (if applicable): ' + (pendingFee ? 'To be confirmed' : peso(order.delivery_fee || 0)),
    'Total Amount Due: ' + due,
    '',
    'Payment Method: ' + method,
    'Payment Status: ' + (paid ? 'Paid' : order.status === 'cash_due_at_pickup' ? 'Due at pickup' : 'Awaiting payment'),
    'Pickup/Delivery Schedule: ' + (order.fulfillment === 'pickup' ? 'Pickup' : 'Delivery') + ' · ' + schedule,
    '',
    'Thank you for supporting our little business! 💛',
  ].join('\n')
  return `<div class="modal-backdrop" data-action="close-modal"><section class="editor-modal order-modal" role="dialog" aria-modal="true" aria-labelledby="order-title">
    <header><div><p class="eyebrow">${esc(order.refunded_at?'Refunded':statusLabel(order.status))}</p><h2 id="order-title">${esc(order.order_code)}</h2></div><button class="icon-button" data-action="close-modal">×</button></header>
    <div class="order-customer"><strong>${esc(order.customer_name)}</strong><a href="tel:${esc(order.phone)}">${esc(order.phone)}</a><p>${esc(order.fulfillment)} · ${esc(order.requested_date)} ${esc(order.requested_time)}</p>${order.delivery_address ? `<p>${esc(order.delivery_address)} ${esc(order.landmark)}</p>` : ''}${safeHttps(order.map_link) ? `<a href="${esc(safeHttps(order.map_link))}" target="_blank" rel="noopener noreferrer">Open map</a>` : ''}</div>
    <ul class="order-detail-lines">${order.lines.map((line) => `<li><span>${line.quantity} × ${esc(line.product_name)} · ${esc(line.variant_name)}</span><strong>${peso(line.quantity * line.unit_price)}</strong></li>`).join('')}</ul>
    <div class="seller-totals"><span>Subtotal <strong>${peso(order.subtotal)}</strong></span><span>Delivery fee <strong>${pendingFee ? 'Pending quote' : peso(order.delivery_fee || 0)}</strong></span><span>Discount <strong>${peso(order.discount)}</strong></span><span>Total due <strong>${due}</strong></span></div>
    ${!isRequest && order.status !== 'cancelled' ? `<section style="margin:16px 0">
      <strong>Order confirmation</strong>
      <div data-confirmation="${esc(order.id)}" style="white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;font:400 16px/1.45 system-ui;background:#edf5f3;padding:14px;border-radius:14px;margin:10px 0">${esc(msg)}</div>
      <button type="button" class="button small" data-action="copy-confirmation" data-id="${esc(order.id)}">Copy confirmation</button>
    </section>` : ''}
    ${isRequest ? `<form id="confirm-form" data-id="${esc(order.id)}" class="confirm-form"><label>Delivery fee (₱)${order.fulfillment === 'pickup' ? '<small>Pickup is ₱0.</small>' : ''}<input type="number" name="delivery_fee" min="0" step="1" ${order.fulfillment === 'pickup' ? 'value="0" readonly' : 'required'}></label><label>Discount (₱)<small>For a torn box, deduct ₱1–₱3 as agreed. Disclose missing parts separately before confirming.</small><input type="number" name="discount" min="0" max="${order.subtotal}" value="0" required></label><button class="button full">Confirm & reserve stock</button></form>` : ''}
    <div class="button-row wrap">
      ${canPay ? `<button class="button small" data-action="mark-paid" data-id="${esc(order.id)}">Mark paid</button>` : ''}
      ${canExtend ? `<button class="button small outline" data-action="extend-hold" data-id="${esc(order.id)}">Extend reservation</button>` : ''}
      ${canDispatch ? `<button class="button small" data-action="dispatch" data-id="${esc(order.id)}">Mark for pickup / dispatch</button>` : ''}
      ${canComplete ? `<button class="button small" data-action="complete-order" data-id="${esc(order.id)}">Mark completed</button>` : ''}
      ${order.refunded_at?`<p>Refunded ${peso(order.paid_amount)} · ${phDateTime(order.refunded_at)}<br>${esc(order.refund_reason)}${order.refund_restocked?' · Returned to stock':''}</p>`:
      order.paid_amount>0 && (paid||order.status==='cancelled')?`<details style="width:100%"><summary>Record full refund · ${peso(order.paid_amount)}</summary>
      <p>Return the money separately first. This only records the refund.</p>
      <label>Refund reason<input id="refund-reason" maxlength="300"></label>
      ${order.status==='completed'?'<label><input type="checkbox" style="width:auto" id="refund-stock"> All items are back and sellable. Restore stock.</label>':order.status==='cancelled'?'<p>Stock was already released.</p>':'<p>This releases reserved stock. Only proceed if the toys are with you.</p>'}
      <button type="button" class="button small outline" data-action="refund" data-id="${esc(order.id)}">Record money returned</button></details>`:
      order.status==='completed'?'':`<label style="width:100%">Cancellation reason
        <select id="cancel-reason" style="width:100%;padding:10px"><option value="">Choose a reason</option>${reasons.map(r=>`<option ${order.cancellation_reason===r?'selected':''}>${esc(r)}</option>`).join('')}</select></label>
        <button class="button small outline" data-action="cleanup" data-op="${order.status==='cancelled'?'Reason':'Cancel'}" data-id="${esc(order.id)}">${order.status==='cancelled'?'Save reason':'Cancel & release stock'}</button>${cleanupButtons(folder(order),order.id)}`}
    </div>
    ${order.note ? `<p class="order-note"><strong>Customer note:</strong> ${esc(order.note)}</p>` : ''}</section></div>`
}

function toast(message, success = false) {
  return `<p class="toast ${success ? 'success' : ''}" role="status">${esc(message)}</p>`
}

function modalError(message) {
  const modal = document.querySelector('.editor-modal')
  if (!modal) return
  modal.querySelector('.toast')?.remove()
  modal.insertAdjacentHTML('afterbegin', toast(message))
}

let challengeWidget, challengeToken = '', challengeScript
let requestKey = null, requestFingerprint = ''
function mountChallenge() {
  const target = document.querySelector('#order-challenge')
  if (!target || state.loading) return
  const status = document.querySelector('#challenge-status')
  if (!config.turnstileSiteKey) { status.textContent = 'Online order tracking is coming soon. Prepare your order message and send it to us in Messenger.'; return }
  challengeScript ||= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = resolve
    script.onerror = reject
    document.head.append(script)
  }).catch(error => { challengeScript = null; throw error })
  challengeScript.then(() => {
    if (!target.isConnected) return
    challengeWidget = window.turnstile.render(target, {
      sitekey: config.turnstileSiteKey, action: 'order',
      callback: token => { if (target.isConnected) { challengeToken = token; status.textContent = '' } },
      'expired-callback': () => { challengeToken = ''; status.textContent = 'Please verify again.' },
      'error-callback': () => { challengeToken = ''; status.textContent = 'Verification unavailable. Please try again.' },
    })
  }).catch(() => { if (target.isConnected) status.textContent = 'Verification unavailable. Refresh and try again.' })
}
function render() {
  queueMicrotask(samplePreview)
  if (challengeWidget !== undefined) { window.turnstile?.remove(challengeWidget); challengeWidget = undefined }
  challengeToken = ''
  if (state.page === 'home') app.innerHTML = homePage()
  else if (state.page === 'order') app.innerHTML = basketPage()
  else app.innerHTML = adminContent()
  mountChallenge()
}

function showModal(html) {
  document.body.insertAdjacentHTML('beforeend', html)
}

function downloadCsv(name, rows) {
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

function copyText(text) {
  return navigator.clipboard?.writeText(text) || Promise.reject(new Error('Clipboard access is unavailable. Select and copy the text instead.'))
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action], [data-admin-tab], [data-note]')
  if (!button) return
  const { action, id } = button.dataset
  if (button.matches('[data-note]')) {
    playNote(Number(button.dataset.note))
    return
  }
  if (button.dataset.adminTab) {
    state.adminTab = button.dataset.adminTab
    if (state.adminTab==='orders') state.folder='Pending'
    state.error = ''
    render()
    return
  }
  if (action === 'clear-filters') {
    state.category = 'all'; state.age = 'all'; state.budget = 'all'; state.search = ''; render()
  } else if (action === 'add') {
    const product = state.products.find((item) => item.id === button.dataset.product)
    const variant = product?.variants?.find((item) => item.id === state.selected[product.id])
    if (variant?.in_stock && product.status === 'in_stock') {
      const existing = state.cart.find((line) => line.id === variant.id)
      if (existing) existing.quantity = Math.min(20, existing.quantity + 1)
      else state.cart.push({ id: variant.id, quantity: 1, priceAtAdd: variant.price })
      saveCart(); render()
    }
  } else if (action === 'qty') {
    const line = state.cart.find((item) => item.id === id)
    try {
      if (line && Number(button.dataset.delta) > 0) {
        const allowed = await api.canRequestQuantity(id, line.quantity + 1)
        if (!allowed) throw new Error('That quantity is no longer available. The shop will confirm stock in Messenger.')
      }
      if (line) line.quantity += Number(button.dataset.delta)
      state.cart = state.cart.filter((item) => item.quantity > 0 && item.quantity <= 20)
      saveCart(); render()
    } catch (error) { state.error = error.message; render() }
  } else if (action === 'interest') {
    const product = state.products.find((item) => item.id === button.dataset.product)
    if (product) {
      window.open(config.messengerUrl, '_blank', 'noopener')
      try {
        await copyText(`Hi! I'm interested in ${product.name}. Could you let me know when it is available?`)
        button.textContent = 'Message copied — send it in Messenger'
      } catch {
        button.textContent = `Ask us about ${product.name} in Messenger`
      }
    }
  } else if (action === 'basket') go('order')
  else if (action === 'logout') {
    await api.signOut()
    state.admin = false; state.adminTab = 'dashboard'; render()
  } else if (action === 'refresh-admin') await loadAdmin()
  else if (action === 'new-product') showModal(productForm())
  else if (action === 'edit-product') {
    const product = state.adminProducts.find((item) => item.id === id)
    if (product) showModal(productForm(product))
  } else if (action === 'close-modal') {
    const modal = button.closest('.modal-backdrop')
    if (modal && (event.target === button || event.target === modal)) modal.remove()
  } else if (action === 'add-variant') {
    const rows = document.querySelector('.variant-rows')
    rows.insertAdjacentHTML('beforeend', variantEditor({ name: '', variant_code: '', price: '', detail: '', stock_on_hand: 0 }, { stock_on_hand: 0 }, rows.children.length))
  } else if (action === 'remove-variant') {
    if (document.querySelectorAll('.variant-row').length > 1) button.closest('.variant-row').remove()
  } else if (action === 'refund') {
    const order=state.orders.find(o=>o.id===id)
    const reason=document.querySelector('#refund-reason').value.trim()
    const restock=!!document.querySelector('#refund-stock')?.checked
    if(!reason)return alert('Enter a reason for this refund.')
    if(!confirm(`Have you already returned ${peso(order.paid_amount)} for ${order.order_code}? This records a full refund${restock?' and restores all items to stock':''}. It does not send money.`))return
    button.disabled=true
    try{
      await api.recordRefund(order,reason,restock)
      button.closest('.modal-backdrop').remove()
      state.folder='Refunded'
      await loadAdmin()
    }catch(err){button.disabled=false;modalError(err.message)}
  } else if (action === 'folder') {
    state.folder=id
    render()
  } else if (action === 'select-orders') {
    const boxes=[...document.querySelectorAll('[data-clean-id]')].slice(0,100)
    const check= !boxes.every(b=>b.checked)
    boxes.forEach(b=>{ b.checked=check })
  } else if (action === 'cleanup') {
    const op=button.dataset.op
    const ids=id?[id]:[...document.querySelectorAll('[data-clean-id]:checked')].map(b=>b.dataset.cleanId)
    if (!ids.length || ids.length>100) return alert('Select 1 to 100 orders first.')
    const reason=document.querySelector('#cancel-reason')?.value || null
    if (['Cancel','Reason'].includes(op) && !reason) return alert('Choose a cancellation reason first.')
    const codes=state.orders.filter(o=>ids.includes(o.id)).map(o=>o.order_code)
    const promptText={Delete:'Permanently delete? This cannot be undone.',Trash:'Move to Trash?',Cancel:'Cancel and release any reserved stock? This does not refund payments.',Restore:'Restore to Cancelled without reserving stock?',Archive:'Archive these orders?'}[op]
    if (promptText && !window.confirm(promptText+'\n'+ids.length+' order(s) · '+codes.slice(0,5).join(', ')+(ids.length>5?' …':''))) return
    button.disabled=true
    try {
      await api.cleanup(ids,op,reason)
      document.querySelector('.modal-backdrop')?.remove()
      state.folder=({Cancel:'Cancelled',Restore:'Cancelled',Archive:'Archived',Trash:'Trash'})[op] || state.folder
      await loadAdmin()
    } catch(error) { alert(error.message) } finally { button.disabled=false }
  } else if (action === 'order-detail') {
    const order = state.orders.find((item) => item.id === id)
    if (order) showModal(orderDetail(order))
  } else if (action === 'release-expired') {
    try {
      const count = await api.releaseExpired()
      await loadAdmin()
      state.error = `Released ${count} expired ${count === 1 ? 'hold' : 'holds'}.`
      render()
    } catch (error) { state.error = error.message; render() }
  } else if (action === 'extend-hold') {
    const answer = prompt('How many additional minutes? (Cash holds cannot extend past 8 PM.)', '30')
    if (answer !== null) {
      try {
        const minutes = Number(answer)
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('Enter a number of minutes from 1 to 1440.')
        await api.extendOrder(id, minutes)
        document.querySelector('.modal-backdrop')?.remove()
        await loadAdmin()
      } catch (error) { state.error = error.message; modalError(error.message) }
    }
  } else if (action === 'mark-paid' || action === 'dispatch' || action === 'complete-order') {
    const status = { 'mark-paid': 'paid', dispatch: 'for_pickup', 'complete-order': 'completed' }[action]
    try {
      await api.setOrderStatus(id, status)
      document.querySelector('.modal-backdrop')?.remove()
      await loadAdmin()
    } catch (error) { state.error = error.message; modalError(error.message) }
  } else if (action === 'copy-confirmation') {
    const text = document.querySelector(`[data-confirmation="${CSS.escape(id)}"]`)?.textContent
    if (text) {
      try { await copyText(text); button.textContent = 'Copied' } catch (error) { state.error = error.message; modalError(error.message) }
    }
  } else if (action === 'copy-request') {
    if (state.submitted) {
      try { await copyText(orderMessage(state.submitted)); button.textContent = 'Copied — send in Messenger' } catch (error) { state.error = error.message; render() }
    }
  } else if (action === 'export-orders') {
    downloadCsv('pili-play-orders.csv', [['Order', 'Customer', 'Phone', 'Status', 'Subtotal', 'Delivery fee', 'Discount', 'Created','Refund recorded','Refund amount'], ...state.orders.map((order) => [order.order_code, order.customer_name, order.phone, order.status, order.subtotal, order.delivery_fee, order.discount, order.created_at, order.refunded_at||'', order.refunded_at?order.paid_amount:0])])
  } else if (action === 'export-inventory') {
    const rows = [['Product', 'Product SKU', 'Option', 'Option SKU', 'Stock', 'Reserved', 'Cost (Peso)', 'Price']]
    state.adminProducts.forEach((product) => (product.product_variants || []).forEach((variant) => {
      const inventory = variant.inventory?.[0] || {}
      rows.push([product.name, product.product_codes?.[0]?.code, variant.name, variant.variant_codes?.[0]?.code, inventory.stock_on_hand, inventory.reserved, inventory.purchase_cost, variant.price])
    }))
    downloadCsv('pili-play-inventory.csv', rows)
  }
})

document.addEventListener('change', (event) => {
  const target = event.target
  if (target.matches('[data-filter]')) {
    if (target.dataset.filter === 'category') state.category = target.value
    if (target.dataset.filter === 'age') state.age = target.value
    if (target.dataset.filter === 'budget') state.budget = target.value
    if (target.dataset.filter === 'report-period') state.reportPeriod = target.value
    if (target.dataset.filter === 'report-batch') state.reportBatch = target.value
    render()
  } else if (target.matches('[data-option-for]')) {
    state.selected[target.dataset.optionFor] = target.value
    render()
  } else if (target.name === 'fulfillment') {
    const delivery = target.value === 'delivery'
    document.querySelector('.delivery-fields').hidden = !delivery
    const address = document.querySelector('[name="delivery_address"]')
    address.required = delivery
    if (delivery) {
      document.querySelector('[name="payment_method"][value="cash"]').checked = false
      document.querySelector('[name="payment_method"][value="maribank"]').checked = true
    }
  } else if (target.name === 'requested_date') {
    if (target.value !== today || document.querySelector('[name="fulfillment"]:checked')?.value !== 'pickup') {
      const cash = document.querySelector('[name="payment_method"][value="cash"]')
      if (cash.checked) {
        cash.checked = false
        document.querySelector('[name="payment_method"][value="maribank"]').checked = true
      }
    }
  } else if (target.name === 'photo_file' && target.files?.[0]) {
    const row = target.closest('.variant-row')
    row.dataset.photoFile = 'pending'
    row.querySelector('[data-photo-status]').textContent = `${target.files[0].name} selected; upload starts when you save.`
  }
})

document.addEventListener('input', (event) => {
  if(['variant_code','product_code'].includes(event.target.name)){
    const field=event.target.form.elements.category
    if(!field.value||field.value===field.dataset.auto) field.value=field.dataset.auto=suggested(event.target.value)
  }
  if (event.target.matches('[data-filter="search"]')) {
    state.search = event.target.value
    const position = event.target.selectionStart
    render()
    const search = document.querySelector('[data-filter="search"]')
    search?.focus()
    search?.setSelectionRange(position, position)
  } else if (event.target.name === 'name' && event.target.closest('#product-form')) {
    document.querySelector('[data-preview-name]').textContent = event.target.value || 'Your product name'
  } else if (event.target.name === 'description' && event.target.closest('#product-form')) {
    document.querySelector('[data-preview-desc]').textContent = event.target.value || 'Product description preview.'
  }
})

document.addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const data = new FormData(form)
  if(form.id==='preview-form')return savePreview(form)
  if (form.id === 'mfa-form') {
    const button = form.querySelector('[type=submit]')
    if (button.disabled) return
    button.disabled = true
    state.error = ''
    try {
      await api.verifyCode(data.get('code'), Number(data.get('factor') || 0))
      form.reset()
      form.replaceChildren()
      await loadAdmin()
    } catch (error) {
      if (!form.isConnected) return
      state.error = error.status === 429 ? 'Too many attempts. Wait a few minutes before trying again.' :
        api.mfaStep() ? 'Verification failed. Try the next code or sign in again.' : 'Please sign in again to verify your account.'
      render()
    }
    return
  }
  if (form.id === 'login-form') {
    const button = form.querySelector('button[type="submit"],button:not([type])')
    button.disabled = true
    try {
      await api.signIn(data.get('email'), data.get('password'))
      state.error = ''
      render()
      document.querySelector('#mfa-form input')?.focus({preventScroll:true})
    } catch (error) { state.error = error.message; render() }
  } else if (form.id === 'order-form') {
    if (state.loading) return
    const token = challengeToken
    for (const [key, value] of data.entries()) if (typeof value === 'string') state.orderDraft[key] = value
    if (config.turnstileSiteKey && !token) { document.querySelector('#challenge-status').textContent = 'Complete the verification before sending.'; return }
    state.loading = true; state.error = ''; render()
    try {
      const refreshed = await api.products()
      const current = new Map(refreshed.flatMap((product) => product.variants.map((variant) => [variant.id, { ...variant, product }])))
      const lines = state.cart.map((line) => ({ ...line, current: current.get(line.id) }))
      const changed = lines.some((line) => !line.current || !line.current.in_stock || line.current.price !== line.priceAtAdd)
      state.products = refreshed
      if (changed) throw new Error('Availability or price changed. Review your basket before sending the request.')
      if (data.get('payment_method') === 'cash' && (data.get('fulfillment') !== 'pickup' || data.get('requested_date') !== today)) throw new Error('Cash is available for same-day pickup only. Choose another payment method.')
      const order = {
        customer_name: data.get('customer_name'),
        phone: data.get('phone'),
        fulfillment: data.get('fulfillment'),
        requested_date: data.get('requested_date'),
        requested_time: data.get('requested_time'),
        delivery_address: data.get('delivery_address'),
        map_link: data.get('map_link'),
        landmark: data.get('landmark'),
        payment_method: data.get('payment_method'),
        note: data.get('note'),
        subtotal: basketTotal(),
        lines: lines.map((line) => ({ product_name: line.current.product.name, variant_name: line.current.name, unit_price: line.current.price, quantity: line.quantity })),
      }
      if (!config.turnstileSiteKey) {
        // Temporary guest handoff: no unauthenticated database write, no reservation.
        state.submitted = { ...order, manual: true }
        state.loading = false
        render()
        return
      }
      const fingerprint = JSON.stringify(order)
      if (fingerprint !== requestFingerprint) { requestFingerprint = fingerprint; requestKey = crypto.randomUUID() }
      const submitted = await api.submitOrder(order, lines.map((line) => ({ id: line.id, quantity: line.quantity })), token, requestKey)
      requestKey = null; requestFingerprint = ''
      state.submitted = { ...order, order_code: submitted.order_code }
      state.orderDraft = {}
      state.cart = []; saveCart()
    } catch (error) { state.error = error.message }
    state.loading = false
    render()
  } else if (form.id === 'product-form') {
    const submit=form.querySelector('[type=submit]')
    if(submit.disabled)return
    submit.disabled=true
    submit.textContent='Saving…'
    const id = form.dataset.id || undefined
    try {
      const variants = [...form.querySelectorAll('.variant-row')].map((row, index) => ({
        id: row.querySelector('[name="variant_id"]').value || undefined,
        name: row.querySelector('[name="variant_name"]').value.trim(),
        detail: row.querySelector('[name="detail"]').value.trim(),
        variant_code: row.querySelector('[name="variant_code"]').value.trim(),
        price: row.querySelector('[name="price"]').value,
        purchase_cost: row.querySelector('[name=purchase_cost]').value,
        original: row.querySelector('[name=stock_on_hand]').defaultValue,
        stock_on_hand: row.querySelector('[name="stock_on_hand"]').value,
        photo_url: row.querySelector('[name="photo_url"]').value,
        extra: [...row.querySelectorAll('[name=remove_extra]:not(:checked)')].map(input=>input.value),
        files: [...row.querySelector('[name=option_photos]').files],
        clip: row.querySelector('[name=option_video]').files[0],
        demo: row.querySelector('[name=remove_video]')?.checked ? '' : row.querySelector('video')?.getAttribute('src') || '',
        photo_file: row.querySelector('[name="photo_file"]').files[0],
        sort_order: index,
      }))
      const product = Object.fromEntries(['product_code', 'name', 'description', 'contents','skills','materials','badge','gallery','demo','category', 'batch', 'age_label', 'min_age_months', 'warnings', 'status'].map((key) => [key, data.get(key)]))
      product.featured=data.has('featured')
      if(product.featured && state.adminProducts.filter(p=>p.featured && p.id!==id).length>=5) throw new Error('Uncheck a featured product before adding another. You can feature up to five products.')
      product.product_code = product.product_code.trim()
      product.name = product.name.trim()
      product.min_age_months = product.min_age_months === '' ? null : Number(product.min_age_months)
      if (product.status === 'in_stock' && !confirm('Publish this product now? Check the photos, age guidance, warnings, prices and available stock first.')) return
      if (product.status === 'coming_soon' && !confirm('Publish this as an inquiry-only preview? Customers will not be able to add it to the basket.')) return
      for (const variant of variants) {
        if (variant.photo_file) variant.photo_url = await api.uploadPhoto(variant.photo_file)
        for (const file of variant.files) variant.extra.push(await api.uploadPhoto(file))
        if (!variant.photo_url && variant.extra.length) variant.photo_url = variant.extra.shift()
        variant.gallery = variant.extra.join('\n')
        if (variant.clip) variant.demo = await api.uploadPhoto(variant.clip,true)
        delete variant.files
        delete variant.extra
        delete variant.clip
        delete variant.photo_file
      }
      const gallery=product.gallery.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
      for(const file of data.getAll('gallery_files')) if(file.size) gallery.push(await api.uploadPhoto(file))
      product.gallery=[...new Set(gallery)].join('\n')
      const video=data.get('video_file')
      if(video.size) product.demo=await api.uploadPhoto(video,true)
      await api.saveProduct(product, variants, id)
      document.querySelector('.modal-backdrop')?.remove()
      state.notice = `${product.name} saved.`
      await loadAdmin()
    } catch (error) { state.error = error.message; modalError(error.message) }
    finally {submit.disabled=false;submit.textContent='Save product'}
  } else if (form.id === 'confirm-form') {
    try {
      const fee = data.get('delivery_fee') === '' ? null : Number(data.get('delivery_fee'))
      await api.confirmOrder(form.dataset.id, fee, Number(data.get('discount')))
      document.querySelector('.modal-backdrop')?.remove()
      await loadAdmin()
    } catch (error) { state.error = error.message; modalError(error.message) }
  } else if (form.id === 'expense-form') {
    try {
      await api.addExpense({ description: data.get('description'), amount: Number(data.get('amount')), category: data.get('category') })
      await loadAdmin()
      state.adminTab = 'reports'; render()
    } catch (error) { state.error = error.message; render() }
  }
})

for (const event of ['pointerdown', 'keydown']) addEventListener(event, () => {
  if (state.page === 'admin' && state.admin) api.touchSession()
})
setInterval(() => { if (api.currentSession()) api.checkIdle() }, 15_000)
addEventListener('visibilitychange', () => {
  if (!document.hidden && api.currentSession() && api.checkIdle() && state.page === 'admin') void loadAdmin()
})
addEventListener('hashchange', route)
addEventListener('keydown', (event) => {
  if (state.page !== 'home' || !/^[1-8]$/.test(event.key)) return
  if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable="true"]')) return
  playNote(Number(event.key) - 1)
})
const defaultPreview={visible:true,label:'Batch 2 · January 2027',heading:'Something new is coming!',intro:'Prices and availability will be announced on arrival.',items:['Baby Vision Cards','Rainbow Spinning Stacker','Talking Flash Cards','Busy Books','208-Piece Art Sets','Solar System Painting Kit','8-in-1 Wooden Learning Set'].map(name=>({name,visible:true,photo:''}))}
function previewRow(item){
 return `<fieldset class="variant-row">
 <label>Toy name<input required name="toy" value="${esc(item.name)}"></label>
 <label><input type="checkbox" name="show" ${item.visible?'checked':''}> Show this toy</label>
 <img alt="" width="125" ${item.photo?`src="${esc(item.photo)}"`:'hidden'}>
 <input type="hidden" name="photo" value="${esc(item.photo)}">
 <label>Choose photo<input type="file" name="picture" accept="image/jpeg,image/png,image/webp,image/avif"></label>
 <div class="button-row">${['Up','Down','Clear photo','Remove toy'].map(x=>`<button type="button" class="button small outline" data-move="${x}">${x}</button>`).join('')}</div></fieldset>`
}
function previewEditor(){
 const p=state.preview
 if(!p)return '<p>Could not load the preview. Refresh to retry.</p>'
 return `<h1>Batch preview</h1><form class="admin-panel" id="preview-form">
 <label><input name="visible" type="checkbox" ${p.visible?'checked':''}> Show on homepage</label>
 <label>Batch & arrival month<input name="label" required value="${esc(p.label)}"></label>
 <label>Heading<input name="heading" required value="${esc(p.heading)}"></label>
 <label>Description<textarea name="intro">${esc(p.intro)}</textarea></label>
 <p>Photos are public once uploaded. Hidden cards stay off the storefront.</p>
 <div id="preview-rows">${p.items.map(previewRow).join('')}</div>
 <button class="button outline" type="button" data-move="Add">Add toy</button>
 <h2>Customer preview</h2><div id="sample"></div>
 <button class="button" type="submit">Save preview</button><p role="status"></p></form>`
}
function samplePreview(){
 const form=document.querySelector('#preview-form')
 if(!form)return
 const out=form.querySelector('#sample'), f=form.elements
 out.textContent=''
 if(!f.visible.checked){out.textContent='Section hidden';return}
 for(const k of ['label','heading','intro']){
  const line=document.createElement(k==='heading'?'h3':'p')
  line.textContent=f[k].value
  out.append(line)
 }
 for(const row of form.querySelectorAll('fieldset')){
  const e=row.elements
  if(!e.show.checked)continue
  const tile=document.createElement('article')
  tile.append(row.querySelector('img').cloneNode(),e.toy.value,' · I’m interested →')
  out.append(tile)
 }
}
document.addEventListener('input',event=>{
 if(!event.target.closest('#preview-form'))return
 if(event.target.name==='picture'){
  const img=event.target.closest('fieldset').querySelector('img')
  if(img.src.startsWith('blob:'))URL.revokeObjectURL(img.src)
  img.src=event.target.files.length?URL.createObjectURL(event.target.files[0]):event.target.closest('fieldset').elements.photo.value
  img.hidden=!img.getAttribute('src')
 }
 samplePreview()
})
document.addEventListener('click',event=>{
 const move=event.target.dataset.move
 if(!move)return
 const row=event.target.closest('fieldset')
 if(move==='Add')document.querySelector('#preview-rows').insertAdjacentHTML('beforeend',previewRow({name:'',visible:true}))
 if(move==='Up')row.previousElementSibling?.before(row)
 if(move==='Down')row.nextElementSibling?.after(row)
 if(move==='Remove toy'&&confirm('Remove this card when you save?'))row.remove()
 if(move==='Clear photo'){
  row.elements.picture.value=''
  row.elements.photo.value=''
  row.querySelector('img').hidden=true
 }
 samplePreview()
})
async function savePreview(form){
 const status=form.querySelector('[role=status]'), submit=form.querySelector('[type=submit]')
 if(submit.disabled)return
 submit.disabled=true
 status.textContent='Saving…'
 try{
  const f=form.elements,items=[]
  for(const row of form.querySelectorAll('fieldset')){
   const e=row.elements,file=e.picture.files[0]
   items.push({name:e.toy.value.trim(),visible:e.show.checked,photo:file?await api.uploadPhoto(file):e.photo.value})
  }
  const content={visible:f.visible.checked,label:f.label.value,heading:f.heading.value,intro:f.intro.value,items}
  await api.savePreview(content)
  state.preview=content
  form.querySelectorAll('fieldset').forEach((r,i)=>{r.elements.photo.value=items[i].photo;r.elements.picture.value=''})
  status.textContent='Preview saved.'
 }catch(err){status.textContent=err.message}finally{submit.disabled=false}
}
route()
