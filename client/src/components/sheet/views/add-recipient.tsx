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
import {
  US_STATE_CODES,
  isValidAbaRouting,
  isValidHolderName,
  isValidUsState,
  isValidUsZip,
  nicknameFor,
} from '#/lib/recipients'
import { isValidEmail } from '#/lib/validation'
import { notify, saveRecipient } from '#/stores/actions'
import { useFlowStore } from '#/stores/flow-store'
import type { CreateRecipientInput } from '#/types/api'
import type { TransferMethod } from '#/types/wallet'

const METHOD_OPTIONS = [
  { value: 'ACH', label: 'ACH · 0.9% fee' },
  { value: 'Wire', label: 'Wire · 0.9% fee' },
] as const satisfies readonly { value: TransferMethod; label: string }[]

type UsHolderType = 'individual' | 'business'
type UsAccountType = 'checking' | 'savings'

const HOLDER_OPTIONS = [
  { value: 'individual', label: 'Individual' },
  { value: 'business', label: 'Business' },
] as const satisfies readonly { value: UsHolderType; label: string }[]

const ACCOUNT_TYPE_OPTIONS = [
  { value: 'checking', label: 'Checking' },
  { value: 'savings', label: 'Savings' },
] as const satisfies readonly { value: UsAccountType; label: string }[]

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

type UsField =
  | 'name'
  | 'nickname'
  | 'bank'
  | 'routing'
  | 'account'
  | 'email'
  | 'line1'
  | 'line2'
  | 'city'
  | 'state'
  | 'postalCode'

const INITIAL_US_VALUES: Record<UsField, string> = {
  name: '',
  nickname: '',
  bank: '',
  routing: '',
  account: '',
  email: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  postalCode: '',
}

const UsRecipientForm = () => {
  const [values, setValues] =
    useState<Record<UsField, string>>(INITIAL_US_VALUES)
  const [method, setMethod] = useState<TransferMethod>('ACH')
  const [holderType, setHolderType] = useState<UsHolderType>('individual')
  const [accountType, setAccountType] = useState<UsAccountType>('checking')
  const [errors, setErrors] = useState<Partial<Record<UsField, string>>>({})
  const [saving, setSaving] = useState(false)

  const edit = (field: UsField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }))
    setErrors((e) => ({ ...e, [field]: '' }))
  }

  const changeMethod = (next: TransferMethod) => {
    setMethod(next)
    setErrors((e) => ({
      ...e,
      email: '',
      line1: '',
      line2: '',
      city: '',
      state: '',
      postalCode: '',
    }))
  }

  const save = async () => {
    if (saving) return
    const name = values.name.trim()
    const nickname = values.nickname.trim()
    const bank = values.bank.trim()
    const email = values.email.trim()
    const line1 = values.line1.trim()
    const line2 = values.line2.trim()
    const city = values.city.trim()
    const state = values.state.trim().toUpperCase()
    const postalCode = values.postalCode.trim()

    const checks: [UsField, boolean, string][] = [
      [
        'name',
        isValidHolderName(name),
        name.length < 2
          ? 'Enter the account holder name.'
          : name.length > 100
            ? 'Account holder name must be at most 100 characters.'
            : 'Account holder name contains invalid characters.',
      ],
      [
        'nickname',
        nickname.length <= 50,
        'Nickname must be at most 50 characters.',
      ],
      [
        'bank',
        bank.length >= 2 && bank.length <= 100,
        bank.length < 2
          ? 'Enter the bank name.'
          : 'Bank name must be at most 100 characters.',
      ],
      [
        'routing',
        isValidAbaRouting(values.routing),
        /^\d{9}$/.test(values.routing)
          ? 'Enter a valid 9-digit ABA routing number.'
          : 'Routing numbers have 9 digits.',
      ],
      [
        'account',
        /^\d{4,17}$/.test(values.account),
        'Account numbers have 4 to 17 digits.',
      ],
    ]

    if (method === 'Wire') {
      checks.push(
        [
          'email',
          isValidEmail(email) && email.length <= 254,
          'Enter a valid beneficiary email address.',
        ],
        [
          'line1',
          line1.length >= 1 && line1.length <= 100,
          line1.length < 1
            ? 'Enter the street address.'
            : 'Address line 1 must be at most 100 characters.',
        ],
        [
          'line2',
          line2.length <= 100,
          'Address line 2 must be at most 100 characters.',
        ],
        [
          'city',
          city.length >= 1 && city.length <= 60,
          city.length < 1
            ? 'Enter the city.'
            : 'City must be at most 60 characters.',
        ],
        ['state', isValidUsState(state), 'Choose a US state or territory.'],
        [
          'postalCode',
          isValidUsZip(postalCode),
          'ZIP code must be 5 digits or ZIP+4.',
        ],
      )
    }

    setErrors(
      Object.fromEntries(
        checks.map(([field, ok, msg]) => [field, ok ? '' : msg]),
      ),
    )
    if (!checks.every(([, ok]) => ok)) return

    const routing = { routingNumber: values.routing }
    setSaving(true)
    const error = await trySave({
      country: 'US',
      nickname: nickname || nicknameFor(name),
      accountHolderName: name,
      holderType,
      bankName: bank,
      accountNumber: values.account,
      ...(method === 'ACH'
        ? { ach: { ...routing, accountType } }
        : {
            wire: routing,
            email,
            address: {
              line1,
              ...(line2 ? { line2 } : {}),
              city,
              state,
              postalCode,
            },
          }),
    })
    setSaving(false)
    if (!error) return
    const fields = validationErrors(error)
    const mapped: Partial<Record<UsField, string>> = {
      name: fields.accountHolderName,
      nickname: fields.nickname,
      bank: fields.bankName,
      account: fields.accountNumber,
      routing: fields.ach ?? fields.wire,
      email: fields.email,
      line1: fields.address,
    }
    setErrors(mapped)
    const shown = Object.values(mapped).some(Boolean)
    if (!shown) notify(errorMessage(error))
  }

  return (
    <>
      <Label>Transfer type</Label>
      <Segmented
        label="Transfer type"
        options={METHOD_OPTIONS}
        value={method}
        onChange={changeMethod}
      />
      <Hint>
        {method === 'ACH'
          ? 'ACH arrives in 1 to 3 business days.'
          : 'Wires arrive the same business day.'}
      </Hint>
      <Label>Account holder type</Label>
      <Segmented
        label="Account holder type"
        options={HOLDER_OPTIONS}
        value={holderType}
        onChange={setHolderType}
      />
      <Field id="fn" label="Account holder name" error={errors.name}>
        <TextInput
          id="fn"
          autoComplete="off"
          maxLength={100}
          placeholder={
            holderType === 'business'
              ? 'Registered business name'
              : 'Full legal name'
          }
          invalid={Boolean(errors.name)}
          value={values.name}
          onChange={(e) => edit('name', e.currentTarget.value)}
        />
      </Field>
      <Field
        id="fnick"
        label="Nickname (optional)"
        error={errors.nickname}
        hint="Used to label this account in your list. Defaults to the holder name."
      >
        <TextInput
          id="fnick"
          autoComplete="off"
          maxLength={50}
          placeholder="For example, Chase Checking"
          invalid={Boolean(errors.nickname)}
          value={values.nickname}
          onChange={(e) => edit('nickname', e.currentTarget.value)}
        />
      </Field>
      <Field id="fbn" label="Bank name" error={errors.bank}>
        <TextInput
          id="fbn"
          autoComplete="off"
          maxLength={100}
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
      {method === 'ACH' ? (
        <>
          <Label>Account type</Label>
          <Segmented
            label="Account type"
            options={ACCOUNT_TYPE_OPTIONS}
            value={accountType}
            onChange={setAccountType}
          />
        </>
      ) : (
        <>
          <Field id="fem" label="Beneficiary email" error={errors.email}>
            <TextInput
              id="fem"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={254}
              placeholder="name@example.com"
              invalid={Boolean(errors.email)}
              value={values.email}
              onChange={(e) => edit('email', e.currentTarget.value)}
            />
          </Field>
          <Field id="fa1" label="Address line 1" error={errors.line1}>
            <TextInput
              id="fa1"
              autoComplete="off"
              maxLength={100}
              placeholder="Street address"
              invalid={Boolean(errors.line1)}
              value={values.line1}
              onChange={(e) => edit('line1', e.currentTarget.value)}
            />
          </Field>
          <Field
            id="fa2"
            label="Address line 2 (optional)"
            error={errors.line2}
          >
            <TextInput
              id="fa2"
              autoComplete="off"
              maxLength={100}
              placeholder="Apt, suite, floor"
              invalid={Boolean(errors.line2)}
              value={values.line2}
              onChange={(e) => edit('line2', e.currentTarget.value)}
            />
          </Field>
          <Field id="fci" label="City" error={errors.city}>
            <TextInput
              id="fci"
              autoComplete="off"
              maxLength={60}
              placeholder="For example, New York"
              invalid={Boolean(errors.city)}
              value={values.city}
              onChange={(e) => edit('city', e.currentTarget.value)}
            />
          </Field>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2.5">
            <div>
              <Field id="fst" label="State" error={errors.state}>
                <Select
                  id="fst"
                  invalid={Boolean(errors.state)}
                  value={values.state}
                  onChange={(e) => edit('state', e.currentTarget.value)}
                >
                  <option value="">Choose state</option>
                  {US_STATE_CODES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div>
              <Field id="fzip" label="ZIP code" error={errors.postalCode}>
                <TextInput
                  id="fzip"
                  className="font-mono"
                  inputMode="numeric"
                  maxLength={10}
                  autoComplete="off"
                  placeholder="10001"
                  invalid={Boolean(errors.postalCode)}
                  value={values.postalCode}
                  onChange={(e) => edit('postalCode', e.currentTarget.value)}
                />
              </Field>
            </div>
          </div>
        </>
      )}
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
