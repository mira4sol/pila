import { Outlet, createRootRoute } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { Toast } from '#/components/overlays/toast'
import { useRegisterNavigate } from '#/hooks/use-app-effects'

import '../styles.css'

const RootComponent = () => {
  useRegisterNavigate()
  return (
    <>
      <Outlet />
      <Toast />
      {import.meta.env.DEV ? (
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'TanStack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
      ) : null}
    </>
  )
}

export const Route = createRootRoute({
  component: RootComponent,
})
