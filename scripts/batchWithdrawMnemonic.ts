import {
    Address,
    beginCell,
    contractAddress,
    internal as internal_relaxed,
    SendMode,
    toNano,
} from '@ton/core';
import { TonClient } from '@ton/ton';
import { WalletContractV4 } from '@ton/ton';
import { WalletContractV5R1 } from '@ton/ton';
import { mnemonicToPrivateKey } from '@ton/crypto';
import { compile } from '@ton/blueprint';
import { FeeCollector, feeCollectorConfigToCell } from '../wrappers/MatcherFeeCollector';
import {
    HighloadWalletV3,
    HighloadWalletV3Code,
    HIGHLOAD_DEFAULT_SUBWALLET_ID,
    HIGHLOAD_DEFAULT_TIMEOUT,
} from '../wrappers/HighloadWalletV3';
import { HighloadQueryId } from '../wrappers/HighloadQueryId';
import { GAS_FEE_COLLECTOR_WITHDRAW, GAS_EXCESS } from '../tests/Helper';
import { fetchVaults } from './helpers/api';

// ─── Configuration (env vars) ──────────────────────────────────────────
//
// MNEMONIC          — 24 words separated by spaces (required)
// WALLET_VERSION    — V4R2 | V5R1 | HighloadV3 (default: V4R2)
// NETWORK           — mainnet | testnet (default: testnet)
// TONCENTER_API_KEY — toncenter.com API key (optional, recommended for mainnet)
//
// Usage:
//   MNEMONIC="word1 word2 ..." WALLET_VERSION=V4R2 NETWORK=testnet npx ts-node scripts/batchWithdrawMnemonic.ts
// ────────────────────────────────────────────────────────────────────────

const OP_FEE_COLLECTOR_WITHDRAW = 0xec9a92f6;

const WITHDRAW_VALUE = GAS_FEE_COLLECTOR_WITHDRAW + GAS_EXCESS;

type WalletVersion = 'V4R2' | 'V5R1' | 'HighloadV3';

function getEndpoint(network: string): string {
    return network === 'mainnet'
        ? 'https://toncenter.com/api/v2/jsonRPC'
        : 'https://testnet.toncenter.com/api/v2/jsonRPC';
}

async function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForSeqnoChange(
    walletContract: any,
    currentSeqno: number,
    maxWaitMs = 60_000,
) {
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
        await sleep(3000);
        try {
            const newSeqno = await walletContract.getSeqno();
            if (newSeqno > currentSeqno) return newSeqno;
        } catch {}
    }
    throw new Error('Timeout waiting for seqno change');
}

// ─── Main ───────────────────────────────────────────────────────────────

async function main() {
    // 1. Read config
    const mnemonic = process.env.MNEMONIC;
    if (!mnemonic) {
        throw new Error('MNEMONIC env var is required (24 words separated by spaces)');
    }

    const walletVersion = (process.env.WALLET_VERSION || 'V4R2') as WalletVersion;
    if (!['V4R2', 'V5R1', 'HighloadV3'].includes(walletVersion)) {
        throw new Error('WALLET_VERSION must be V4R2, V5R1, or HighloadV3');
    }

    const network = process.env.NETWORK || 'testnet';
    const apiKey = process.env.TONCENTER_API_KEY;

    console.log(`\nNetwork:        ${network}`);
    console.log(`Wallet version: ${walletVersion}`);

    // 2. Derive key pair
    const keyPair = await mnemonicToPrivateKey(mnemonic.split(' '));

    // 3. Create wallet
    let wallet: WalletContractV4 | WalletContractV5R1 | HighloadWalletV3;

    switch (walletVersion) {
        case 'V4R2':
            wallet = WalletContractV4.create({ workchain: 0, publicKey: keyPair.publicKey });
            break;
        case 'V5R1':
            wallet = WalletContractV5R1.create({ publicKey: keyPair.publicKey });
            break;
        case 'HighloadV3':
            wallet = HighloadWalletV3.createFromConfig(
                {
                    publicKey: keyPair.publicKey,
                    subwalletId: HIGHLOAD_DEFAULT_SUBWALLET_ID,
                    timeout: HIGHLOAD_DEFAULT_TIMEOUT,
                },
                HighloadWalletV3Code,
            );
            break;
    }

    const walletAddress = wallet.address;
    console.log(`Wallet address: ${walletAddress.toString()}`);
    console.log(`Raw address:    ${walletAddress.toRawString()}\n`);

    // 4. Connect to network
    const client = new TonClient({
        endpoint: getEndpoint(network),
        apiKey,
    });

    const walletContract = client.open(wallet);

    // 5. Compile FeeCollector code
    console.log('Compiling FeeCollector code...');
    const feeCollectorCode = await compile('FeeCollector');

    // 6. Fetch all vaults
    console.log('Fetching vaults from API...');
    const vaults = await fetchVaults();

    if (vaults.length === 0) {
        console.log('No vaults found. Nothing to withdraw.');
        return;
    }

    console.log(`Found ${vaults.length} vault(s). Checking FeeCollectors...\n`);

    // 7. Find FeeCollectors with balance > 0
    interface FeeCollectorTarget {
        vaultId: number;
        vaultType: string;
        feeCollectorAddress: Address;
        amount: bigint;
    }

    const targets: FeeCollectorTarget[] = [];

    for (const vault of vaults) {
        const vaultAddress = Address.parseRaw(vault.RawAddress);

        // Compute FeeCollector address deterministically
        const feeCollectorData = feeCollectorConfigToCell({
            vault: vaultAddress,
            owner: walletAddress,
            amount: 0n,
        });
        const feeCollectorAddress = contractAddress(0, {
            code: feeCollectorCode,
            data: feeCollectorData,
        });

        try {
            const fc = client.open(FeeCollector.createFromAddress(feeCollectorAddress));
            const data = await fc.getData();

            if (data.amount > 0n) {
                targets.push({
                    vaultId: vault.ID,
                    vaultType: vault.Type,
                    feeCollectorAddress,
                    amount: data.amount,
                });
                console.log(
                    `  Vault #${vault.ID} (${vault.Type}): fees = ${data.amount}`,
                );
            }
        } catch {
            // FeeCollector doesn't exist — skip
        }
    }

    if (targets.length === 0) {
        console.log('\nNo FeeCollectors with balance found. Nothing to withdraw.');
        return;
    }

    console.log(`\n${targets.length} FeeCollector(s) with balance found.\n`);

    // 8. Build withdraw messages
    const withdrawBody = beginCell().storeUint(OP_FEE_COLLECTOR_WITHDRAW, 32).endCell();

    // 9. Send based on wallet version
    if (walletVersion === 'HighloadV3') {
        // ─── HighloadV3: single batch ────────────────────────────────────
        const highloadWallet = walletContract as any;

        const actions = targets.map((t) => ({
            type: 'sendMsg' as const,
            mode: SendMode.PAY_GAS_SEPARATELY,
            outMsg: internal_relaxed({
                to: t.feeCollectorAddress,
                value: WITHDRAW_VALUE,
                body: withdrawBody,
            }),
        }));

        const queryId = new HighloadQueryId();

        console.log(`Sending batch of ${actions.length} Withdraw messages via HighloadV3...`);
        await highloadWallet.sendBatch(
            keyPair.secretKey,
            actions,
            HIGHLOAD_DEFAULT_SUBWALLET_ID,
            queryId,
            HIGHLOAD_DEFAULT_TIMEOUT,
        );
        console.log(`✓ Batch sent (${actions.length} withdrawals)`);
    } else {
        // ─── V4R2 / V5R1: sequential batches ────────────────────────────
        const seqnoWallet = walletContract as any;
        let seqno: number = await seqnoWallet.getSeqno();

        const batchSize = walletVersion === 'V4R2' ? 4 : 255;

        const messages = targets.map((t) =>
            internal_relaxed({
                to: t.feeCollectorAddress,
                value: WITHDRAW_VALUE,
                body: withdrawBody,
            }),
        );

        const totalBatches = Math.ceil(messages.length / batchSize);

        for (let i = 0; i < messages.length; i += batchSize) {
            const batch = messages.slice(i, i + batchSize);
            const batchNum = Math.floor(i / batchSize) + 1;

            console.log(
                `Sending batch ${batchNum}/${totalBatches} (${batch.length} messages, seqno=${seqno})...`,
            );

            await seqnoWallet.sendTransfer({
                seqno,
                secretKey: keyPair.secretKey,
                messages: batch,
                sendMode: SendMode.PAY_GAS_SEPARATELY,
            });

            console.log(`✓ Batch ${batchNum} sent`);

            // Wait for seqno to increment before sending next batch
            if (i + batchSize < messages.length) {
                console.log('Waiting for confirmation...');
                seqno = await waitForSeqnoChange(seqnoWallet, seqno);
            }
        }
    }

    console.log(`\nDone. All ${targets.length} Withdraw messages sent.`);
}

main().catch(console.error);
