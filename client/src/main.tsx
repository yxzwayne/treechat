import React from 'react'
import { createRoot } from 'react-dom/client'

import App from './App'
import './index.css'
import { applyInitialTheme } from './lib/theme'

applyInitialTheme()

const el = document.getElementById('root')!
createRoot(el).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
