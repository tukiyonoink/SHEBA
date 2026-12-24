import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// フォントは同梱する（M PLUS 1 と しっぽり明朝 B1。どちらも SIL OFL）
import '@fontsource-variable/m-plus-1/index.css'
import '@fontsource/shippori-mincho-b1/700.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
