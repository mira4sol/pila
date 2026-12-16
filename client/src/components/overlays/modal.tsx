import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Button, ButtonStack } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { IconButton } from '#/components/ui/icon-button'
import { assetAmount } from '#/lib/assets'
import { cn } from '#/lib/cn'
import { APP_ORIGIN } from '#/lib/constants'
import { confirmLogout, copyWithToast } from '#/stores/actions'
import { useUiStore } from '#/stores/ui-store'
import type { ModalContent } from '#/stores/ui-store'

const ModalHeader = ({
  title,
  onClose,
}: {
  readonly title: string
  readonly onClose: () => void
}) => (
  <div className="mb-1.5 flex items-center justify-between">
    <h2 id="modal-title" className="text-[19px]">
      {title}
    </h2>
    <IconButton icon="x" label="Close" onClick={onClose} />
  </div>
)

type BodyProps = { readonly onClose: () => void }

const LogoutBody = ({ onClose }: BodyProps) => (
  <>
    <ModalHeader title="Log out of Pila?" onClose={onClose} />
    <p className="text-mu">You will need to log in again to see your wallet.</p>
    <ButtonStack>
      <Button variant="danger" wide onClick={confirmLogout}>
        Log out
      </Button>
      <Button variant="secondary" wide onClick={onClose}>
        Cancel
      </Button>
    </ButtonStack>
  </>
)

const ShareBody = ({
  content,
  onClose,
}: BodyProps & {
  readonly content: Extract<ModalContent, { kind: 'share' }>
}) => {
  const url = `${APP_ORIGIN}/payment/${content.sessionId}`
  return (
    <>
      <ModalHeader title="Payment link" onClose={onClose} />
      <p className="text-mu">
        Anyone with this link can pay{' '}
        {content.amount != null
          ? assetAmount(content.amount, content.asset)
          : `you in ${content.asset}`}{' '}
        from any Fiber wallet.
      </p>
      <div className="mx-0 mt-4 mb-1 rounded-[14px] border border-ln bg-s2 px-4 py-3.5 font-mono text-[14px] leading-normal break-all">
        {APP_ORIGIN}/payment/
        <span className="text-ac">{content.sessionId}</span>
      </div>
      <ButtonStack>
        <Button wide onClick={() => void copyWithToast(url)}>
          <Icon name="copy" />
          Copy link
        </Button>
        <Button variant="ghost" wide onClick={onClose}>
          Done
        </Button>
      </ButtonStack>
    </>
  )
}

const modalBody = (content: ModalContent, onClose: () => void): ReactNode =>
  content.kind === 'logout' ? (
    <LogoutBody onClose={onClose} />
  ) : (
    <ShareBody content={content} onClose={onClose} />
  )

/** Centered confirmation dialog (`.md`). */
export const Modal = () => {
  const { open, content } = useUiStore((s) => s.modal)
  const closeModal = useUiStore((s) => s.closeModal)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      document
        .querySelector<HTMLElement>('[data-share]')
        ?.focus({ preventScroll: true })
      return
    }
    const id = setTimeout(
      () =>
        panel.current?.querySelector('button')?.focus({ preventScroll: true }),
      60,
    )
    return () => clearTimeout(id)
  }, [open, content])

  return (
    <div
      onClick={(e) => e.target === e.currentTarget && closeModal()}
      className={cn(
        'fixed inset-0 z-70 grid place-items-center bg-[rgba(0,0,0,.65)] p-5 [transition:opacity_.2s]',
        open
          ? 'pointer-events-auto opacity-100'
          : 'pointer-events-none opacity-0',
      )}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={cn(
          'w-[min(420px,100%)] rounded-3xl border border-ln2 bg-s1 px-5 pt-5 pb-[22px] [transition:transform_.2s]',
          open ? '[transform:none]' : '[transform:scale(.96)]',
        )}
      >
        {content ? modalBody(content, closeModal) : null}
      </div>
    </div>
  )
}
