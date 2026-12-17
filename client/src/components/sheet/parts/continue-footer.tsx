import { SheetFooter } from '#/components/ui/sheet-footer'
import { useRecipients } from '#/hooks/use-recipients'
import { continueFromDestination, isDestinationReady } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'

/** "Continue" for any withdraw destination view; enabled once it is valid. */
export const ContinueFooter = ({
  busy = false,
  busyLabel,
}: {
  /** An async check is running (e.g. the server validating a CKB address). */
  readonly busy?: boolean
  readonly busyLabel?: string
}) => {
  const withdraw = useFlowStore((s) => s.withdraw)
  const { recipients } = useRecipients()
  return (
    <SheetFooter
      onClick={continueFromDestination}
      disabled={!isDestinationReady(withdraw, recipients)}
      busy={busy}
      busyLabel={busyLabel}
    >
      Continue
    </SheetFooter>
  )
}
