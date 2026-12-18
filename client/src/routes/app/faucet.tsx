import { createFileRoute } from '@tanstack/react-router'
import { FaucetPage } from '#/components/faucet/faucet-page'

export const Route = createFileRoute('/app/faucet')({
  component: FaucetPage,
})
