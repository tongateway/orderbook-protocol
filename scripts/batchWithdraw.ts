import { Address, contractAddress } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { compile } from '@ton/blueprint';
import { FeeCollector, feeCollectorConfigToCell } from '../wrappers/MatcherFeeCollector';
import { GAS_FEE_COLLECTOR_WITHDRAW, GAS_EXCESS } from '../tests/Helper';
import { fetchVaults } from './helpers/api';

/**
 * Batch withdraw matcher fees from all FeeCollectors.
 *
 * Uses the Blueprint provider (tonkeeper / wallet connect).
 *
 * Flow:
 * 1. Get the connected wallet address (= matcher address)
 * 2. Compile FeeCollector code
 * 3. Fetch all vaults from api.open4dev.xyz
 * 4. For each vault, compute the FeeCollector address (vault + matcher + amount=0)
 * 5. Check if FeeCollector is deployed and has balance > 0
 * 6. Send Withdraw to each FeeCollector with fees
 *
 * Usage:
 *   npx blueprint run batchWithdraw
 */
export async function run(provider: NetworkProvider) {
    const walletAddress = provider.sender().address;
    if (!walletAddress) {
        throw new Error('Wallet address is not available. Connect a wallet first.');
    }

    const rawAddress = walletAddress.toRawString();
    console.log(`\nMatcher wallet: ${rawAddress}`);

    // 1. Compile FeeCollector code to compute deterministic addresses
    console.log('Compiling FeeCollector code...');
    const feeCollectorCode = await compile('FeeCollector');

    // 2. Fetch all vaults
    console.log('Fetching vaults from API...\n');
    const vaults = await fetchVaults();

    if (vaults.length === 0) {
        console.log('No vaults found. Nothing to withdraw.');
        return;
    }

    console.log(`Found ${vaults.length} vault(s). Checking FeeCollectors...\n`);

    // 3. For each vault, compute FeeCollector address and check balance
    let success = 0;
    let skipped = 0;
    let failed = 0;

    for (const vault of vaults) {
        const vaultAddress = Address.parseRaw(vault.RawAddress);

        // Compute FeeCollector address deterministically
        // Initial amount = 0 (as in generate_addresses.tolk)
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
            const feeCollector = provider.open(FeeCollector.createFromAddress(feeCollectorAddress));
            const data = await feeCollector.getData();

            if (data.amount <= 0n) {
                skipped++;
                continue;
            }

            console.log(
                `Vault #${vault.ID} (${vault.Type}): FeeCollector has ${data.amount} fees`,
            );

            await feeCollector.sendWithDraw(
                provider.sender(),
                GAS_FEE_COLLECTOR_WITHDRAW + GAS_EXCESS,
            );

            console.log(`  ✓ Withdraw sent: ${feeCollectorAddress.toString()}`);
            success++;
        } catch {
            // FeeCollector doesn't exist for this vault+matcher pair — skip
            skipped++;
        }
    }

    console.log(`\nDone. Withdrawn: ${success}, Skipped: ${skipped}, Failed: ${failed}`);
}
