import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import PortalRouter from './PortalRouter.tsx'
import { AppDialogProvider } from './components/common/AppDialogProvider.tsx'
import './WorkspaceSystem.css'
import './ResponsiveRefinement.css'
import './PopupSystem.css'
import './GlobalAppearance01D2.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppDialogProvider>
      <PortalRouter />
    </AppDialogProvider>
  </StrictMode>,
)
