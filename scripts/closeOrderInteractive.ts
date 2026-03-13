import { Address } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Order } from '../wrappers/Order';
import { GAS_ORDER_CLOSE_ORDER, GAS_EXCESS } from '../tests/Helper';
import { fetchOrders, fetchVaults, ApiOrder, ApiVault } from './helpers/api';

/**
 * Interactive order closing script with terminal UI.
 *
 * Features:
 *   - Fetches your deployed orders from api.open4dev.xyz
 *   - Maps vault IDs to token symbols via TON API
 *   - Displays orders in a formatted table
 *   - Lets you choose which order to close (or close all)
 *   - Sends CloseOrder transaction via Blueprint provider
 *
 * Usage: npx blueprint run closeOrderInteractive
 */

const TONAPI_BASE = 'https://tonapi.io';
const PRICE_PRECISION = 10n ** 18n;

// ─── Types ──────────────────────────────────────────────────────────────

interface TokenInfo {
    symbol: string;
    name: string;
    decimals: number;
    minterAddress: string; // raw "0:..." or "TON"
    vaultAddress: string;  // raw "0:..."
    vaultId: number;
    type: 'ton' | 'jetton';
}

interface JettonBalance {
    symbol: string;
    name: string;
    decimals: number;
    balance: bigint;
    minterAddress: string;
    walletAddress: string;
}

// ─── TON API helpers ────────────────────────────────────────────────────

async function fetchTonBalance(rawAddress: string): Promise<bigint> {
    const res = await fetch(`${TONAPI_BASE}/v2/accounts/${rawAddress}`);
    if (!res.ok) throw new Error(`TON API error: ${res.status}`);
    const data = await res.json();
    return BigInt(data.balance);
}

async function fetchJettonBalances(rawAddress: string): Promise<JettonBalance[]> {
    const res = await fetch(`${TONAPI_BASE}/v2/accounts/${rawAddress}/jettons`);
    if (!res.ok) throw new Error(`TON API error: ${res.status}`);
    const data = await res.json();
    return (data.balances ?? []).map((b: any) => ({
        symbol: b.jetton.symbol ?? '???',
        name: b.jetton.name ?? 'Unknown',
        decimals: b.jetton.decimals ?? 9,
        balance: BigInt(b.balance),
        minterAddress: b.jetton.address,
        walletAddress: b.wallet_address.address,
    }));
}

// ─── Formatting helpers ─────────────────────────────────────────────────

function formatAmount(amount: bigint | number, decimals: number): string {
    const raw = typeof amount === 'number' ? BigInt(amount) : amount;
    const divisor = 10n ** BigInt(decimals);
    const whole = raw / divisor;
    const frac = raw % divisor;
    if (frac === 0n) return whole.toString();
    const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
    return `${whole}.${fracStr}`;
}

function padRight(str: string, len: number): string {
    return str.length >= len ? str : str + ' '.repeat(len - str.length);
}

function padLeft(str: string, len: number): string {
    return str.length >= len ? str : ' '.repeat(len - str.length) + str;
}

function shortenAddress(addr: string): string {
    if (addr.length < 16) return addr;
    return addr.slice(0, 6) + '...' + addr.slice(-4);
}

/**
 * Convert on-chain priceRate to human-readable string.
 *
 * priceRate = humanRate * 10^(18 + receiveDecimals - sellDecimals)
 * humanRate = priceRate / 10^(18 + receiveDecimals - sellDecimals)
 */
function formatPriceRate(rate: bigint, sellDecimals: number, receiveDecimals: number): string {
    const exponent = 18 + receiveDecimals - sellDecimals;
    const divisor = 10n ** BigInt(exponent);
    const whole = rate / divisor;
    const frac = rate % divisor;
    if (frac < 0n) return '0';
    if (frac === 0n) return whole.toString();
    const fracStr = frac.toString().padStart(exponent, '0').replace(/0+$/, '');
    const display = fracStr.slice(0, 6);
    return display ? `${whole}.${display}` : whole.toString();
}

function formatSlippage(slippage: number): string {
    const pct = (slippage / 1e9) * 100;
    return `${pct.toFixed(2)}%`;
}

function formatDate(dateStr: string): string {
    try {
        const d = new Date(dateStr);
        return d.toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return dateStr;
    }
}

// ─── Display functions ──────────────────────────────────────────────────

function displayOrders(
    ui: { write: (msg: string) => void },
    orders: ApiOrder[],
    vaultMap: Map<number, TokenInfo>,
) {
    ui.write('\n╔════════════════════════════════════════════════════════════════════════════════════╗');
    ui.write('║                              YOUR DEPLOYED ORDERS                                ║');
    ui.write('╠════╤═══════════════╤══════════════════╤══════════════════╤═══════════╤════════════╣');
    ui.write('║  # │     Pair      │      Amount      │    Price Rate    │  Slippage │  Created   ║');
    ui.write('╠════╪═══════════════╪══════════════════╪══════════════════╪═══════════╪════════════╣');

    orders.forEach((o, idx) => {
        const fromToken = vaultMap.get(o.vault_id);
        const toToken = vaultMap.get(o.opposite_vault_id);

        const pair = `${fromToken?.symbol ?? '?'}→${toToken?.symbol ?? '?'}`;

        const amt = fromToken
            ? formatAmount(BigInt(o.amount), fromToken.decimals)
            : String(o.amount);

        const rate = fromToken && toToken
            ? formatPriceRate(BigInt(o.price_rate), fromToken.decimals, toToken.decimals)
            : String(o.price_rate);

        const slip = formatSlippage(o.slippage);
        const date = formatDate(o.created_at);

        const num = padLeft(String(idx + 1), 2);

        ui.write(
            `║ ${num} │ ${padRight(pair, 13)} │ ${padLeft(amt, 16)} │ ${padLeft(rate, 16)} │ ${padLeft(slip, 9)} │ ${padRight(date, 10)} ║`,
        );
    });

    ui.write('╚════╧═══════════════╧══════════════════╧══════════════════╧═══════════╧════════════╝');
}

function displayOrderDetails(
    ui: { write: (msg: string) => void },
    order: ApiOrder,
    vaultMap: Map<number, TokenInfo>,
) {
    const fromToken = vaultMap.get(order.vault_id);
    const toToken = vaultMap.get(order.opposite_vault_id);

    const pair = `${fromToken?.symbol ?? '?'} → ${toToken?.symbol ?? '?'}`;
    const amt = fromToken
        ? formatAmount(BigInt(order.amount), fromToken.decimals) + ' ' + fromToken.symbol
        : String(order.amount);
    const initialAmt = fromToken
        ? formatAmount(BigInt(order.initial_amount), fromToken.decimals) + ' ' + fromToken.symbol
        : String(order.initial_amount);
    const rate = fromToken && toToken
        ? formatPriceRate(BigInt(order.price_rate), fromToken.decimals, toToken.decimals)
        : String(order.price_rate);
    const slip = formatSlippage(order.slippage);

    // Calculate expected receive
    const expectedReceive = fromToken && toToken
        ? formatAmount(
              (BigInt(order.amount) * BigInt(order.price_rate)) / PRICE_PRECISION,
              toToken.decimals,
          ) + ' ' + toToken.symbol
        : '?';

    ui.write('\n┌────────────────────────────────────────────────────────────┐');
    ui.write(`│  ORDER DETAILS                                             │`);
    ui.write('├────────────────────────────────────────────────────────────┤');
    ui.write(`│  Pair:           ${padRight(pair, 41)}│`);
    ui.write(`│  Amount:         ${padRight(amt, 41)}│`);
    ui.write(`│  Initial Amount: ${padRight(initialAmt, 41)}│`);
    ui.write(`│  Price Rate:     ${padRight(`1 ${fromToken?.symbol ?? '?'} = ${rate} ${toToken?.symbol ?? '?'}`, 41)}│`);
    ui.write(`│  Expected:       ~${padRight(expectedReceive, 40)}│`);
    ui.write(`│  Slippage:       ${padRight(slip, 41)}│`);
    ui.write(`│  Fee:            ${padRight(`${order.fee_num}/${order.fee_denom} provider, ${order.matcher_fee_num}/${order.matcher_fee_denom} matcher`, 41)}│`);
    ui.write(`│  Status:         ${padRight(order.status, 41)}│`);
    ui.write(`│  Created:        ${padRight(formatDate(order.created_at), 41)}│`);
    ui.write(`│  Address:        ${padRight(shortenAddress(order.raw_address), 41)}│`);
    ui.write('└────────────────────────────────────────────────────────────┘');
}

// ─── Main script ────────────────────────────────────────────────────────

export async function run(provider: NetworkProvider) {
    const ui = provider.ui();
    const sender = provider.sender();
    const walletAddress = sender.address;

    if (!walletAddress) {
        ui.write('❌ Wallet address not available. Connect a wallet first.');
        return;
    }

    const rawAddress = walletAddress.toRawString();

    ui.write('\n🗑️  Open4Dev Order Book — Close Order');
    ui.write(`   Wallet: ${walletAddress.toString()}`);

    // ─── Step 1: Fetch orders & vaults in parallel ──────────────────────

    ui.setActionPrompt('Fetching your orders and vaults...');

    const [deployedOrders, vaults, jettonBalances] = await Promise.all([
        fetchOrders(rawAddress, 'deployed'),
        fetchVaults(),
        fetchJettonBalances(rawAddress),
    ]);

    ui.clearActionPrompt();

    // ─── Step 2: Build vault → token map ────────────────────────────────

    const vaultMap = new Map<number, TokenInfo>();

    for (const v of vaults) {
        const jb = v.JettonMinterAddress
            ? jettonBalances.find(j => j.minterAddress === v.JettonMinterAddress)
            : null;

        const token: TokenInfo = {
            symbol: v.Type === 'ton'
                ? 'TON'
                : jb?.symbol ?? shortenAddress(v.JettonMinterAddress ?? ''),
            name: v.Type === 'ton' ? 'Toncoin' : jb?.name ?? 'Unknown Jetton',
            decimals: v.Type === 'ton' ? 9 : jb?.decimals ?? 9,
            minterAddress: v.JettonMinterAddress ?? 'TON',
            vaultAddress: v.RawAddress,
            vaultId: v.ID,
            type: v.Type as 'ton' | 'jetton',
        };
        vaultMap.set(v.ID, token);
    }

    // Resolve missing jetton symbols via TON API
    for (const [, token] of vaultMap) {
        if (token.type === 'jetton' && token.symbol === shortenAddress(token.minterAddress)) {
            try {
                const res = await fetch(`${TONAPI_BASE}/v2/jettons/${token.minterAddress}`);
                if (res.ok) {
                    const data = await res.json();
                    token.symbol = data.metadata?.symbol ?? token.symbol;
                    token.name = data.metadata?.name ?? token.name;
                    token.decimals = parseInt(data.metadata?.decimals ?? '9');
                }
            } catch {}
        }
    }

    // ─── Step 3: Check for orders ───────────────────────────────────────

    if (deployedOrders.length === 0) {
        ui.write('\n📭 No deployed orders found. Nothing to close.');
        return;
    }

    // ─── Step 4: Display orders table ───────────────────────────────────

    displayOrders(ui, deployedOrders, vaultMap);
    ui.write(`\n  Total: ${deployedOrders.length} deployed order(s)\n`);

    // ─── Step 5: Choose action ──────────────────────────────────────────

    type CloseAction = { label: string; mode: 'single' | 'all' };
    const actions: CloseAction[] = [
        { label: 'Close a specific order', mode: 'single' },
        { label: 'Close ALL deployed orders', mode: 'all' },
    ];

    const action = await ui.choose(
        'What would you like to do?',
        actions,
        (a) => a.label,
    );

    if (action.mode === 'single') {
        // ─── Close single order ─────────────────────────────────────

        // Build display options for each order
        type OrderOption = { order: ApiOrder; display: string };
        const orderOptions: OrderOption[] = deployedOrders.map((o, idx) => {
            const fromToken = vaultMap.get(o.vault_id);
            const toToken = vaultMap.get(o.opposite_vault_id);
            const pair = `${fromToken?.symbol ?? '?'} → ${toToken?.symbol ?? '?'}`;
            const amt = fromToken
                ? formatAmount(BigInt(o.amount), fromToken.decimals)
                : String(o.amount);
            return {
                order: o,
                display: `#${idx + 1}  ${padRight(pair, 14)} amount: ${padLeft(amt, 14)}  (${shortenAddress(o.raw_address)})`,
            };
        });

        const selected = await ui.choose(
            'Select order to close:',
            orderOptions,
            (opt) => opt.display,
        );

        // Show details of selected order
        displayOrderDetails(ui, selected.order, vaultMap);

        // Confirm
        const confirmed = await ui.prompt('Close this order?');
        if (!confirmed) {
            ui.write('Cancelled.');
            return;
        }

        // Send close transaction
        ui.setActionPrompt('Sending close order transaction...');

        try {
            const orderAddress = Address.parseRaw(selected.order.raw_address);
            const order = provider.open(Order.createFromAddress(orderAddress));

            await order.sendCloseOrder(sender, GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);

            ui.clearActionPrompt();
            ui.write(`\n✅ Close order transaction sent!`);
            ui.write(`   Order: ${shortenAddress(selected.order.raw_address)}`);
        } catch (err: any) {
            ui.clearActionPrompt();
            ui.write(`\n❌ Failed to close order: ${err.message}`);
        }

    } else {
        // ─── Close all orders ───────────────────────────────────────

        ui.write(`\n⚠️  You are about to close ${deployedOrders.length} order(s).`);
        ui.write('   Each order will require a separate wallet confirmation.\n');

        const confirmed = await ui.prompt(`Close all ${deployedOrders.length} orders?`);
        if (!confirmed) {
            ui.write('Cancelled.');
            return;
        }

        let success = 0;
        let failed = 0;

        for (let i = 0; i < deployedOrders.length; i++) {
            const o = deployedOrders[i];
            const fromToken = vaultMap.get(o.vault_id);
            const toToken = vaultMap.get(o.opposite_vault_id);
            const pair = `${fromToken?.symbol ?? '?'} → ${toToken?.symbol ?? '?'}`;

            ui.setActionPrompt(`Closing order ${i + 1}/${deployedOrders.length} (${pair})...`);

            try {
                const orderAddress = Address.parseRaw(o.raw_address);
                const order = provider.open(Order.createFromAddress(orderAddress));

                await order.sendCloseOrder(sender, GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);

                ui.write(`  ✅ ${i + 1}/${deployedOrders.length}  ${padRight(pair, 14)} ${shortenAddress(o.raw_address)}`);
                success++;
            } catch (err: any) {
                ui.write(`  ❌ ${i + 1}/${deployedOrders.length}  ${padRight(pair, 14)} ${err.message}`);
                failed++;
            }
        }

        ui.clearActionPrompt();

        ui.write('\n╔══════════════════════════════════════════════════════╗');
        ui.write('║                      RESULTS                        ║');
        ui.write('╠══════════════════════════════════════════════════════╣');
        ui.write(`║  Total:     ${padRight(String(deployedOrders.length), 41)}║`);
        ui.write(`║  Success:   ${padRight(String(success), 41)}║`);
        ui.write(`║  Failed:    ${padRight(String(failed), 41)}║`);
        ui.write('╚══════════════════════════════════════════════════════╝');
    }

    ui.write('');
}
