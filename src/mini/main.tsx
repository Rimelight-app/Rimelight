import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/inter'
import '@/themes.css'
import '@/index.css'
import '@/liquid.css'
import './mini.css'

import { Mini } from './mini'
import { listen } from './state'

listen()
createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Mini />
  </StrictMode>,
)
