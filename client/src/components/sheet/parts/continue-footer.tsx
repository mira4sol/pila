import { SheetFooter } from '#/components/ui/sheet-footer'
import { useRecipients } from '#/hooks/use-recipients'
import { continueFromDestination, isDestinationReady } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'

/** "Continue" for any withdraw destination view; enabled once it is valid. */
export const ContinueFooter = () => {
  const withdraw = useFlowStore((s) => s.withdraw)
  const { recipients } = useRecipients()
  return (
    <SheetFooter
      onClick={continueFromDestination}
      disabled={!isDestinationReady(withdraw, recipients)}
    >
      Continue
    </SheetFooter>
  )
}
