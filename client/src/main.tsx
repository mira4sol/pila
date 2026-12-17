import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { setUnauthorizedHandler } from '#/lib/http-client'
import { registerPwa } from '#/lib/pwa'
import { queryClient } from '#/lib/query-client'
import { expireSession } from '#/stores/actions'
import { getRouter } from './router'

const router = getRouter()

setUnauthorizedHandler(expireSession)
registerPwa()

const rootElement = document.getElementById('app')!

if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}
