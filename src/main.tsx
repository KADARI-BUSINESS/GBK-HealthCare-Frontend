import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import PortalRouter from './PortalRouter.tsx'
import './WorkspaceSystem.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PortalRouter />
  </StrictMode>,
)
