import './styles.css'
import './ui'
import './settings/DataSection'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { connectStore } from './store'

connectStore().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
)
