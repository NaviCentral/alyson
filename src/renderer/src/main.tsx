import './styles.css'
import './ui'
import './settings/builtin'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { connectStore } from './store'
import './settings/DataSection'

connectStore().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
)
