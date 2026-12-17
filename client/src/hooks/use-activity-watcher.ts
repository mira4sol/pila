import { useEffect, useRef } from 'react'
import { useActivity } from '#/hooks/use-activity'
import { refreshMoney } from '#/lib/queries'
import { isLive } from '#/lib/transactions'
import { onTransactionAppeared, onTransactionSettled } from '#/stores/actions'
import type { TxStatus } from '#/types/wallet'

/**
 * Watches the polled activity list. When a payment settles, fails or an
 * invoice expires, the sheet and a toast follow; when money arrives or
 * leaves, balances are refreshed.
 */
export const useActivityWatcher = (): void => {
  const { txs, isLoading } = useActivity()
  const previous = useRef<ReadonlyMap<string, TxStatus> | null>(null)

  useEffect(() => {
    if (isLoading) return
    const before = previous.current
    previous.current = new Map(txs.map((tx) => [tx.id, tx.status]))
    if (!before) return

    let moneyMoved = false
    for (const tx of txs) {
      const was = before.get(tx.id)
      if (was === undefined) {
        // Something new that already settled, e.g. a transfer from another user.
        if (tx.status === 'success') moneyMoved = true
        else onTransactionAppeared(tx)
        continue
      }
      if (was === tx.status || isLive(tx)) continue
      if (was !== 'pending' && was !== 'open') continue
      if (tx.status !== 'expired') moneyMoved = true
      onTransactionSettled(tx)
    }
    if (moneyMoved) void refreshMoney()
  }, [txs, isLoading])
}
