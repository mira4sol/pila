import { Icon } from '#/components/ui/icon'
import { PulseDot } from '#/components/ui/spinner'
import { cn } from '#/lib/cn'
import { timeAgo } from '#/lib/format'
import { useNow } from '#/stores/clock-store'
import type { Transaction } from '#/types/wallet'

type StepState = 'done' | 'now' | 'failed' | 'todo'

const stepState = (tx: Transaction, index: number): StepState => {
  if (tx.status === 'success' || index < tx.stage) return 'done'
  if (index === tx.stage) return tx.status === 'failed' ? 'failed' : 'now'
  return 'todo'
}

const DOT_CLASSES: Record<StepState, string> = {
  done: 'border-ac bg-ac text-aci',
  now: "border-ac bg-s1 after:size-2 after:animate-pulse-ac after:rounded-full after:bg-ac after:content-['']",
  failed: 'border-rd bg-rd text-white',
  todo: 'border-ln2 bg-s1',
}

/** Vertical stage timeline (`.steps`); hidden for single-stage transactions. */
export const TxSteps = ({ tx }: { readonly tx: Transaction }) => {
  if (tx.stages.length < 2) return null
  return (
    <ol className="mx-0 mt-[22px] mb-0 list-none rounded-2xl border border-ln px-4 pt-4 pb-0.5 text-left">
      {tx.stages.map((label, i) => {
        const state = stepState(tx, i)
        return (
          <li
            key={label}
            className={cn(
              "relative grid grid-cols-[24px_minmax(0,1fr)] gap-3 pb-4 before:absolute before:top-[26px] before:bottom-0.5 before:left-[11px] before:w-0.5 before:content-[''] last:before:hidden",
              state === 'done' ? 'before:bg-ac' : 'before:bg-ln2',
            )}
          >
            <span
              className={cn(
                'grid size-6 place-items-center rounded-full border-2',
                DOT_CLASSES[state],
              )}
            >
              {state === 'done' ? (
                <Icon name="check" className="size-3" strokeWidth={3.2} />
              ) : null}
              {state === 'failed' ? (
                <Icon name="x" className="size-3" strokeWidth={3.2} />
              ) : null}
            </span>
            <span>
              <b className="block text-[14px] leading-6 font-semibold">
                {label}
              </b>
              {state === 'now' ? (
                <small className="block text-[13px] text-mu">In progress</small>
              ) : null}
              {state === 'failed' ? (
                <small className="block text-[13px] text-mu">
                  This step failed. No money was lost.
                </small>
              ) : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** "Checking status · 3s ago" line under a pending transaction. */
export const CheckingStatus = ({ tx }: { readonly tx: Transaction }) => {
  const now = useNow()
  return (
    <div className="mt-3.5 flex items-center justify-center gap-2.5 text-[13px] text-mu">
      <PulseDot size="sm" />
      Checking status · <span>{timeAgo(tx.checkedAt, now)}</span>
    </div>
  )
}
