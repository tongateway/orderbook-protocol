import { Address, Cell, contractAddress } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { compile } from '@ton/blueprint';
import { VaultFactory } from '../wrappers/VaultFactory';
import { vaultJettonConfigToCell } from '../wrappers/VaultJetton';
import { jettonWalletCodeCell, jettonWalletConfigToCell } from '../wrappers/JettonWallet';
import { GAS_STORAGE, GAS_VAULT_FACTORY_CREATE_VAULT, GAS_EXCESS } from '../tests/Helper';
import { randomBytes } from 'crypto';

/**
 * Create a vault from VaultFactory.
 *
 * For TON vault:
 *   sendCreateVault(sender, value, null)
 *
 * For Jetton vault:
 *   jettonWalletAddress must be pre-computed on frontend:
 *   1. Compute vault address from VaultJetton config
 *   2. Compute jetton wallet address for that vault
 *   sendCreateVault(sender, value, jettonMinter, jettonWalletAddress, randomHash)
 */

/**
 * Helper: compute jettonWalletAddress for a vault that will be created.
 * Reproduces the same logic as VaultFactory.prepareInitVault on-chain.
 */
function computeJettonWalletAddressForVault(
    vaultFactoryAddress: Address,
    vaultCode: Cell,
    orderCode: Cell,
    feeCollectorCode: Cell,
    jettonMinter: Address,
    jettonWalletCode: Cell,
    randomHash?: bigint,
): { jettonWalletAddress: Address; randomHash: bigint } {
    if (randomHash === undefined) {
        randomHash = BigInt('0x' + randomBytes(32).toString('hex'));
    }

    // Build vault initial data (same as VaultFactory.prepareInitVault for jetton vault)
    const vaultData = vaultJettonConfigToCell({
        vaultFactory: vaultFactoryAddress,
        codesInfo: { orderCode, feeCollectorCode },
        fromJetton: { jettonMinter },
        randomHash,
        amount: 0n,
    });
    const vaultAddress = contractAddress(0, { code: vaultCode, data: vaultData });

    // Build jetton wallet data for vault
    const jwData = jettonWalletConfigToCell({
        ownerAddress: vaultAddress,
        jettonMasterAddress: jettonMinter,
    });
    const jettonWalletAddress = contractAddress(0, { code: jettonWalletCode, data: jwData });

    return { jettonWalletAddress, randomHash };
}

export async function run(provider: NetworkProvider) {
    // TODO: Replace with your deployed VaultFactory addresses
    const JETTON_VAULT_FACTORY_ADDRESS = Address.parse("TODO_JETTON_VAULT_FACTORY_ADDRESS");
    // const TON_VAULT_FACTORY_ADDRESS = Address.parse("TODO_TON_VAULT_FACTORY_ADDRESS");

    // ============================================
    // OPTION 1: Create TON Vault
    // ============================================
    // const tonVaultFactory = provider.open(VaultFactory.createFromAddress(TON_VAULT_FACTORY_ADDRESS));
    //
    // await tonVaultFactory.sendCreateVault(
    //     provider.sender(),
    //     GAS_VAULT_FACTORY_CREATE_VAULT + GAS_STORAGE + GAS_EXCESS,
    //     null, // jettonMaster = null for TON vault
    // );
    //
    // console.log('TON vault creation initiated');

    // ============================================
    // OPTION 2: Create Jetton Vault
    // ============================================
    // TODO: Replace with your actual jetton minter address
    const JETTON_MINTER_ADDRESS = Address.parse("TODO_JETTON_MINTER_ADDRESS");

    // Compile codes needed to compute jettonWalletAddress
    const vaultCode = await compile('VaultJetton');
    const orderCode = await compile('Order');
    const feeCollectorCode = await compile('FeeCollector');

    // Compute jettonWalletAddress (must match the on-chain vault address)
    const { jettonWalletAddress, randomHash } = computeJettonWalletAddressForVault(
        JETTON_VAULT_FACTORY_ADDRESS,
        vaultCode,
        orderCode,
        feeCollectorCode,
        JETTON_MINTER_ADDRESS,
        jettonWalletCodeCell, // standard jetton wallet code; replace if using custom jetton wallet
    );

    const jettonVaultFactory = provider.open(VaultFactory.createFromAddress(JETTON_VAULT_FACTORY_ADDRESS));

    await jettonVaultFactory.sendCreateVault(
        provider.sender(),
        GAS_VAULT_FACTORY_CREATE_VAULT + GAS_STORAGE + GAS_EXCESS,
        JETTON_MINTER_ADDRESS,
        jettonWalletAddress,
        randomHash,
    );

    console.log('Jetton vault creation initiated');
    console.log('  jettonMinter:', JETTON_MINTER_ADDRESS.toString());
    console.log('  jettonWalletAddress:', jettonWalletAddress.toString());
    console.log('  randomHash:', randomHash.toString(16));
}
