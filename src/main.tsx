import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// フォントは同梱する（BIZ UDPゴシック。敵の名前と HP の書体は index.css）
import '@fontsource/biz-udpgothic/400.css'
import '@fontsource/biz-udpgothic/700.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
