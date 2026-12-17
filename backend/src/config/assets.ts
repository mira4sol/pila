export type HexString = `0x${string}`;

export interface Script {
  codeHash: HexString;
  hashType: 'type' | 'data' | 'data1' | 'data2';
  args: HexString;
}

/**
 * Where the UDT's script code lives on chain, as in the Fiber node's udt_whitelist cell_deps:
 * a Type ID (the code cell is found by its type script, so upgrades are followed) or a fixed cell.
 */
export type UdtCellDep = { typeIdArgs: HexString } | { outPoint: { txHash: HexString; index: number } };

interface AssetDefinition {
  name: string;
  kind: 'native' | 'udt';
  decimals: number;
  /** Testnet UDT type script; must match an entry in the node's `udt_whitelist`. */
  udtTypeScript: Script | null;
  /** Cell deps an L1 transaction moving this UDT needs; empty for native CKB. */
  udtCellDeps: UdtCellDep[];
  /**
   * How the asset is valued in USD. Testnet tokens have no market of their own, so market-priced
   * assets use the mainnet price of what they represent; stablecoins are pegged.
   */
  price: AssetPrice;
}

export type AssetPrice =
  | { source: 'fixed'; usd: string }
  /** A CoinGecko coin id, e.g. "nervos-network". */
  | { source: 'market'; coinId: string };

// Testnet scripts. Sources: docs/fiber-notes.md §6; cell deps copied from the Fiber node's udt_whitelist.
export const ASSETS = {
  CKB: {
    name: 'Nervos CKB',
    kind: 'native',
    decimals: 8,
    udtTypeScript: null,
    udtCellDeps: [],
    price: { source: 'market', coinId: 'nervos-network' },
  },
  RUSD: {
    name: 'RUSD Stablecoin',
    kind: 'udt',
    decimals: 8,
    udtTypeScript: {
      codeHash: '0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a',
      hashType: 'type',
      args: '0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b',
    },
    udtCellDeps: [{ typeIdArgs: '0x97d30b723c0b2c66e9cb8d4d0df4ab5d7222cbb00d4a9a2055ce2e5d7f0d8b0f' }],
    price: { source: 'fixed', usd: '1' },
  },
  SUSD: {
    // Community testnet stablecoin (Sapa USD, https://github.com/truthixify/susd); decimals from its token.json.
    name: 'Sapa USD Stablecoin',
    kind: 'udt',
    decimals: 8,
    udtTypeScript: {
      codeHash: '0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb',
      hashType: 'type',
      args: '0x6ff0537e5c2510e58ecf8c82766d42e8ff281c993a90189b85178ba6ee19cdc000000000',
    },
    udtCellDeps: [{ typeIdArgs: '0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae' }],
    price: { source: 'fixed', usd: '1' },
  },
  cWBTC: {
    name: 'Wrapped Bitcoin (cWBTC)',
    kind: 'udt',
    decimals: 8,
    udtTypeScript: {
      codeHash: '0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb',
      hashType: 'type',
      args: '0x9a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000',
    },
    udtCellDeps: [
      { outPoint: { txHash: '0xbf6fb538763efec2a70a6a3dcb7242787087e1030c4e7d86585bc63a9d337f5f', index: 0 } },
    ],
    price: { source: 'market', coinId: 'bitcoin' },
  },
} as const satisfies Record<string, AssetDefinition>;

export type AssetSymbol = keyof typeof ASSETS;
export type Asset = AssetDefinition & { symbol: AssetSymbol };

export const ASSET_SYMBOLS = Object.keys(ASSETS) as [AssetSymbol, ...AssetSymbol[]];

export const getAsset = (symbol: AssetSymbol): Asset => ({ symbol, ...ASSETS[symbol] });

export const isAssetSymbol = (value: string): value is AssetSymbol => value in ASSETS;

const sameScript = (a: Script, b: Script): boolean =>
  a.codeHash.toLowerCase() === b.codeHash.toLowerCase() &&
  a.hashType === b.hashType &&
  a.args.toLowerCase() === b.args.toLowerCase();

/** Maps a channel/invoice UDT script back to our asset; `null` script means native CKB. */
export const assetForUdtScript = (script: Script | null): AssetSymbol | null => {
  if (!script) return 'CKB';
  const match = ASSET_SYMBOLS.find((symbol) => {
    const udt = ASSETS[symbol].udtTypeScript;
    return udt !== null && sameScript(udt, script);
  });
  return match ?? null;
};

export const scriptsEqual = sameScript;
