import { useEffect, useRef, useState } from 'react'
import { Field, Select, TextInput } from '#/components/ui/field'
import { Icon } from '#/components/ui/icon'
import { Segmented } from '#/components/ui/segmented'
import { SheetFooter } from '#/components/ui/sheet-footer'
import { Hint, Label } from '#/components/ui/typography'
import { LOOKUP_NAMES, NG_BANKS } from '#/lib/constants'
import { digitsOnly } from '#/lib/format'
import { saveRecipient } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import type { TransferMethod } from '#/types/wallet'

const METHOD_OPTIONS = [
  { value: 'ACH', label: 'ACH · $1 fee' },
  { value: 'Wire', label: 'Wire · $15 fee' },
] as const satisfies readonly { value: TransferMethod; label: string }[]

type Lookup =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ok'; readonly name: string }

/** Simulated NGN account-name lookup: deterministic from the digits. */
const lookupName = (account: string): string =>
  LOOKUP_NAMES[
    [...account].reduce((sum, d) => sum + Number(d), 0) % LOOKUP_NAMES.length
  ]

const NigerianRecipientForm = () => {
  const [bank, setBank] = useState('')
  const [account, setAccount] = useState('')
  const [lookup, setLookup] = useState<Lookup>({ status: 'idle' })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const resolve = (nextBank: string, nextAccount: string) => {
    clearTimeout(timer.current)
    if (!nextBank || !/^\d{10}$/.test(nextAccount)) {
      setLookup({ status: 'idle' })
      return
    }
    setLookup({ status: 'loading' })
    timer.current = setTimeout(
      () => setLookup({ status: 'ok', name: lookupName(nextAccount) }),
      700,
    )
  }

  const save = () => {
    if (lookup.status !== 'ok') return
    saveRecipient({
      id: `r${Date.now()}`,
      country: 'NG',
      name: lookup.name.trim(),
      bank: bank.trim(),
      acct: account,
    })
  }

  return (
    <>
      <Field id="fb" label="Bank">
        <Select
          id="fb"
          value={bank}
          onChange={(e) => {
            setBank(e.currentTarget.value)
            resolve(e.currentTarget.value, account)
          }}
        >
          <option value="">Choose a bank</option>
          {NG_BANKS.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </Select>
      </Field>
      <Field id="fa" label="Account number">
        <TextInput
          id="fa"
          className="font-mono"
          inputMode="numeric"
          maxLength={10}
          autoComplete="off"
          placeholder="10 digits"
          value={account}
          onChange={(e) => {
            const digits = digitsOnly(e.currentTarget.value)
            setAccount(digits)
            resolve(bank, digits)
          }}
        />
      </Field>
      <div>
        {lookup.status === 'loading' ? (
          <Hint>Checking the account name…</Hint>
        ) : null}
        {lookup.status === 'ok' ? (
          <p className="mx-0.5 mt-2.5 mb-0 flex items-center gap-1.5 text-[14px] font-semibold text-gn">
            <Icon name="check" className="size-4" strokeWidth={2.4} />
            {lookup.name}
          </p>
        ) : null}
        {lookup.status === 'idle' && account.length === 10 && !bank ? (
          <Hint>Choose the bank to check this account.</Hint>
        ) : null}
      </div>
      <SheetFooter onClick={save} disabled={lookup.status !== 'ok'}>
        Save recipient
      </SheetFooter>
    </>
  )
}

type UsField = 'name' | 'bank' | 'routing' | 'account'

const UsRecipientForm = () => {
  const [values, setValues] = useState<Record<UsField, string>>({
    name: '',
    bank: '',
    routing: '',
    account: '',
  })
  const [method, setMethod] = useState<TransferMethod>('ACH')
  const [errors, setErrors] = useState<Partial<Record<UsField, string>>>({})

  const edit = (field: UsField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }))
    setErrors((e) => ({ ...e, [field]: '' }))
  }

  const save = () => {
    const checks: [UsField, boolean, string][] = [
      [
        'name',
        values.name.trim().length >= 2,
        'Enter the account holder name.',
      ],
      ['bank', values.bank.trim().length >= 2, 'Enter the bank name.'],
      [
        'routing',
        /^\d{9}$/.test(values.routing),
        'Routing numbers have 9 digits.',
      ],
      [
        'account',
        /^\d{4,17}$/.test(values.account),
        'Account numbers have 4 to 17 digits.',
      ],
    ]
    setErrors(
      Object.fromEntries(
        checks.map(([field, ok, msg]) => [field, ok ? '' : msg]),
      ),
    )
    if (!checks.every(([, ok]) => ok)) return
    saveRecipient({
      id: `r${Date.now()}`,
      country: 'US',
      name: values.name.trim(),
      bank: values.bank.trim(),
      acct: values.account,
      routing: values.routing,
      method,
    })
  }

  return (
    <>
      <Field id="fn" label="Account holder name" error={errors.name}>
        <TextInput
          id="fn"
          autoComplete="off"
          placeholder="Full legal name"
          invalid={Boolean(errors.name)}
          value={values.name}
          onChange={(e) => edit('name', e.currentTarget.value)}
        />
      </Field>
      <Field id="fbn" label="Bank name" error={errors.bank}>
        <TextInput
          id="fbn"
          autoComplete="off"
          placeholder="For example, Chase"
          invalid={Boolean(errors.bank)}
          value={values.bank}
          onChange={(e) => edit('bank', e.currentTarget.value)}
        />
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2.5">
        <div>
          <Field id="fr" label="Routing number" error={errors.routing}>
            <TextInput
              id="fr"
              className="font-mono"
              inputMode="numeric"
              maxLength={9}
              autoComplete="off"
              placeholder="9 digits"
              invalid={Boolean(errors.routing)}
              value={values.routing}
              onChange={(e) =>
                edit('routing', digitsOnly(e.currentTarget.value))
              }
            />
          </Field>
        </div>
        <div>
          <Field id="fa" label="Account number" error={errors.account}>
            <TextInput
              id="fa"
              className="font-mono"
              inputMode="numeric"
              maxLength={17}
              autoComplete="off"
              placeholder="4 to 17 digits"
              invalid={Boolean(errors.account)}
              value={values.account}
              onChange={(e) =>
                edit('account', digitsOnly(e.currentTarget.value))
              }
            />
          </Field>
        </div>
      </div>
      <Label>Transfer type</Label>
      <Segmented
        label="Transfer type"
        options={METHOD_OPTIONS}
        value={method}
        onChange={setMethod}
      />
      <Hint>
        {method === 'ACH'
          ? 'ACH arrives in 1 to 3 business days.'
          : 'Wires arrive the same business day.'}
      </Hint>
      <SheetFooter onClick={save}>Save recipient</SheetFooter>
    </>
  )
}

export const AddRecipientView = () => {
  const country = useFlowStore((s) => s.withdraw.country)
  return country === 'NG' ? <NigerianRecipientForm /> : <UsRecipientForm />
}
