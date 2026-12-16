import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Field, Select, TextInput } from '#/components/ui/field'
import { Icon } from '#/components/ui/icon'
import { Segmented } from '#/components/ui/segmented'
import { SheetFooter } from '#/components/ui/sheet-footer'
import { ErrorText, Hint, Label } from '#/components/ui/typography'
import { digitsOnly } from '#/lib/format'
import { errorMessage, validationErrors } from '#/lib/http-client'
import { ngAccountQuery, ngBanksQuery } from '#/lib/queries'
import { nicknameFor } from '#/lib/recipients'
import { notify, saveRecipient } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import type { CreateRecipientInput } from '#/types/api'
import type { TransferMethod } from '#/types/wallet'

const METHOD_OPTIONS = [
  { value: 'ACH', label: 'ACH · $1 fee' },
  { value: 'Wire', label: 'Wire · $15 fee' },
] as const satisfies readonly { value: TransferMethod; label: string }[]

/** Saves through the API; resolves to the error, or null once saved. */
const trySave = async (input: CreateRecipientInput): Promise<unknown> => {
  try {
    await saveRecipient(input)
    return null
  } catch (error) {
    return error
  }
}

const NigerianRecipientForm = () => {
  const [bankCode, setBankCode] = useState('')
  const [account, setAccount] = useState('')
  const [saving, setSaving] = useState(false)
  const banks = useQuery(ngBanksQuery)
  const canLookup = Boolean(bankCode) && /^\d{10}$/.test(account)
  const lookup = useQuery({
    ...ngAccountQuery(bankCode, account),
    enabled: canLookup,
    retry: false,
  })
  const accountName = canLookup ? lookup.data?.accountName : undefined

  const save = async () => {
    if (!accountName || !lookup.data || saving) return
    setSaving(true)
    const error = await trySave({
      country: 'NG',
      nickname: nicknameFor(accountName),
      accountHolderName: accountName,
      bankName: lookup.data.bankName,
      bankCode: lookup.data.bankCode,
      accountNumber: lookup.data.accountNumber,
    })
    setSaving(false)
    if (error) notify(errorMessage(error))
  }

  return (
    <>
      <Field id="fb" label="Bank">
        <Select
          id="fb"
          value={bankCode}
          disabled={!banks.data}
          onChange={(e) => setBankCode(e.currentTarget.value)}
        >
          <option value="">
            {banks.data
              ? 'Choose a bank'
              : banks.isError
                ? 'Couldn’t load banks'
                : 'Loading banks…'}
          </option>
          {banks.data?.map((b) => (
            <option key={b.code} value={b.code}>
              {b.name}
            </option>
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
          onChange={(e) => setAccount(digitsOnly(e.currentTarget.value))}
        />
      </Field>
      <div>
        {canLookup && lookup.isFetching ? (
          <Hint>Checking the account name…</Hint>
        ) : null}
        {accountName ? (
          <p className="mx-0.5 mt-2.5 mb-0 flex items-center gap-1.5 text-[14px] font-semibold text-gn">
            <Icon name="check" className="size-4" strokeWidth={2.4} />
            {accountName}
          </p>
        ) : null}
        {canLookup && lookup.isError && !lookup.isFetching ? (
          <ErrorText className="mx-0.5 mt-2.5 mb-0">
            {errorMessage(lookup.error)}
          </ErrorText>
        ) : null}
        {account.length === 10 && !bankCode ? (
          <Hint>Choose the bank to check this account.</Hint>
        ) : null}
      </div>
      {banks.isError ? (
        <ErrorText className="mx-0.5 mt-2.5 mb-0">
          {errorMessage(banks.error)}
        </ErrorText>
      ) : null}
      <SheetFooter
        onClick={() => void save()}
        disabled={!accountName}
        busy={saving}
        busyLabel="Saving recipient…"
      >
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
  const [saving, setSaving] = useState(false)

  const edit = (field: UsField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }))
    setErrors((e) => ({ ...e, [field]: '' }))
  }

  const save = async () => {
    if (saving) return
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
    const name = values.name.trim()
    const routing = { routingNumber: values.routing }
    setSaving(true)
    const error = await trySave({
      country: 'US',
      nickname: nicknameFor(name),
      accountHolderName: name,
      holderType: 'individual',
      bankName: values.bank.trim(),
      accountNumber: values.account,
      // The form has no account-type choice; checking is the common case.
      ...(method === 'ACH'
        ? { ach: { ...routing, accountType: 'checking' } }
        : { wire: routing }),
    })
    setSaving(false)
    if (!error) return
    const fields = validationErrors(error)
    const mapped: Partial<Record<UsField, string>> = {
      name: fields.accountHolderName,
      bank: fields.bankName,
      account: fields.accountNumber,
      routing: fields.ach ?? fields.wire,
    }
    setErrors(mapped)
    // Anything the form has no field for (e.g. wire address and email).
    const shown = Object.values(mapped).some(Boolean)
    const other = fields.address ?? fields.email ?? fields.nickname
    if (other || !shown) notify(other ?? errorMessage(error))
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
      <SheetFooter
        onClick={() => void save()}
        busy={saving}
        busyLabel="Saving recipient…"
      >
        Save recipient
      </SheetFooter>
    </>
  )
}

export const AddRecipientView = () => {
  const country = useFlowStore((s) => s.withdraw.country)
  return country === 'NG' ? <NigerianRecipientForm /> : <UsRecipientForm />
}
