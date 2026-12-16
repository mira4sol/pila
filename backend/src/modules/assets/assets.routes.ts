import { Router } from 'express';
import { ASSET_SYMBOLS, getAsset } from '../../config/assets.js';

const SUPPORTED_ASSETS = ASSET_SYMBOLS.map((symbol) => {
  const { name, kind, decimals } = getAsset(symbol);
  return { symbol, name, kind, decimals };
});

export const assetsRouter: Router = Router();

assetsRouter.get('/', (_req, res) => {
  res.json({ assets: SUPPORTED_ASSETS });
});
