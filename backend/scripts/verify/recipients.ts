import { randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import { recipientSchema, shape, type RecipientView } from './lib/api.js';
import { check, expectStatus, isMain, section } from './lib/assert.js';
import { api, type ApiResponse } from './lib/http.js';
import { runScripts } from './lib/runner.js';
import { seedSessions, type Session } from './lib/session.js';

const listSchema = z.object({ recipients: z.array(recipientSchema) });

/** Real, checksum-valid ABA routing numbers (Chase NY ACH, Bank of America wire). */
const ACH_ROUTING = '021000021';
const WIRE_ROUTING = '026009593';

const WIRE_EMAIL = 'beneficiary@example.com';

const RUN = randomBytes(3).toString('hex');
const digits = (length: number): string =>
  Array.from({ length }, (_, i) => String(i === 0 ? randomInt(1, 10) : randomInt(0, 10))).join('');

const ngBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  country: 'NG',
  nickname: `Mum GTB ${RUN}`,
  accountHolderName: 'Adaeze Okafor',
  bankName: 'Guaranty Trust Bank',
  bankCode: '000013',
  accountNumber: digits(10),
  ...overrides,
});

const address = {
  line1: '350 Fifth Avenue',
  line2: 'Suite 4100',
  city: 'New York',
  state: 'ny',
  postalCode: '10118',
};

const usBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  country: 'US',
  nickname: `John Chase ${RUN}`,
  accountHolderName: 'John A. Smith',
  bankName: 'JPMorgan Chase Bank',
  accountNumber: digits(12),
  ...overrides,
});

const create = (session: Session, body: unknown): Promise<ApiResponse> =>
  api('POST', '/v1/recipients', { token: session.token, body });

const list = async (session: Session, query = ''): Promise<RecipientView[]> =>
  shape(
    `GET /v1/recipients${query}`,
    listSchema,
    await api('GET', `/v1/recipients${query}`, { token: session.token }),
  )?.recipients ?? [];

const createOk = async (
  session: Session,
  name: string,
  body: Record<string, unknown>,
): Promise<RecipientView | undefined> => {
  const res = await create(session, body);
  const view = shape(name, recipientSchema, res);
  check(`${name} -> 201`, res.status === 201 && view !== undefined, res);
  return view;
};

const checkCreateNigeria = async (session: Session): Promise<RecipientView | undefined> => {
  section('recipients: add a Nigerian bank account');
  const body = ngBody();
  const ng = await createOk(session, 'POST NG recipient', body);
  check(
    'NG recipient stores NIP code, bank name from the bank list, NUBAN and holder',
    ng?.country === 'NG' &&
      ng.bankDetails.bankCode === '000013' &&
      ng.bankDetails.bankName === 'GTBANK PLC' &&
      ng.bankDetails.accountNumber === body.accountNumber &&
      ng.bankDetails.accountHolderName === 'Adaeze Okafor' &&
      ng.nickname === body.nickname,
    ng,
  );
  return ng;
};

const checkCreateUnitedStates = async (session: Session): Promise<RecipientView[]> => {
  section('recipients: add US bank accounts (ACH, wire, both)');
  const achOnly = await createOk(
    session,
    'POST US recipient (ACH only)',
    usBody({ nickname: `US ACH ${RUN}`, ach: { routingNumber: ACH_ROUTING, accountType: 'checking' } }),
  );
  check(
    'ACH-only recipient: ach set, wire and address null',
    achOnly?.country === 'US' &&
      achOnly.bankDetails.ach?.routingNumber === ACH_ROUTING &&
      achOnly.bankDetails.ach.accountType === 'checking' &&
      achOnly.bankDetails.wire === null &&
      achOnly.bankDetails.address === null,
    achOnly,
  );

  const wireOnly = await createOk(
    session,
    'POST US recipient (wire only, with address)',
    usBody({ nickname: `US Wire ${RUN}`, wire: { routingNumber: WIRE_ROUTING }, address, email: WIRE_EMAIL }),
  );
  check(
    'wire-only recipient: wire + address set (state upper-cased), ach null',
    wireOnly?.country === 'US' &&
      wireOnly.bankDetails.wire?.routingNumber === WIRE_ROUTING &&
      wireOnly.bankDetails.ach === null &&
      wireOnly.bankDetails.address?.state === 'NY' &&
      wireOnly.bankDetails.address.postalCode === '10118',
    wireOnly,
  );

  const both = await createOk(
    session,
    'POST US recipient (ACH and wire)',
    usBody({
      nickname: `US Both ${RUN}`,
      ach: { routingNumber: ACH_ROUTING, accountType: 'savings' },
      wire: { routingNumber: WIRE_ROUTING },
      address: { ...address, postalCode: '10118-0110' },
      email: WIRE_EMAIL,
      holderType: 'business',
    }),
  );
  check(
    'ACH + wire recipient keeps both rails',
    both?.country === 'US' &&
      both.bankDetails.ach?.accountType === 'savings' &&
      both.bankDetails.wire?.routingNumber === WIRE_ROUTING,
    both,
  );
  return [achOnly, wireOnly, both].filter((r): r is RecipientView => r !== undefined);
};

const checkValidation = async (session: Session): Promise<void> => {
  section('recipients: validation');
  const invalid = async (name: string, body: unknown): Promise<void> => {
    expectStatus(`${name} -> 400`, await create(session, body), 400, 'VALIDATION_ERROR');
  };
  const ach = { routingNumber: ACH_ROUTING, accountType: 'checking' };

  await invalid('unsupported country (GB)', { ...ngBody(), country: 'GB' });
  await invalid('missing country', { nickname: 'x', accountNumber: digits(10) });
  await invalid('NG account number with 9 digits', ngBody({ accountNumber: digits(9) }));
  await invalid('NG account number with letters', ngBody({ accountNumber: '01234abcde' }));
  await invalid('NG bank code with 4 digits', ngBody({ bankCode: '0580' }));
  await invalid('NG missing bank code', ngBody({ bankCode: undefined }));
  await invalid('NG CBN 3-digit code instead of the NIP code', ngBody({ bankCode: '058' }));
  await invalid('NG NIP code that is not in the bank list', ngBody({ bankCode: '000000' }));
  await invalid('NG with US-only field (ach)', ngBody({ ach }));
  await invalid('empty nickname', ngBody({ nickname: '   ' }));
  await invalid('nickname over 50 chars', ngBody({ nickname: 'n'.repeat(51) }));
  await invalid('account holder name with markup characters', ngBody({ accountHolderName: '<script>' }));
  await invalid('US with neither ACH nor wire', usBody());
  await invalid(
    'US routing number failing the ABA checksum',
    usBody({ ach: { ...ach, routingNumber: '021000022' } }),
  );
  await invalid(
    'US routing number with an invalid prefix',
    usBody({ ach: { ...ach, routingNumber: '501000025' } }),
  );
  await invalid('US routing number with 8 digits', usBody({ ach: { ...ach, routingNumber: '02100002' } }));
  await invalid('US ACH without account type', usBody({ ach: { routingNumber: ACH_ROUTING } }));
  await invalid('US ACH with account type "business"', usBody({ ach: { ...ach, accountType: 'business' } }));
  await invalid(
    'US wire without beneficiary address',
    usBody({ wire: { routingNumber: WIRE_ROUTING }, email: WIRE_EMAIL }),
  );
  await invalid(
    'US wire without beneficiary email',
    usBody({ wire: { routingNumber: WIRE_ROUTING }, address }),
  );
  await invalid('US with an invalid email', usBody({ ach, email: 'not-an-email' }));
  await invalid('US with holder type "trust"', usBody({ ach, holderType: 'trust' }));
  await invalid('US account number with 3 digits', usBody({ ach, accountNumber: '123' }));
  await invalid('US account number with 18 digits', usBody({ ach, accountNumber: digits(18) }));
  await invalid(
    'US address with unknown state',
    usBody({
      wire: { routingNumber: WIRE_ROUTING },
      email: WIRE_EMAIL,
      address: { ...address, state: 'ZZ' },
    }),
  );
  await invalid(
    'US address with bad ZIP',
    usBody({
      wire: { routingNumber: WIRE_ROUTING },
      email: WIRE_EMAIL,
      address: { ...address, postalCode: '1011' },
    }),
  );
  await invalid('US with NG-only field (bankCode)', usBody({ ach, bankCode: '000013' }));
};

const checkConflicts = async (session: Session, ng: RecipientView, us: RecipientView): Promise<void> => {
  section('recipients: duplicates');
  if (ng.country !== 'NG' || us.country !== 'US') return;
  expectStatus(
    'same NG bank + account number under another nickname -> 409',
    await create(session, ngBody({ nickname: `Other ${RUN}`, accountNumber: ng.bankDetails.accountNumber })),
    409,
    'CONFLICT',
  );
  expectStatus(
    'same US routing + account number under another nickname -> 409',
    await create(
      session,
      usBody({
        nickname: `Other US ${RUN}`,
        accountNumber: us.bankDetails.accountNumber,
        ach: { routingNumber: ACH_ROUTING, accountType: 'savings' },
      }),
    ),
    409,
    'CONFLICT',
  );
  expectStatus(
    'nickname already used (different case) -> 409',
    await create(session, ngBody({ nickname: ng.nickname.toUpperCase() })),
    409,
    'CONFLICT',
  );
  const otherBank = await create(
    session,
    ngBody({
      nickname: `Same NUBAN other bank ${RUN}`,
      bankCode: '000014',
      accountNumber: ng.bankDetails.accountNumber,
    }),
  );
  check(
    'same NUBAN at a different NG bank is a different account -> 201',
    otherBank.status === 201,
    otherBank,
  );
  const created = recipientSchema.safeParse(otherBank.body);
  if (created.success) await api('DELETE', `/v1/recipients/${created.data.id}`, { token: session.token });
};

const checkRetrieve = async (session: Session, created: RecipientView[]): Promise<void> => {
  section('recipients: retrieve');
  const all = await list(session);
  const ids = new Set(all.map((r) => r.id));
  check(
    `GET /v1/recipients lists all ${created.length} created recipients`,
    created.every((r) => ids.has(r.id)),
    {
      expected: created.map((r) => r.id),
      got: [...ids],
    },
  );

  const ngOnly = await list(session, '?country=NG');
  check(
    'GET ?country=NG returns only NG recipients',
    ngOnly.length > 0 && ngOnly.every((r) => r.country === 'NG'),
  );
  const usOnly = await list(session, '?country=US');
  check(
    'GET ?country=US returns only US recipients',
    usOnly.length >= 3 && usOnly.every((r) => r.country === 'US'),
  );
  expectStatus(
    'GET ?country=GB -> 400',
    await api('GET', '/v1/recipients?country=GB', { token: session.token }),
    400,
    'VALIDATION_ERROR',
  );

  const first = created[0];
  if (!first) return;
  const one = await api('GET', `/v1/recipients/${first.id}`, { token: session.token });
  check(
    'GET /v1/recipients/:id returns the same recipient',
    one.status === 200 && shape('GET by id', recipientSchema, one)?.id === first.id,
    one,
  );
  expectStatus(
    'GET /v1/recipients/not-a-uuid -> 400',
    await api('GET', '/v1/recipients/not-a-uuid', { token: session.token }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'GET unknown id -> 404',
    await api('GET', '/v1/recipients/00000000-0000-4000-8000-000000000000', { token: session.token }),
    404,
    'NOT_FOUND',
  );
};

const checkRename = async (session: Session, target: RecipientView, other: RecipientView): Promise<void> => {
  section('recipients: update nickname');
  const path = `/v1/recipients/${target.id}`;
  const newName = `  Renamed ${RUN}  `;
  const res = await api('PATCH', path, { token: session.token, body: { nickname: newName } });
  const renamed = shape('PATCH nickname', recipientSchema, res);
  check(
    'PATCH nickname -> 200, trimmed, bank details unchanged',
    res.status === 200 &&
      renamed?.nickname === newName.trim() &&
      JSON.stringify(renamed.bankDetails) === JSON.stringify(target.bankDetails),
    res,
  );
  const fetched = shape(
    'GET after rename',
    recipientSchema,
    await api('GET', path, { token: session.token }),
  );
  check('GET after rename shows the new nickname', fetched?.nickname === newName.trim(), fetched);

  expectStatus(
    'PATCH to a nickname another recipient uses -> 409',
    await api('PATCH', path, { token: session.token, body: { nickname: other.nickname } }),
    409,
    'CONFLICT',
  );
  expectStatus(
    'PATCH trying to change the account number -> 400',
    await api('PATCH', path, { token: session.token, body: { nickname: 'x', accountNumber: '0000000000' } }),
    400,
    'VALIDATION_ERROR',
  );
  expectStatus(
    'PATCH with empty nickname -> 400',
    await api('PATCH', path, { token: session.token, body: { nickname: '' } }),
    400,
    'VALIDATION_ERROR',
  );
};

const checkIsolation = async (owner: Session, stranger: Session, target: RecipientView): Promise<void> => {
  section('recipients: another user cannot see or change them');
  const path = `/v1/recipients/${target.id}`;
  check('other user list does not include it', !(await list(stranger)).some((r) => r.id === target.id));
  expectStatus('other user GET -> 404', await api('GET', path, { token: stranger.token }), 404, 'NOT_FOUND');
  expectStatus(
    'other user PATCH -> 404',
    await api('PATCH', path, { token: stranger.token, body: { nickname: 'hijack' } }),
    404,
    'NOT_FOUND',
  );
  expectStatus(
    'other user DELETE -> 404',
    await api('DELETE', path, { token: stranger.token }),
    404,
    'NOT_FOUND',
  );
  const still = shape('owner GET', recipientSchema, await api('GET', path, { token: owner.token }));
  check('owner still sees it unchanged', still?.nickname === target.nickname, still);
  expectStatus(
    'GET /v1/recipients without a token -> 401',
    await api('GET', '/v1/recipients'),
    401,
    'UNAUTHORIZED',
  );
  expectStatus(
    'POST /v1/recipients without a token -> 401',
    await api('POST', '/v1/recipients', { body: ngBody() }),
    401,
    'UNAUTHORIZED',
  );
};

const checkDelete = async (session: Session, target: RecipientView): Promise<void> => {
  section('recipients: delete');
  const path = `/v1/recipients/${target.id}`;
  const res = await api('DELETE', path, { token: session.token });
  check('DELETE -> 204 with no body', res.status === 204 && res.body === null, res);
  expectStatus('GET after delete -> 404', await api('GET', path, { token: session.token }), 404, 'NOT_FOUND');
  check('deleted recipient is gone from the list', !(await list(session)).some((r) => r.id === target.id));
  expectStatus('DELETE again -> 404', await api('DELETE', path, { token: session.token }), 404, 'NOT_FOUND');

  if (target.country !== 'NG') return;
  const readd = await create(
    session,
    ngBody({ nickname: target.nickname, accountNumber: target.bankDetails.accountNumber }),
  );
  check('same account and nickname can be saved again after delete -> 201', readd.status === 201, readd);
  const again = recipientSchema.safeParse(readd.body);
  if (again.success) await api('DELETE', `/v1/recipients/${again.data.id}`, { token: session.token });
};

export const run = async (): Promise<void> => {
  const [owner, stranger] = await seedSessions();
  const ng = await checkCreateNigeria(owner);
  const us = await checkCreateUnitedStates(owner);
  const created = [ng, ...us].filter((r): r is RecipientView => r !== undefined);
  try {
    await checkValidation(owner);
    const [achOnly, wireOnly] = us;
    if (ng && achOnly) await checkConflicts(owner, ng, achOnly);
    await checkRetrieve(owner, created);
    if (wireOnly && achOnly) await checkRename(owner, wireOnly, achOnly);
    if (achOnly) await checkIsolation(owner, stranger, achOnly);
    if (ng) await checkDelete(owner, ng);
  } finally {
    for (const r of created) await api('DELETE', `/v1/recipients/${r.id}`, { token: owner.token });
  }
};

if (isMain(import.meta.url)) await runScripts([{ name: 'recipients', run }]);
