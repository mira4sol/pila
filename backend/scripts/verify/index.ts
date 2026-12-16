import { run as auth } from './auth.js';
import { run as deposits } from './deposits.js';
import { run as kyc } from './kyc.js';
import { run as ledger } from './ledger.js';
import { run as send } from './send.js';
import { run as transfers } from './transfers.js';
import { runScripts } from './lib/runner.js';

await runScripts([
  { name: 'auth', run: auth },
  { name: 'kyc', run: kyc },
  { name: 'deposits', run: deposits },
  { name: 'transfers', run: transfers },
  { name: 'send', run: send },
  { name: 'ledger', run: ledger },
]);
