-- Ledger invariants that drizzle-kit push cannot express. Applied by `npm run db:push` after the
-- schema push; safe to re-run.
-- Double-entry invariants, checked at commit so all entries of a transaction can be inserted first.
CREATE OR REPLACE FUNCTION ledger_check_transaction_balanced(p_tx_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_tx_asset text;
  v_entry_count integer;
  v_debits numeric;
  v_credits numeric;
  v_asset_mismatches integer;
BEGIN
  SELECT asset INTO v_tx_asset FROM ledger_transactions WHERE id = p_tx_id;
  IF v_tx_asset IS NULL THEN
    RAISE EXCEPTION 'ledger transaction % not found', p_tx_id USING ERRCODE = '23514';
  END IF;

  SELECT
    count(*),
    coalesce(sum(e.amount) FILTER (WHERE e.direction = 'debit'), 0),
    coalesce(sum(e.amount) FILTER (WHERE e.direction = 'credit'), 0),
    count(*) FILTER (WHERE e.asset <> v_tx_asset OR a.asset <> v_tx_asset)
  INTO v_entry_count, v_debits, v_credits, v_asset_mismatches
  FROM ledger_entries e
  JOIN accounts a ON a.id = e.account_id
  WHERE e.ledger_transaction_id = p_tx_id;

  IF v_entry_count < 2 THEN
    RAISE EXCEPTION 'ledger transaction % has % entries, needs at least 2', p_tx_id, v_entry_count
      USING ERRCODE = '23514';
  END IF;
  IF v_debits <> v_credits THEN
    RAISE EXCEPTION 'ledger transaction % is unbalanced: debits % <> credits %', p_tx_id, v_debits, v_credits
      USING ERRCODE = '23514';
  END IF;
  IF v_asset_mismatches > 0 THEN
    RAISE EXCEPTION 'ledger transaction % has % entries whose asset differs from %', p_tx_id, v_asset_mismatches, v_tx_asset
      USING ERRCODE = '23514';
  END IF;
END;
$$;
CREATE OR REPLACE FUNCTION ledger_entries_check_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ledger_check_transaction_balanced(NEW.ledger_transaction_id);
  RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION ledger_transactions_check_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ledger_check_transaction_balanced(NEW.id);
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS ledger_entries_balanced ON ledger_entries;
CREATE CONSTRAINT TRIGGER ledger_entries_balanced
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_entries_check_balanced();
-- Catches a transaction header committed with no entries at all.
DROP TRIGGER IF EXISTS ledger_transactions_balanced ON ledger_transactions;
CREATE CONSTRAINT TRIGGER ledger_transactions_balanced
  AFTER INSERT ON ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_transactions_check_balanced();
CREATE OR REPLACE FUNCTION ledger_forbid_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed; post a reversing transaction instead', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;
DROP TRIGGER IF EXISTS ledger_entries_immutable ON ledger_entries;
CREATE TRIGGER ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_forbid_mutation();
DROP TRIGGER IF EXISTS ledger_transactions_immutable ON ledger_transactions;
CREATE TRIGGER ledger_transactions_immutable
  BEFORE UPDATE OR DELETE ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION ledger_forbid_mutation();
-- drizzle-kit push does not alter an existing CHECK constraint when its definition changes, so the
-- current definition (same as db/schema.ts) is re-applied here. 'onchain' transfers were added later.
ALTER TABLE transfers DROP CONSTRAINT IF EXISTS transfers_kind_target;
ALTER TABLE transfers ADD CONSTRAINT transfers_kind_target CHECK (
  (kind = 'internal' AND recipient_user_id IS NOT NULL AND recipient_user_id <> sender_user_id)
  OR (kind IN ('external', 'onchain') AND destination IS NOT NULL)
);
