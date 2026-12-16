import { getLockBalances, type OnChainBalances } from '../../ckb/client.js';
import { ASSET_SYMBOLS, type AssetSymbol } from '../../config/assets.js';
import { config } from '../../config/index.js';
import { CHANNEL_POLICIES, KNOWN_PEERS, type ChannelPeer } from '../../config/liquidity.js';
import {
  abandonChannel,
  connectPeer,
  getNetworkGraph,
  getNodeInfo,
  isFiberError,
  listChannels,
  listConnectedPeers,
  openChannel,
  type FiberChannel,
  type NetworkGraph,
} from '../../fiber/client.js';
import { logger } from '../../utils/logger.js';
import { toBaseUnits, toDisplay } from '../../utils/money.js';

/** After asking for a channel, wait this long for it to show up before asking again. */
const OPEN_RETRY_MS = 5 * 60_000;
/** A peer that refused or failed an open is skipped for this long, so the next peer gets a turn. */
const PEER_COOLDOWN_MS = 15 * 60_000;
/** A peer we asked the node to dial that is still not connected after this is treated as down. */
const CONNECT_TIMEOUT_MS = 90_000;
/** How many graph-discovered peers to consider per asset, best connected first. */
const MAX_DISCOVERED_PEERS = 5;
/** An open that never got past negotiation (peer silent or refusing) is abandoned after this. */
const STUCK_NEGOTIATION_MS = 15 * 60_000;
/** On-chain CKB a UDT channel locks besides the token: the per-side reserve plus change and fees. */
const CKB_FOR_UDT_CHANNEL = toBaseUnits('600', 'CKB');
/** On-chain CKB a CKB channel needs on top of its funding amount: change cell and fees. */
const CKB_FOR_CKB_CHANNEL = toBaseUnits('200', 'CKB');

export type LiquidityStatus = 'healthy' | 'opening' | 'connecting' | 'unfunded' | 'failing';

export interface AssetLiquidity {
  asset: AssetSymbol;
  status: LiquidityStatus;
  /** Display units we can send now over ready public channels. */
  outbound: string;
  /** Display units we can receive now over ready public channels. */
  inbound: string;
  /** Display units: the largest single deposit an outside payer can send now (one channel's room). */
  canReceive: string;
  /** True when canReceive is below the policy's minInbound: outside deposits will start failing. */
  receivingLow: boolean;
  readyChannels: number;
  detail: string;
}

export interface LiquidityReport {
  checkedAt: Date;
  assets: AssetLiquidity[];
}

const lastOpenAt = new Map<AssetSymbol, number>();
const peerCooldownUntil = new Map<string, number>();
/** When we last asked the node to dial a peer, by pubkey; cleared once it connects. */
const connectRequestedAt = new Map<string, number>();
let lastReport: LiquidityReport | null = null;

/** The keeper's latest view, for health checks; null before its first run. */
export const getLiquidityReport = (): LiquidityReport | null => lastReport;

const sum = (values: bigint[]): bigint => values.reduce((total, value) => total + value, 0n);

const max = (values: bigint[]): bigint => values.reduce((top, value) => (value > top ? value : top), 0n);

/** Largest single payment receivable now: a payment must fit in one channel's remote balance. */
const largestReceivable = (channels: FiberChannel[], asset: AssetSymbol, includePrivate: boolean): bigint =>
  max(
    channels
      .filter((c) => c.asset === asset && c.status === 'ready' && c.enabled && (includePrivate || c.isPublic))
      .map((c) => c.remoteBalance),
  );

/**
 * The most the node can receive in `asset` in one payment right now. Public channels only, unless
 * private ones (e.g. to a local test payer) should count too.
 */
export const maxReceivable = async (asset: AssetSymbol, includePrivate: boolean): Promise<bigint> =>
  largestReceivable(await listChannels(), asset, includePrivate);

const cooldownKey = (asset: AssetSymbol, peer: ChannelPeer): string => `${asset}:${peer.pubkey}`;

const reasonOf = (err: unknown): string =>
  isFiberError(err) ? err.rpcMessage : err instanceof Error ? err.message : String(err);

/** Reads the network graph at most once per pass, and only if something needs it. */
const lazyGraph = (): (() => Promise<NetworkGraph | null>) => {
  let graph: Promise<NetworkGraph | null> | undefined;
  return () => {
    graph ??= getNetworkGraph().catch((err: unknown) => {
      logger.error({ reason: reasonOf(err) }, 'Could not read the network graph');
      return null;
    });
    return graph;
  };
};

const TCP_ADDRESS = /^\/(ip4|dns4|ip6|dns6)\/[^/]+\/tcp\/\d+\/p2p\/\w+$/;

/** A plain TCP multiaddr the node can dial (websocket and onion addresses are skipped), IPv4 first. */
const dialAddress = (addresses: string[]): string | null => {
  const tcp = addresses.filter((address) => TCP_ADDRESS.test(address));
  return tcp.find((address) => /^\/(ip4|dns4)\//.test(address)) ?? tcp[0] ?? null;
};

const shortKey = (pubkey: string): string => `${pubkey.slice(0, 8)}…`;

/**
 * Public nodes that would auto-accept this channel, best connected in the asset first. Bootnodes
 * are skipped: they are for discovery only and do not accept channels.
 */
const discoverPeers = (
  asset: AssetSymbol,
  amount: bigint,
  graph: NetworkGraph,
  ownPubkey: string,
): ChannelPeer[] =>
  graph.nodes
    .flatMap((node) => {
      const minimum = node.autoAcceptMin[asset];
      const address = dialAddress(node.addresses);
      const usable =
        node.pubkey !== ownPubkey &&
        !config.channelKeeper.blocklist.has(node.pubkey) &&
        !/bootnode/i.test(node.name) &&
        minimum !== undefined &&
        minimum <= amount &&
        address !== null;
      if (!usable) return [];
      const channels = graph.channelCounts.get(node.pubkey)?.[asset] ?? 0;
      const peer: ChannelPeer = { name: node.name || shortKey(node.pubkey), pubkey: node.pubkey, address };
      return [{ peer, channels, announcedAt: node.announcedAt.getTime() }];
    })
    .sort((a, b) => b.channels - a.channels || b.announcedAt - a.announcedAt)
    .slice(0, MAX_DISCOVERED_PEERS)
    .map(({ peer }) => peer);

/** Preferred peers first, then (if enabled) discovered ones; blocklisted peers never. */
const candidatePeers = async (
  asset: AssetSymbol,
  amount: bigint,
  graph: () => Promise<NetworkGraph | null>,
  ownPubkey: string,
): Promise<ChannelPeer[]> => {
  const preferred = CHANNEL_POLICIES[asset].preferredPeers.filter(
    (peer) => !config.channelKeeper.blocklist.has(peer.pubkey),
  );
  if (!config.channelKeeper.discovery) return preferred;
  const network = await graph();
  if (!network) return preferred;
  const known = new Set(preferred.map((peer) => peer.pubkey));
  return [
    ...preferred,
    ...discoverPeers(asset, amount, network, ownPubkey).filter((p) => !known.has(p.pubkey)),
  ];
};

/**
 * Redials peers of our public channels that dropped. A channel whose peer stays away is force-closed
 * by the node after ~5 minutes of failed recovery, which is how the SUSD route was lost on 2026-12-16.
 */
const reconnectPeers = async (
  channels: FiberChannel[],
  connected: Set<string>,
  graph: () => Promise<NetworkGraph | null>,
): Promise<void> => {
  const pubkeys = new Set(
    channels.filter((c) => c.isPublic && c.status !== 'closed').map((c) => c.peerPubkey),
  );
  for (const pubkey of pubkeys) {
    if (connected.has(pubkey)) continue;
    // Peers we did not configure (e.g. discovered ones) are found by their announced address.
    const known = KNOWN_PEERS.get(pubkey);
    const node = known ? undefined : (await graph())?.nodes.find((n) => n.pubkey === pubkey);
    const address = known?.address ?? (node ? dialAddress(node.addresses) : null);
    const name = known?.name ?? node?.name ?? shortKey(pubkey);
    if (!address) {
      logger.error({ peer: name }, 'Channel peer is disconnected and has no dialable address');
      continue;
    }
    try {
      await connectPeer(address);
      logger.warn({ peer: name }, 'Channel peer was disconnected; reconnecting');
    } catch (err) {
      logger.error({ peer: name, reason: reasonOf(err) }, 'Could not reconnect channel peer');
    }
  }
};

const abandonStuck = async (opening: FiberChannel[]): Promise<FiberChannel[]> => {
  const alive: FiberChannel[] = [];
  for (const channel of opening) {
    const stuck =
      channel.state === 'NegotiatingFunding' &&
      !channel.isAcceptor &&
      Date.now() - channel.createdAt.getTime() > STUCK_NEGOTIATION_MS;
    if (!stuck) {
      alive.push(channel);
      continue;
    }
    try {
      await abandonChannel(channel.channelId);
      logger.warn(
        { asset: channel.asset, peer: channel.peerPubkey },
        'Abandoned a channel stuck in negotiation',
      );
    } catch (err) {
      logger.error({ asset: channel.asset, reason: reasonOf(err) }, 'Could not abandon a stuck channel');
      alive.push(channel);
    }
  }
  return alive;
};

/** How much a new channel can lock, or why the wallet cannot fund one. */
const fundingFor = (
  asset: AssetSymbol,
  wallet: OnChainBalances,
): { amount: bigint } | { shortBy: string } => {
  const policy = CHANNEL_POLICIES[asset];
  const target = toBaseUnits(policy.fundingAmount, asset);
  const minimum = toBaseUnits(policy.minFunding, asset);
  if (asset === 'CKB') {
    const amount = [target, wallet.freeCkb - CKB_FOR_CKB_CHANNEL].reduce((a, b) => (a < b ? a : b));
    if (amount < minimum)
      return { shortBy: `needs ${toDisplay(minimum + CKB_FOR_CKB_CHANNEL, 'CKB')} CKB on chain` };
    return { amount };
  }
  if (wallet.freeCkb < CKB_FOR_UDT_CHANNEL)
    return {
      shortBy: `needs ${toDisplay(CKB_FOR_UDT_CHANNEL, 'CKB')} free CKB on chain for the channel reserve`,
    };
  const held = wallet.assets[asset];
  const amount = held < target ? held : target;
  if (amount < minimum)
    return {
      shortBy: `needs at least ${policy.minFunding} ${asset} on chain (has ${toDisplay(held, asset)})`,
    };
  return { amount };
};

const coolDown = (asset: AssetSymbol, peer: ChannelPeer, now: number): void => {
  peerCooldownUntil.set(cooldownKey(asset, peer), now + PEER_COOLDOWN_MS);
};

/**
 * Makes sure the peer is connected. Dialing is asynchronous, so a first call only starts it; a peer
 * still not connected CONNECT_TIMEOUT_MS later is treated as down and cooled down.
 */
const ensureConnected = async (
  asset: AssetSymbol,
  peer: ChannelPeer,
  connected: Set<string>,
  now: number,
): Promise<'connected' | 'connecting' | 'down'> => {
  if (connected.has(peer.pubkey)) {
    connectRequestedAt.delete(peer.pubkey);
    return 'connected';
  }
  const requestedAt = connectRequestedAt.get(peer.pubkey);
  if (requestedAt !== undefined && now - requestedAt > CONNECT_TIMEOUT_MS) {
    connectRequestedAt.delete(peer.pubkey);
    coolDown(asset, peer, now);
    logger.warn({ asset, peer: peer.name }, 'Peer did not connect; treating it as down and trying the next');
    return 'down';
  }
  if (requestedAt !== undefined) return 'connecting';
  try {
    await connectPeer(peer.address);
    connectRequestedAt.set(peer.pubkey, now);
    return 'connecting';
  } catch (err) {
    coolDown(asset, peer, now);
    logger.error({ asset, peer: peer.name, reason: reasonOf(err) }, 'Could not connect to channel peer');
    return 'down';
  }
};

const openWithFirstAvailablePeer = async (
  asset: AssetSymbol,
  amount: bigint,
  connected: Set<string>,
  candidates: ChannelPeer[],
): Promise<{ status: LiquidityStatus; detail: string }> => {
  const now = Date.now();
  const peers = candidates.filter((peer) => (peerCooldownUntil.get(cooldownKey(asset, peer)) ?? 0) <= now);
  if (peers.length === 0)
    return { status: 'failing', detail: 'no reachable peer accepts this channel right now; retrying later' };
  for (const peer of peers) {
    const connection = await ensureConnected(asset, peer, connected, now);
    if (connection === 'down') continue;
    if (connection === 'connecting') return { status: 'connecting', detail: `connecting to ${peer.name}` };
    try {
      await openChannel({ peerPubkey: peer.pubkey, asset, fundingAmount: amount });
      lastOpenAt.set(asset, now);
      logger.info({ asset, peer: peer.name, amount: toDisplay(amount, asset) }, 'Opening a public channel');
      return { status: 'opening', detail: `opening ${toDisplay(amount, asset)} ${asset} with ${peer.name}` };
    } catch (err) {
      coolDown(asset, peer, now);
      logger.error(
        { asset, peer: peer.name, reason: reasonOf(err) },
        'Channel open failed; trying the next peer',
      );
    }
  }
  return { status: 'failing', detail: 'no peer accepted a channel; retrying later' };
};

/**
 * Who the keeper would ask for a new channel in this asset, in order, with any current cool-down.
 * Read-only (reads node_info and the graph), for scripts and diagnostics.
 */
export const previewChannelCandidates = async (
  asset: AssetSymbol,
): Promise<{ peer: ChannelPeer; preferred: boolean; coolingDown: boolean }[]> => {
  const info = await getNodeInfo();
  const amount = toBaseUnits(CHANNEL_POLICIES[asset].fundingAmount, asset);
  const preferred = new Set(CHANNEL_POLICIES[asset].preferredPeers.map((peer) => peer.pubkey));
  const now = Date.now();
  return (await candidatePeers(asset, amount, lazyGraph(), info.pubkey)).map((peer) => ({
    peer,
    preferred: preferred.has(peer.pubkey),
    coolingDown: (peerCooldownUntil.get(cooldownKey(asset, peer)) ?? 0) > now,
  }));
};

/** Logs an asset only when its status changes, so a steady state stays quiet. */
const logChanges = (report: LiquidityReport): void => {
  for (const current of report.assets) {
    const previous = lastReport?.assets.find((a) => a.asset === current.asset);
    const fields = {
      asset: current.asset,
      outbound: current.outbound,
      inbound: current.inbound,
      canReceive: current.canReceive,
      detail: current.detail,
    };
    if (previous?.receivingLow !== current.receivingLow) {
      if (current.receivingLow)
        logger.error(
          fields,
          `Receiving room low: ${current.asset} deposits above ${current.canReceive} from outside payers will fail. ` +
            `Send some ${current.asset} out through a public channel or get a peer to open an inbound channel.`,
        );
      else if (previous) logger.info(fields, `Receiving room restored for ${current.asset}`);
    }
    if (previous?.status === current.status && previous.detail === current.detail) continue;
    if (current.status === 'healthy') logger.info(fields, 'Channel liquidity ready');
    else if (current.status === 'unfunded' || current.status === 'failing')
      logger.error(fields, `Channel liquidity ${current.status}: sends in ${current.asset} may fail`);
    else logger.warn(fields, `Channel liquidity ${current.status}`);
  }
};

/**
 * One pass of the channel keeper: for every asset, make sure a ready public channel has at least
 * the policy's outbound liquidity, opening a new one from the node's on-chain wallet when it doesn't.
 */
export const maintainChannels = async (): Promise<LiquidityReport> => {
  const [info, channels, connected] = await Promise.all([
    getNodeInfo(),
    listChannels(),
    listConnectedPeers(),
  ]);
  const graph = lazyGraph();
  await reconnectPeers(channels, connected, graph);
  let wallet: OnChainBalances | undefined;
  const assets: AssetLiquidity[] = [];
  // One funding at a time: concurrent funding txs pick the same wallet cells and all but one fail
  // ("capacity not enough"). Wait while any of our channels is still being funded.
  let fundingBusy = channels.some((c) => c.status === 'opening' && !c.isAcceptor);

  for (const asset of ASSET_SYMBOLS) {
    const policy = CHANNEL_POLICIES[asset];
    const mine = channels.filter((c) => c.isPublic && c.asset === asset);
    const ready = mine.filter((c) => c.status === 'ready' && c.enabled);
    const outbound = sum(ready.map((c) => c.localBalance));
    const inbound = sum(ready.map((c) => c.remoteBalance));
    const opening = await abandonStuck(mine.filter((c) => c.status === 'opening'));
    const canReceive = largestReceivable(channels, asset, false);
    const base = {
      asset,
      outbound: toDisplay(outbound, asset),
      inbound: toDisplay(inbound, asset),
      canReceive: toDisplay(canReceive, asset),
      receivingLow: canReceive < toBaseUnits(policy.minInbound, asset),
      readyChannels: ready.length,
    };

    if (outbound >= toBaseUnits(policy.minOutbound, asset)) {
      assets.push({ ...base, status: 'healthy', detail: 'ready' });
      continue;
    }
    if (opening.length > 0) {
      assets.push({ ...base, status: 'opening', detail: `channel ${opening[0]?.state ?? 'opening'}` });
      continue;
    }
    if (Date.now() - (lastOpenAt.get(asset) ?? 0) < OPEN_RETRY_MS) {
      assets.push({ ...base, status: 'opening', detail: 'waiting for the requested channel' });
      continue;
    }

    if (fundingBusy) {
      assets.push({ ...base, status: 'opening', detail: 'queued behind another channel being funded' });
      continue;
    }
    wallet ??= await getLockBalances(info.fundingLock);
    const funding = fundingFor(asset, wallet);
    if ('shortBy' in funding) {
      assets.push({ ...base, status: 'unfunded', detail: funding.shortBy });
      continue;
    }
    const candidates = await candidatePeers(asset, funding.amount, graph, info.pubkey);
    const result = await openWithFirstAvailablePeer(asset, funding.amount, connected, candidates);
    if (result.status === 'opening') fundingBusy = true;
    assets.push({ ...base, ...result });
  }

  const report = { checkedAt: new Date(), assets };
  logChanges(report);
  lastReport = report;
  return report;
};
