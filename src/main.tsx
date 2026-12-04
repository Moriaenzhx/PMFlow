import { createRoot } from 'react-dom/client'
import App from './App'
import { systemPlatform } from './platform'
import './theme.css'
import './style.css'
import './choice.css'
import './work.css'
import './studio/layout.css'
import './studio/doc.css'
import './models.css'

document.documentElement.dataset.platform = systemPlatform()
document.documentElement.toggleAttribute('data-window-overlay', window.pmflow?.platform === 'win32')
createRoot(document.getElementById('root')!).render(<App />)
