import { SheetFooter } from '#/components/ui/sheet-footer'
import { continueFromDestination, isDestinationReady } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import { useWalletStore } from '#/stores/wallet-store'

/** "Continue" for any withdraw destination view; enabled once it is valid. */
export const ContinueFooter = () => {
  const withdraw = useFlowStore((s) => s.withdraw)
  const recipients = useWalletStore((s) => s.recipients)
  return (
    <SheetFooter
      onClick={continueFromDestination}
      disabled={!isDestinationReady(withdraw, recipients)}
    >
      Continue
    </SheetFooter>
  )
}
