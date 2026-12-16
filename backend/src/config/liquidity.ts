import type { AssetSymbol } from './assets.js';

export interface ChannelPeer {
  name: string;
  /** Without 0x, lowercase, as the node reports it. */
  pubkey: string;
  /** Multiaddr used to (re)connect; the node cannot resolve a pubkey alone without synced gossip. */
  address: string;
}

export interface ChannelPolicy {
  /** Display units. A new public channel is opened when ready outbound liquidity falls below this. */
  minOutbound: string;
  /** Display units: how much of the node's on-chain balance a new channel locks. */
  fundingAmount: string;
  /** Display units: the smallest channel worth opening (and the peers' auto-accept minimum). */
  minFunding: string;
  /**
   * Display units. Below this much receiving room in one public channel, the keeper reports it:
   * deposits from outside payers larger than the room cannot arrive. Only peers (or our own
   * payments out) can create receiving room, so the keeper alerts rather than acts.
   */
  minInbound: string;
  /**
   * Tried first, in order. When all are down or refusing (or the list is empty), the keeper falls
   * back to peers discovered from the network graph. A peer that fails is skipped for a cool-down.
   */
  preferredPeers: ChannelPeer[];
}

const CKBA_NODE_1: ChannelPeer = {
  name: 'CkbaNode-1 (bottle)',
  pubkey: '02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71',
  address: '/ip4/18.162.235.225/tcp/8119/p2p/QmXen3eUHhywmutEzydCsW4hXBoeVmdET2FJvMX69XJ1Eo',
};

const CKBA_NODE_2: ChannelPeer = {
  name: 'CkbaNode-2 (bracer)',
  pubkey: '0291a6576bd5a94bd74b27080a48340875338fff9f6d6361fe6b8db8d0d1912fcc',
  address: '/ip4/18.163.221.211/tcp/8119/p2p/QmbKyzq9qUmymW2Gi8Zq7kKVpPiNA1XUJ6uMvsUC4F3p89',
};

const SUSD_PUDGE_HUB: ChannelPeer = {
  name: 'susd-pudge-hub',
  pubkey: '027a390eaf76e656bac0778a76687b737946c465c0883298f2b29d0b4bae213ef0',
  address: '/ip4/143.198.77.158/tcp/8228/p2p/QmNb3v9r2ewLpb5LQM2eQz57gR2CZrKgy12SWg3XroEon1',
};

const SUSD_NODE_2: ChannelPeer = {
  name: 'susd node 03a5d900',
  pubkey: '03a5d9005650de10ab853007a1b89095abc214d49e0dd8b1e7d84c20620dbf049d',
  address: '/ip4/143.198.59.134/tcp/8228/p2p/QmVr4Le9KTA75La8UQFpmSsFcp1zfn5UtHu4DXeBwjYpN6',
};

/**
 * Channel keeper settings per asset. The preferred peers are a known-good starting point picked
 * from graph_nodes (2026-12-16); they are not required, as the keeper discovers others when they fail.
 * Minimums follow their auto_accept amounts (CKB 400, RUSD 20, cWBTC 10, SUSD any).
 */
export const CHANNEL_POLICIES: Record<AssetSymbol, ChannelPolicy> = {
  CKB: {
    minOutbound: '200',
    fundingAmount: '1000',
    minFunding: '500',
    minInbound: '50',
    preferredPeers: [CKBA_NODE_1, CKBA_NODE_2],
  },
  RUSD: {
    minOutbound: '5',
    fundingAmount: '50',
    minFunding: '20',
    minInbound: '5',
    preferredPeers: [CKBA_NODE_1, CKBA_NODE_2],
  },
  SUSD: {
    minOutbound: '20',
    fundingAmount: '200',
    minFunding: '10',
    minInbound: '20',
    preferredPeers: [SUSD_PUDGE_HUB, SUSD_NODE_2],
  },
  cWBTC: {
    minOutbound: '2',
    fundingAmount: '20',
    minFunding: '10',
    minInbound: '1',
    preferredPeers: [CKBA_NODE_1, CKBA_NODE_2],
  },
};

/** All peers the keeper knows how to reach, by pubkey. */
export const KNOWN_PEERS = new Map(
  Object.values(CHANNEL_POLICIES)
    .flatMap((policy) => policy.preferredPeers)
    .map((peer) => [peer.pubkey, peer] as const),
);
