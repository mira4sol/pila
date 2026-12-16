import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { getBalances, getTotal, getTransactions } from './wallet.controller.js';

export const walletRouter: Router = Router();

walletRouter.get('/balances', authenticate, getBalances);
walletRouter.get('/total', authenticate, getTotal);
walletRouter.get('/transactions', authenticate, getTransactions);
