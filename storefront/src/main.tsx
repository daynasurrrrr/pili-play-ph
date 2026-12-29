import '@fontsource-variable/gabarito'
import '@fontsource-variable/figtree'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { BasketProvider, savedCount } from './lib/basket'
import { loadCatalog } from './lib/catalog'
import './styles.css'

const root = document.getElementById('root')!
const app = (
  <StrictMode>
    <BasketProvider>
      <App />
    </BasketProvider>
  </StrictMode>
)

const toAdmin = () => { if (/^#\/?admin(?:\/|$)/.test(location.hash)) { location.replace('./admin.html#/admin'); return true } return false }
addEventListener('hashchange', toAdmin)
if (toAdmin()) { /* existing owner dashboard */ }
else {
  void loadCatalog().then(() => {
    if (savedCount() > 0) document.documentElement.classList.add('calm')
    createRoot(root).render(app)
    requestAnimationFrame(() => document.documentElement.classList.remove('wait'))
  })
}
