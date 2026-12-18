import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { setUnauthorizedHandler } from '#/lib/http-client'
import { isNativePlatform } from '#/lib/nearby/native-bridge'
import { registerPwa } from '#/lib/pwa'
import { queryClient } from '#/lib/query-client'
import { expireSession } from '#/stores/actions'
import { getRouter } from './router'

// Native Capacitor apps open directly into /app (which redirects to /login if signed out), never the web landing page.
if (isNativePlatform() && window.location.pathname === '/') {
  window.history.replaceState(null, '', '/app')
}

const router = getRouter()

setUnauthorizedHandler(expireSession)
if (!isNativePlatform()) registerPwa()

const rootElement = document.getElementById('app')!

if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}
