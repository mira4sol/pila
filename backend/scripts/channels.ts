import { getLockBalances } from '../src/ckb/client.js';
import { ASSET_SYMBOLS, type AssetSymbol } from '../src/config/assets.js';
import { KNOWN_PEERS } from '../src/config/liquidity.js';
import { getNodeInfo, listChannels, type FiberChannel } from '../src/fiber/client.js';
import { previewChannelCandidates } from '../src/modules/liquidity/liquidity.service.js';
import { toDisplay } from '../src/utils/money.js';

/**
 * Prints the Fiber node's channels grouped by asset, then per-asset totals on chain and in channels.
 * Read-only: it only calls node_info, list_channels and the CKB indexer.
 *   npm run channels
 */

type Row = Record<string, string>;

const NUMERIC = new Set([
  'Ours (can send)',
  'Theirs (can receive)',
  'Capacity',
  'On chain',
  'In channels',
  'Total',
]);

/** Plain-text table: left-aligned text, right-aligned amounts. */
const printTable = (rows: Row[]): void => {
  const first = rows[0];
  if (!first) {
    console.log('  (none)');
    return;
  }
  const columns = Object.keys(first);
  const widths = columns.map((column) =>
    Math.max(column.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const cell = (column: string, value: string, width: number): string =>
    NUMERIC.has(column) ? value.padStart(width) : value.padEnd(width);
  const line = (values: string[]): string =>
    `  ${values.map((value, i) => cell(columns[i] ?? '', value, widths[i] ?? 0)).join('  │  ')}`;
  console.log(line(columns));
  console.log(`  ${widths.map((width) => '─'.repeat(width)).join('──┼──')}`);
  for (const row of rows) console.log(line(columns.map((column) => row[column] ?? '')));
};

const peerName = (channel: FiberChannel): string => {
  const known = KNOWN_PEERS.get(channel.peerPubkey)?.name;
  const short = `${channel.peerPubkey.slice(0, 8)}…${channel.peerPubkey.slice(-6)}`;
  return known ? `${known} (${short})` : short;
};

const channelRow = (channel: FiberChannel, asset: AssetSymbol): Row => ({
  Peer: peerName(channel),
  Visibility: channel.isPublic ? 'public' : 'private',
  State: channel.enabled ? channel.state : `${channel.state} (disabled)`,
  'Opened by': channel.isAcceptor ? 'peer' : 'us',
  'Ours (can send)': toDisplay(channel.localBalance, asset),
  'Theirs (can receive)': toDisplay(channel.remoteBalance, asset),
  Capacity: toDisplay(channel.localBalance + channel.remoteBalance, asset),
  'Opened (UTC)': channel.createdAt.toISOString().slice(0, 16).replace('T', ' '),
});

const sum = (values: bigint[]): bigint => values.reduce((total, value) => total + value, 0n);

const run = async (): Promise<void> => {
  const info = await getNodeInfo();
  const [channels, onChain] = await Promise.all([listChannels(), getLockBalances(info.fundingLock)]);
  console.log(`Fiber node ${info.pubkey} (fnn ${info.version})\n`);

  for (const asset of ASSET_SYMBOLS) {
    const mine = channels.filter((channel) => channel.asset === asset);
    console.log(`${asset}: ${mine.length} channel(s)`);
    printTable(mine.map((channel) => channelRow(channel, asset)));
    console.log('');
  }

  const unsupported = channels.filter((channel) => channel.asset === null);
  if (unsupported.length > 0)
    console.log(`Plus ${unsupported.length} channel(s) in tokens this app does not support.\n`);

  console.log('Totals (what the node owns; "Theirs" is receiving room, not ours)');
  printTable(
    ASSET_SYMBOLS.map((asset) => {
      const ready = channels.filter((channel) => channel.asset === asset && channel.status === 'ready');
      const inChannels = sum(ready.map((channel) => channel.localBalance));
      return {
        Token: asset,
        'On chain': toDisplay(onChain.assets[asset], asset),
        'In channels': toDisplay(inChannels, asset),
        Total: toDisplay(onChain.assets[asset] + inChannels, asset),
        'Theirs (can receive)': toDisplay(sum(ready.map((channel) => channel.remoteBalance)), asset),
      };
    }),
  );
  console.log('\nOn chain = the node wallet (funds new channels). In channels = our side of ready channels.');

  console.log('\nPeers the channel keeper would ask for a new channel, in order');
  for (const asset of ASSET_SYMBOLS) {
    const candidates = await previewChannelCandidates(asset);
    console.log(`\n${asset}:`);
    printTable(
      candidates.map(({ peer, preferred }, i) => ({
        '#': String(i + 1),
        Peer: peer.name,
        Pubkey: `${peer.pubkey.slice(0, 8)}…${peer.pubkey.slice(-6)}`,
        Source: preferred ? 'preferred (config)' : 'discovered (graph)',
        Address: peer.address,
      })),
    );
  }
};

try {
  await run();
} catch (err) {
  console.error('Could not read channels:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
