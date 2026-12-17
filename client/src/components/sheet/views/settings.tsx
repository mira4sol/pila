import { useNavigate } from '@tanstack/react-router'
import { Button, ButtonStack } from '#/components/ui/button'
import { PANEL_CLASS } from '#/components/ui/card'
import { Icon } from '#/components/ui/icon'
import { Pill } from '#/components/ui/pill'
import { Spinner } from '#/components/ui/spinner'
import { Switch } from '#/components/ui/switch'
import { AccountSummary } from '#/components/wallet/account-summary'
import { useCurrentUser } from '#/hooks/use-current-user'
import { cn } from '#/lib/cn'
import { verifyIdentity } from '#/stores/actions'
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

export const SettingsView = () => {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const kycBusy = useUserStore((s) => s.kycBusy)
  const showMobileRateCard = useWalletStore((s) => s.showMobileRateCard)
  const setShowMobileRateCard = useWalletStore((s) => s.setShowMobileRateCard)
  const openModal = useUiStore((s) => s.openModal)
  const closeSheet = useUiStore((s) => s.closeSheet)
  const kycVerified = user?.kycStatus === 'verified'
  return (
    <>
      <AccountSummary className="p-4" />
      {user ? <IdentityStatus verified={kycVerified} /> : null}
      <div className="mt-3.5 dt:hidden">
        <Switch
          id="show-mobile-rate-card"
          title="Live rate card"
          description="Show the live USD/NGN rate card on Home."
          checked={showMobileRateCard}
          onChange={setShowMobileRateCard}
        />
      </div>
      {!user || kycVerified ? null : (
        <ButtonStack>
          <Button
            wide
            disabled={kycBusy}
            aria-busy={kycBusy || undefined}
            onClick={() => void verifyIdentity()}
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
      {user?.isAdmin ? (
        <ButtonStack>
          <Button
            variant="secondary"
            wide
            onClick={() => {
              closeSheet()
              void navigate({ to: '/admin' })
            }}
          >
            <Icon name="shield" />
            Open Admin Dashboard
          </Button>
        </ButtonStack>
      ) : null}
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
    </>
  )
}
