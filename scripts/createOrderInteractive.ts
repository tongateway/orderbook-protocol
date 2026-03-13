import { Address, toNano, fromNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { JettonWallet } from '../wrappers/JettonWallet';
import { VaultTon } from '../wrappers/VaultTon';
import { GAS_CREATE_ORDER_JETTON, GAS_CREATE_ORDER_TON, GAS_EXCESS } from '../tests/Helper';
import { fetchVaults, fetchOrders, ApiVault, ApiOrder } from './helpers/api';

/**
 * Interactive order creation script with terminal UI.
 *
 * Features:
 *   - Shows your wallet balances (TON + jettons) via TON API
 *   - Fetches available vaults and maps them to tokens
 *   - Displays the order book for the selected trading pair
 *   - Guides you through order creation step-by-step
 *   - Auto-resolves vault addresses, jetton wallet addresses, minter addresses
 *
 * Usage: npx blueprint run createOrderInteractive
 */

const TONAPI_BASE = 'https://tonapi.io';
const PRICE_PRECISION = 10n ** 18n;
const SLIPPAGE_PRECISION = 10n ** 9n;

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

async function fetchJettonWalletAddress(ownerRaw: string, minterRaw: string): Promise<string> {
    const res = await fetch(
        `${TONAPI_BASE}/v2/blockchain/accounts/${minterRaw}/methods/get_wallet_address?args=${encodeURIComponent(ownerRaw)}`,
    );
    if (!res.ok) throw new Error(`TON API error: ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(`get_wallet_address failed`);
    // decoded.wallet_address contains the address
    const decoded = data.decoded;
    if (decoded?.wallet_address) return decoded.wallet_address;
    throw new Error('Could not decode wallet_address from response');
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

function parseAmount(input: string, decimals: number): bigint {
    const parts = input.trim().split('.');
    const whole = BigInt(parts[0] || '0');
    let frac = 0n;
    if (parts[1]) {
        const fracStr = parts[1].padEnd(decimals, '0').slice(0, decimals);
        frac = BigInt(fracStr);
    }
    return whole * 10n ** BigInt(decimals) + frac;
}

function padRight(str: string, len: number): string {
    return str.length >= len ? str : str + ' '.repeat(len - str.length);
}

function padLeft(str: string, len: number): string {
    return str.length >= len ? str : ' '.repeat(len - str.length) + str;
}

function line(char: string, len: number): string {
    return char.repeat(len);
}

// ─── Display functions ──────────────────────────────────────────────────

function displayBalances(
    ui: { write: (msg: string) => void },
    tonBalance: bigint,
    jettonBalances: JettonBalance[],
    supportedMinters: Set<string>,
) {
    ui.write('\n╔══════════════════════════════════════════════════════╗');
    ui.write('║                  YOUR BALANCES                       ║');
    ui.write('╠══════════════════════════════════════════════════════╣');
    ui.write(`║  TON     ${padRight(formatAmount(tonBalance, 9) + ' TON', 44)}║`);

    for (const jb of jettonBalances) {
        if (jb.balance === 0n) continue;
        const supported = supportedMinters.has(jb.minterAddress) ? '' : ' (no vault)';
        const amtStr = formatAmount(jb.balance, jb.decimals) + ' ' + jb.symbol + supported;
        ui.write(`║  ${padRight(jb.symbol, 7)} ${padRight(amtStr, 44)}║`);
    }
    ui.write('╚══════════════════════════════════════════════════════╝');
}

function displayOrderBook(
    ui: { write: (msg: string) => void },
    orders: ApiOrder[],
    sellToken: TokenInfo,
    buyToken: TokenInfo,
    vaultMap: Map<number, TokenInfo>,
) {
    // Filter orders for this pair: sell same token → buy same token
    const pairOrders = orders.filter(o => {
        return o.vault_id === sellToken.vaultId && o.opposite_vault_id === buyToken.vaultId;
    });
    // Reverse pair (other side of the book)
    const reversePairOrders = orders.filter(o => {
        return o.vault_id === buyToken.vaultId && o.opposite_vault_id === sellToken.vaultId;
    });

    ui.write(`\n┌─────────────────────────────────────────────────────────────────────┐`);
    ui.write(`│  ORDER BOOK: ${padRight(sellToken.symbol + ' → ' + buyToken.symbol, 54)}│`);
    ui.write(`├──────────────┬──────────────────┬──────────────────┬───────────────┤`);
    ui.write(`│    Side      │      Amount      │    Price Rate    │   Slippage    │`);
    ui.write(`├──────────────┼──────────────────┼──────────────────┼───────────────┤`);

    if (pairOrders.length === 0 && reversePairOrders.length === 0) {
        ui.write(`│  ${padRight('No orders found for this pair', 67)}│`);
    } else {
        // Sell side (same direction as user wants)
        for (const o of pairOrders) {
            const amt = formatAmount(BigInt(o.amount), sellToken.decimals);
            const rate = formatPriceRate(BigInt(o.price_rate), sellToken.decimals, buyToken.decimals);
            const slip = formatSlippage(o.slippage);
            ui.write(`│  ${padRight('SELL ' + sellToken.symbol, 12)}│ ${padLeft(amt, 16)} │ ${padLeft(rate, 16)} │ ${padLeft(slip, 13)} │`);
        }
        // Buy side (reverse direction)
        for (const o of reversePairOrders) {
            const amt = formatAmount(BigInt(o.amount), buyToken.decimals);
            const rate = formatPriceRate(BigInt(o.price_rate), buyToken.decimals, sellToken.decimals);
            const slip = formatSlippage(o.slippage);
            ui.write(`│  ${padRight('SELL ' + buyToken.symbol, 12)}│ ${padLeft(amt, 16)} │ ${padLeft(rate, 16)} │ ${padLeft(slip, 13)} │`);
        }
    }

    ui.write(`└──────────────┴──────────────────┴──────────────────┴───────────────┘`);
    ui.write(`  Total: ${pairOrders.length} sell ${sellToken.symbol}, ${reversePairOrders.length} sell ${buyToken.symbol}`);
}

/**
 * Convert on-chain priceRate to human-readable string.
 *
 * On-chain formula: anotherGetAmount = matchAmount * priceRate / PRICE_PRECISION
 * priceRate = humanRate * 10^(18 + receiveDecimals - sellDecimals)
 * humanRate = priceRate / 10^(18 + receiveDecimals - sellDecimals)
 */
function formatPriceRate(rate: bigint, sellDecimals: number, receiveDecimals: number): string {
    const exponent = 18 + receiveDecimals - sellDecimals;
    const divisor = 10n ** BigInt(exponent);
    const whole = rate / divisor;
    const frac = rate % divisor;
    if (frac < 0n) return '0'; // shouldn't happen
    if (frac === 0n) return whole.toString();
    const fracStr = frac.toString().padStart(exponent, '0').replace(/0+$/, '');
    const display = fracStr.slice(0, 6);
    return display ? `${whole}.${display}` : whole.toString();
}

function formatSlippage(slippage: number): string {
    // slippage is scaled by 1e9 = 100%
    const pct = (slippage / 1e9) * 100;
    return `${pct.toFixed(2)}%`;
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

    ui.write('\n🏦 Open4Dev Order Book — Create Order');
    ui.write(`   Wallet: ${walletAddress.toString()}`);

    // ─── Step 1: Fetch all data in parallel ──────────────────────────────

    ui.setActionPrompt('Fetching balances and vaults...');

    const [tonBalance, jettonBalances, vaults, allOrders] = await Promise.all([
        fetchTonBalance(rawAddress),
        fetchJettonBalances(rawAddress),
        fetchVaults(),
        fetchOrders(rawAddress, 'deployed'),
    ]);

    ui.clearActionPrompt();

    // Build token info map from vaults
    const tokenList: TokenInfo[] = [];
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
        tokenList.push(token);
        vaultMap.set(v.ID, token);
    }

    // Show supported tokens that are missing symbol info - try fetching from TON API
    for (const token of tokenList) {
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

    const supportedMinters = new Set(
        vaults.filter(v => v.JettonMinterAddress).map(v => v.JettonMinterAddress!),
    );

    // ─── Step 2: Display balances ────────────────────────────────────────

    displayBalances(ui, tonBalance, jettonBalances, supportedMinters);

    // Show your current orders
    if (allOrders.length > 0) {
        ui.write(`\n📋 Your deployed orders: ${allOrders.length}`);
        for (const o of allOrders.slice(0, 10)) {
            const fromToken = vaultMap.get(o.vault_id);
            const toToken = vaultMap.get(o.opposite_vault_id);
            const pair = `${fromToken?.symbol ?? '?'} → ${toToken?.symbol ?? '?'}`;
            const amt = fromToken ? formatAmount(BigInt(o.amount), fromToken.decimals) : String(o.amount);
            const rateDisplay = fromToken && toToken
                ? formatPriceRate(BigInt(o.price_rate), fromToken.decimals, toToken.decimals)
                : String(o.price_rate);
            ui.write(`   ${padRight(pair, 16)} amount: ${padLeft(amt, 14)}  rate: ${rateDisplay}`);
        }
        if (allOrders.length > 10) ui.write(`   ... and ${allOrders.length - 10} more`);
    }

    // ─── Step 3: Choose what to sell ─────────────────────────────────────

    ui.write('\n');

    // Build list of tokens you can sell (have balance + have vault)
    type SellOption = { token: TokenInfo; balance: bigint; walletAddress?: string };
    const sellOptions: SellOption[] = [];

    // TON option
    const tonToken = tokenList.find(t => t.type === 'ton');
    if (tonToken && tonBalance > 0n) {
        sellOptions.push({ token: tonToken, balance: tonBalance });
    }

    // Jetton options
    for (const jb of jettonBalances) {
        if (jb.balance === 0n) continue;
        const token = tokenList.find(
            t => t.type === 'jetton' && t.minterAddress === jb.minterAddress,
        );
        if (token) {
            sellOptions.push({
                token,
                balance: jb.balance,
                walletAddress: jb.walletAddress,
            });
        }
    }

    if (sellOptions.length === 0) {
        ui.write('❌ You have no tokens with available vaults to sell.');
        return;
    }

    const sellChoice = await ui.choose(
        'What do you want to SELL?',
        sellOptions,
        (opt) => `${opt.token.symbol}  (balance: ${formatAmount(opt.balance, opt.token.decimals)})`,
    );

    // ─── Step 4: Choose what to receive ──────────────────────────────────

    const buyOptions = tokenList.filter(t => t.vaultId !== sellChoice.token.vaultId);

    if (buyOptions.length === 0) {
        ui.write('❌ No other vaults available to receive.');
        return;
    }

    const buyToken = await ui.choose(
        'What do you want to RECEIVE?',
        buyOptions,
        (t) => `${t.symbol}  (${t.name})`,
    );

    // ─── Step 5: Show order book for this pair ───────────────────────────

    ui.setActionPrompt('Fetching order book...');
    // Fetch ALL deployed orders (not just user's)
    const allDeployedOrders = await fetchAllDeployedOrders();
    ui.clearActionPrompt();

    displayOrderBook(ui, allDeployedOrders, sellChoice.token, buyToken, vaultMap);

    // ─── Step 6: Enter amount ────────────────────────────────────────────

    const maxStr = formatAmount(sellChoice.balance, sellChoice.token.decimals);
    const amountStr = await ui.input(
        `Amount of ${sellChoice.token.symbol} to sell (max: ${maxStr}):`,
    );
    const amount = parseAmount(amountStr, sellChoice.token.decimals);

    if (amount <= 0n) {
        ui.write('❌ Amount must be positive.');
        return;
    }
    if (amount > sellChoice.balance) {
        ui.write(`❌ Amount exceeds balance (${maxStr} ${sellChoice.token.symbol}).`);
        return;
    }

    // ─── Step 7: Enter price rate ────────────────────────────────────────

    ui.write(`\n  Price rate = how much ${buyToken.symbol} you get per 1 ${sellChoice.token.symbol}`);
    ui.write(`  ${sellChoice.token.symbol} decimals: ${sellChoice.token.decimals}, ${buyToken.symbol} decimals: ${buyToken.decimals}`);
    ui.write(`  Example: "0.5" means 1 ${sellChoice.token.symbol} = 0.5 ${buyToken.symbol}`);
    ui.write(`  Example: "10"  means 1 ${sellChoice.token.symbol} = 10  ${buyToken.symbol}\n`);

    const rateStr = await ui.input(
        `Price rate (1 ${sellChoice.token.symbol} = ? ${buyToken.symbol}):`,
    );
    const priceRate = preparePriceRate(rateStr, sellChoice.token.decimals, buyToken.decimals);

    if (priceRate <= 0n) {
        ui.write('❌ Price rate must be positive.');
        return;
    }

    // ─── Step 8: Enter slippage ──────────────────────────────────────────

    const slippageStr = await ui.input('Slippage tolerance in % (default: 2):');
    const slippagePct = parseFloat(slippageStr || '2');
    const slippage = BigInt(Math.round((slippagePct / 100) * 1e9));

    // ─── Step 9: Fee configuration ───────────────────────────────────────

    // Use defaults: 1% provider fee, 2% matcher fee
    const feeNum = 1;
    const feeDenom = 100;
    const matcherFeeNum = 2;
    const matcherFeeDenom = 100;

    // ─── Step 10: Summary ────────────────────────────────────────────────

    // On-chain formula: anotherGetAmount = matchAmount * priceRate / PRICE_PRECISION
    // where matchAmount is in sell token's smallest units, result in receive token's smallest units
    const expectedReceive = (amount * priceRate) / PRICE_PRECISION;

    ui.write('\n╔══════════════════════════════════════════════════════╗');
    ui.write('║                  ORDER SUMMARY                       ║');
    ui.write('╠══════════════════════════════════════════════════════╣');
    ui.write(`║  Sell:     ${padRight(formatAmount(amount, sellChoice.token.decimals) + ' ' + sellChoice.token.symbol, 42)}║`);
    ui.write(`║  Receive:  ${padRight(buyToken.symbol, 42)}║`);
    ui.write(`║  Rate:     1 ${padRight(sellChoice.token.symbol + ' = ' + rateStr + ' ' + buyToken.symbol, 39)}║`);
    ui.write(`║  Expected: ~${padRight(formatAmount(expectedReceive, buyToken.decimals) + ' ' + buyToken.symbol, 40)}║`);
    ui.write(`║  Slippage: ${padRight(slippagePct + '%', 42)}║`);
    ui.write(`║  Fee:      ${padRight(`${feeNum}/${feeDenom} provider, ${matcherFeeNum}/${matcherFeeDenom} matcher`, 42)}║`);
    ui.write('╚══════════════════════════════════════════════════════╝');

    const confirmed = await ui.prompt('Send transaction?');
    if (!confirmed) {
        ui.write('Cancelled.');
        return;
    }

    // ─── Step 11: Send transaction ───────────────────────────────────────

    const createdAt = Math.round(Date.now() / 1000);

    if (sellChoice.token.type === 'ton') {
        // ─── TON → Jetton order ──────────────────────────────────────────
        const vaultTon = provider.open(
            VaultTon.createFromAddress(Address.parseRaw(sellChoice.token.vaultAddress)),
        );

        ui.setActionPrompt('Sending TON order...');

        await vaultTon.sendCreateOrder(sender, amount + GAS_CREATE_ORDER_TON + GAS_EXCESS, {
            amount,
            priceRate,
            oppositeVault: Address.parseRaw(buyToken.vaultAddress),
            slippage,
            toJettonMinter: Address.parseRaw(buyToken.minterAddress),
            providerFee: walletAddress,
            feeNum,
            feeDenom,
            matcherFeeNum,
            matcherFeeDenom,
            createdAt,
        });

        ui.clearActionPrompt();
        ui.write('\n✅ TON order transaction sent!');

    } else {
        // ─── Jetton → TON/Jetton order ──────────────────────────────────
        // Resolve jetton wallet address
        let jettonWalletRaw = sellChoice.walletAddress;
        if (!jettonWalletRaw) {
            ui.setActionPrompt('Resolving jetton wallet address...');
            jettonWalletRaw = await fetchJettonWalletAddress(rawAddress, sellChoice.token.minterAddress);
            ui.clearActionPrompt();
        }

        const jettonWallet = provider.open(
            JettonWallet.createFromAddress(Address.parseRaw(jettonWalletRaw)),
        );

        const toJettonMinter = buyToken.type === 'ton' ? null : Address.parseRaw(buyToken.minterAddress);

        ui.setActionPrompt('Sending jetton order...');

        await jettonWallet.sendCreateOrder(
            sender,
            toNano('0.15') + GAS_CREATE_ORDER_JETTON + GAS_EXCESS,
            {
                jettonAmount: amount,
                vault: Address.parseRaw(sellChoice.token.vaultAddress),
                oppositeVault: Address.parseRaw(buyToken.vaultAddress),
                owner: walletAddress,
                priceRate,
                slippage,
                toJettonMinter,
                forwardTonAmount: GAS_CREATE_ORDER_JETTON,
                providerFee: walletAddress,
                feeNum,
                feeDenom,
                matcherFeeNum,
                matcherFeeDenom,
                createdAt,
            },
        );

        ui.clearActionPrompt();
        ui.write('\n✅ Jetton order transaction sent!');
    }

    ui.write(`\n  Pair: ${sellChoice.token.symbol} → ${buyToken.symbol}`);
    ui.write(`  Amount: ${formatAmount(amount, sellChoice.token.decimals)} ${sellChoice.token.symbol}`);
    ui.write(`  Rate: ${rateStr}`);
    ui.write(`  createdAt: ${createdAt}`);
    ui.write('');
}

// ─── Helpers ────────────────────────────────────────────────────────────

/**
 * Convert human price rate to on-chain priceRate.
 *
 * Formula: priceRate = humanRate * 10^(18 + receiveDecimals - sellDecimals)
 *
 * This accounts for different token decimals. When both tokens have 9 decimals,
 * it simplifies to humanRate * 10^18 (= PRICE_PRECISION scaling).
 *
 * Examples:
 *   - USDT(6) → TON(9), rate 0.2: priceRate = 0.2 * 10^21 = 2*10^20
 *   - TON(9) → USDT(6), rate 5:   priceRate = 5 * 10^15
 *   - NOT(9) → TON(9), rate 0.1:  priceRate = 0.1 * 10^18 = 10^17
 */
function preparePriceRate(input: string, sellDecimals: number, receiveDecimals: number): bigint {
    const exponent = 18 + receiveDecimals - sellDecimals;
    const parts = input.trim().split('.');
    const wholePart = parts[0] || '0';

    if (!parts[1]) {
        return BigInt(wholePart) * 10n ** BigInt(exponent);
    }

    // Handle fractional part with full precision
    const fracPart = parts[1];
    if (fracPart.length >= exponent) {
        // Frac part is longer than exponent — truncate
        const combined = wholePart + fracPart.slice(0, exponent);
        return BigInt(combined);
    } else {
        // Pad fractional part to exponent length
        const combined = wholePart + fracPart.padEnd(exponent, '0');
        return BigInt(combined);
    }
}

function shortenAddress(addr: string): string {
    if (addr.length < 16) return addr;
    return addr.slice(0, 6) + '...' + addr.slice(-4);
}

async function fetchAllDeployedOrders(): Promise<ApiOrder[]> {
    const API_BASE_URL = 'https://api.open4dev.xyz/api/v1';
    const allOrders: ApiOrder[] = [];
    const limit = 100;
    let offset = 0;

    while (true) {
        const url = new URL(`${API_BASE_URL}/orders`);
        url.searchParams.set('status', 'deployed');
        url.searchParams.set('limit', String(limit));
        url.searchParams.set('offset', String(offset));

        const response = await fetch(url.toString());
        if (!response.ok) break;

        const data = (await response.json()) as { orders: ApiOrder[] };
        const orders = data.orders ?? [];
        allOrders.push(...orders);

        if (orders.length < limit) break;
        offset += limit;
    }

    return allOrders;
}
