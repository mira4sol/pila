import { isValidEmail } from '#/lib/validation'
import { ContinueFooter } from '#/components/sheet/parts/continue-footer'
import { ParsedInvoicePanel } from '#/components/sheet/parts/parsed-invoice'
import { LinkButton } from '#/components/ui/button'
import { Field, TextArea, TextInput } from '#/components/ui/field'
import { Icon } from '#/components/ui/icon'
import {
  DESTINATION_ERRORS,
  isValidAddress,
  looksLikeInvoice,
} from '#/lib/withdraw'
import { applySampleAddress, applySampleInvoice } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import { useUiStore } from '#/stores/ui-store'

export const WithdrawUserView = () => {
  const email = useFlowStore((s) => s.withdraw.email)
  const error = useFlowStore((s) => s.withdraw.errors.email)
  const editDestination = useFlowStore((s) => s.editDestination)
  const setFieldError = useFlowStore((s) => s.setFieldError)
  return (
    <>
      <Field
        id="em"
        label="Their email"
        error={error}
        hint="The money lands in their Pila wallet right away."
      >
        <TextInput
          id="em"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="name@example.com"
          invalid={Boolean(error)}
          value={email}
          onChange={(e) => editDestination('email', e.currentTarget.value)}
          onBlur={(e) => {
            const value = e.currentTarget.value
            if (value.trim() && !isValidEmail(value))
              setFieldError('email', DESTINATION_ERRORS.user)
          }}
        />
      </Field>
      <ContinueFooter />
    </>
  )
}

export const WithdrawInvoiceView = () => {
  const invoice = useFlowStore((s) => s.withdraw.invoice)
  const error = useFlowStore((s) => s.withdraw.errors.invoice)
  const setInvoiceInput = useFlowStore((s) => s.setInvoiceInput)
  const setFieldError = useFlowStore((s) => s.setFieldError)
  const openScanner = useUiStore((s) => s.setScannerOpen)
  return (
    <>
      <Field
        id="inv"
        label="Fiber invoice"
        error={error}
        hint="Paste the invoice or scan its QR code. We read the amount and token from it."
      >
        <div className="relative">
          <TextArea
            id="inv"
            withAction
            spellCheck={false}
            autoComplete="off"
            placeholder="fibb1…"
            invalid={Boolean(error)}
            value={invoice}
            onChange={(e) => setInvoiceInput(e.currentTarget.value)}
            onBlur={(e) => {
              const value = e.currentTarget.value.trim()
              if (value && !looksLikeInvoice(value))
                setFieldError('invoice', DESTINATION_ERRORS.inv)
            }}
          />
          <button
            type="button"
            aria-label="Scan a QR code"
            data-scan-trigger
            onClick={() => openScanner(true)}
            className="absolute top-2.5 right-2.5 grid size-11 cursor-pointer place-items-center rounded-[13px] bg-acs text-ac [transition:background_.15s,color_.15s] hover:bg-ac hover:text-aci"
          >
            <Icon name="scan" />
          </button>
        </div>
      </Field>
      <LinkButton className="mt-1" onClick={applySampleInvoice}>
        Use a sample invoice
      </LinkButton>
      <div aria-live="polite">
        <ParsedInvoicePanel />
      </div>
      <ContinueFooter />
    </>
  )
}

export const WithdrawAddressView = () => {
  const address = useFlowStore((s) => s.withdraw.address)
  const error = useFlowStore((s) => s.withdraw.errors.address)
  const editDestination = useFlowStore((s) => s.editDestination)
  const setFieldError = useFlowStore((s) => s.setFieldError)
  return (
    <>
      <Field
        id="addr"
        label="CKB Layer 1 address"
        error={error}
        hint="Double-check the address. Sends on chain cannot be reversed."
      >
        <TextArea
          id="addr"
          spellCheck={false}
          autoComplete="off"
          placeholder="ckb1…"
          style={{ minHeight: 96 }}
          invalid={Boolean(error)}
          value={address}
          onChange={(e) => editDestination('address', e.currentTarget.value)}
          onBlur={(e) => {
            const value = e.currentTarget.value
            if (value.trim() && !isValidAddress(value))
              setFieldError('address', DESTINATION_ERRORS.l1)
          }}
        />
      </Field>
      <LinkButton className="mt-1" onClick={applySampleAddress}>
        Use a sample address
      </LinkButton>
      <ContinueFooter />
    </>
  )
}
