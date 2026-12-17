import { useState } from 'react'

const WITHDRAWAL_FEE_RATE = 0.009
const AMOUNT_PATTERN = /^(?:\d{1,7}(?:\.\d{0,2})?)?$/

const formatAmount = (amount: number): string =>
  amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 5,
  })

export const LandingFees = () => {
  const [amount, setAmount] = useState('100')
  const fee = Number(amount) * WITHDRAWAL_FEE_RATE
  return (
    <section id="fees">
      <div className="wrap two-column section-pad">
        <div>
          <p className="kicker">Withdrawal fees</p>
          <h2>
            Wallet to bank.
            <br />
            Just <span>0.9%.</span>
          </h2>
          <p className="body-copy">
            Skip the exchange and withdraw straight to a local bank account for
            one flat fee. Transfers between Pila users are always free.
          </p>
        </div>
        <div className="calculator">
          <label htmlFor="amount">You withdraw</label>
          <div className="amount-row flex items-center">
            <input
              id="amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => {
                const value = e.target.value.replace(',', '.')
                if (AMOUNT_PATTERN.test(value)) setAmount(value)
              }}
              placeholder="0"
            />
            <span>sUSD</span>
          </div>
          <div aria-live="polite">
            <div className="fee-row flex items-center justify-between">
              <span>Flat fee (0.9%)</span>
              <span>{formatAmount(fee)} sUSD</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>After fee</span>
              <strong>{formatAmount(Number(amount) - fee)} sUSD</strong>
            </div>
          </div>
          <small>Testnet example only. No real funds are transferred.</small>
        </div>
      </div>
    </section>
  )
}
