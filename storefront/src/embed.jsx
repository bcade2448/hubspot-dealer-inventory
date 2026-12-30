import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import { AppRoutes } from './App.jsx'

// HubSpot embed entry: HashRouter so routing works at any page path (the widget
// mounts into #inventory-root on a HubL page; production detail pages are HubL).
const el = document.getElementById('inventory-root') || document.getElementById('root')
createRoot(el).render(
  <StrictMode>
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  </StrictMode>,
)
