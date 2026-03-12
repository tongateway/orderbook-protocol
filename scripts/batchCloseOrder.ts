import { Address } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Order } from '../wrappers/Order';
import { GAS_ORDER_CLOSE_ORDER, GAS_EXCESS } from '../tests/Helper';
import { fetchOrders } from './helpers/api';

/**
 * Batch close all deployed orders for the connected wallet.
 *
 * Uses the Blueprint provider (tonkeeper / wallet connect).
 *
 * Flow:
 * 1. Get the connected wallet address
 * 2. Fetch all deployed orders for that address from api.open4dev.xyz
 * 3. Send CloseOrder to each one (sequentially)
 *
 * Usage:
 *   npx blueprint run batchCloseOrder
 */
export async function run(provider: NetworkProvider) {
    const walletAddress = provider.sender().address;
    if (!walletAddress) {
        throw new Error('Wallet address is not available. Connect a wallet first.');
    }

    const rawAddress = walletAddress.toRawString();
    console.log(`\nWallet: ${rawAddress}`);
    console.log('Fetching deployed orders from API...\n');

    const orders = await fetchOrders(rawAddress);

    if (orders.length === 0) {
        console.log('No deployed orders found. Nothing to close.');
        return;
    }

    console.log(`Found ${orders.length} deployed order(s):\n`);
    for (const o of orders) {
        console.log(`  #${o.id}  ${o.raw_address}  amount=${o.amount}`);
    }
    console.log('');

    let success = 0;
    let failed = 0;

    for (const o of orders) {
        try {
            const orderAddress = Address.parseRaw(o.raw_address);
            const order = provider.open(Order.createFromAddress(orderAddress));

            await order.sendCloseOrder(
                provider.sender(),
                GAS_ORDER_CLOSE_ORDER + GAS_EXCESS,
            );

            console.log(`✓ Close sent: order #${o.id} (${o.raw_address})`);
            success++;
        } catch (err: any) {
            console.error(`✗ Failed to close order #${o.id}: ${err.message}`);
            failed++;
        }
    }

    console.log(`\nDone. Success: ${success}, Failed: ${failed}`);
}
