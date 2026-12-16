import { useRef } from 'react'
import type { RefObject } from 'react'
import { Button, ButtonStack } from '#/components/ui/button'
import { PANEL_CLASS } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { Pill } from '#/components/ui/pill'
import { Spinner } from '#/components/ui/spinner'
import { Switch } from '#/components/ui/switch'
import { Lead } from '#/components/ui/typography'
import { AccountSummary } from '#/components/wallet/account-summary'
import { cn } from '#/lib/cn'
import {
  expireOpenInvoices,
  resetDemo,
  setDemoFailNext,
  setDemoKyc,
  showEmptyWallet,
  verifyIdentity,
} from '#/stores/actions'
import { useUiStore } from '#/stores/ui-store'
import { useUserStore } from '#/stores/user-store'
import { useWalletStore } from '#/stores/wallet-store'

const IdentityStatus = ({ verified }: { readonly verified: boolean }) => (
  <div
    className={cn(PANEL_CLASS, 'mt-2.5 flex items-center gap-3 px-4 py-3.5')}
  >
    <span
      className={cn(
        'grid size-[38px] flex-none place-items-center rounded-full',
        verified ? 'bg-gns text-gn' : 'bg-rds text-rd',
      )}
    >
      <Icon name="shield" />
    </span>
    <span className="min-w-0 flex-1">
      <b className="block font-semibold">Identity check (KYC)</b>
      <small className="block text-[13px] text-mu">
        {verified
          ? 'Your ID has been checked.'
          : 'We have not checked your ID yet.'}
      </small>
    </span>
    {verified ? (
      <Pill tone="success">Verified</Pill>
    ) : (
      <Pill tone="danger">Not verified</Pill>
    )}
  </div>
)

const DemoTools = ({
  detailsRef,
}: {
  readonly detailsRef: RefObject<HTMLDetailsElement | null>
}) => {
  const demoOpen = useUserStore((s) => s.demoOpen)
  const kycVerified = useUserStore((s) => s.kycVerified)
  const failNext = useWalletStore((s) => s.failNext)
  return (
    <details
      ref={detailsRef}
      open={demoOpen}
      className="group mt-6 border-t border-ln pt-3.5"
    >
      <summary className="marker-none flex cursor-pointer items-center justify-between px-0.5 py-1 text-[14px] font-semibold text-mu after:text-[18px] after:content-['+'] group-open:mb-1.5 group-open:after:content-['−']">
        Demo tools
      </summary>
      <Lead>These only change this demo.</Lead>
      <Switch
        id="kycsw"
        title="Identity verified"
        description="Turn off to see the not-verified state."
        checked={kycVerified}
        onChange={setDemoKyc}
      />
      <Switch
        id="failnx"
        title="Make the next transaction fail"
        description="See how a failed deposit or withdrawal looks."
        checked={failNext}
        onChange={setDemoFailNext}
      />
      <ButtonStack>
        <Button variant="secondary" wide onClick={expireOpenInvoices}>
          Expire open invoices now
        </Button>
        <Button variant="secondary" wide onClick={showEmptyWallet}>
          Show an empty wallet
        </Button>
        <Button variant="secondary" wide onClick={resetDemo}>
          Reset sample data
        </Button>
      </ButtonStack>
    </details>
  )
}

export const SettingsView = () => {
  const kycVerified = useUserStore((s) => s.kycVerified)
  const kycBusy = useUserStore((s) => s.kycBusy)
  const openModal = useUiStore((s) => s.openModal)
  const detailsRef = useRef<HTMLDetailsElement>(null)
  return (
    <>
      <AccountSummary className="p-4" />
      <IdentityStatus verified={kycVerified} />
      {kycVerified ? null : (
        <ButtonStack>
          <Button
            wide
            disabled={kycBusy}
            aria-busy={kycBusy || undefined}
            onClick={() => verifyIdentity(Boolean(detailsRef.current?.open))}
          >
            {kycBusy ? (
              <>
                <Spinner size="sm" />
                Checking your ID…
              </>
            ) : (
              'Verify my identity'
            )}
          </Button>
        </ButtonStack>
      )}
      <ButtonStack>
        <Button
          variant="danger"
          wide
          onClick={() => openModal({ kind: 'logout' })}
        >
          <Icon name="out" />
          Log out
        </Button>
      </ButtonStack>
      <DemoTools detailsRef={detailsRef} />
    </>
  )
}
