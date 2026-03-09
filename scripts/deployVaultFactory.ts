import { NetworkProvider } from '@ton/blueprint';
import { VaultFactory } from '../wrappers/VaultFactory';
import { compile } from '@ton/blueprint';
import { GAS_STORAGE, GAS_EXCESS } from '../tests/Helper';

/**
 * Deploy VaultFactory contract.
 *
 * Two separate factories are needed:
 * - Jetton VaultFactory: creates jetton vaults (uses VaultJetton code)
 * - TON VaultFactory: creates TON vaults (uses VaultTon code)
 */
export async function run(provider: NetworkProvider) {
    const orderCode = await compile('Order');
    const feeCollectorCode = await compile('FeeCollector');

    // ============================================
    // OPTION 1: Deploy Jetton VaultFactory
    // ============================================
    const vaultJettonCode = await compile('VaultJetton');

    const jettonVaultFactory = provider.open(VaultFactory.createFromConfig({
        vaultCode: vaultJettonCode,
        orderCode: orderCode,
        feeCollectorCode: feeCollectorCode,
    }, await compile('VaultFactory')));

    await jettonVaultFactory.sendDeploy(
        provider.sender(),
        GAS_STORAGE + GAS_EXCESS,
    );

    await provider.waitForDeploy(jettonVaultFactory.address);
    console.log('Jetton VaultFactory deployed at:', jettonVaultFactory.address.toString());

    // ============================================
    // OPTION 2: Deploy TON VaultFactory
    // ============================================
    // const vaultTonCode = await compile('VaultTon');
    //
    // const tonVaultFactory = provider.open(VaultFactory.createFromConfig({
    //     vaultCode: vaultTonCode,
    //     orderCode: orderCode,
    //     feeCollectorCode: feeCollectorCode,
    // }, await compile('VaultFactory')));
    //
    // await tonVaultFactory.sendDeploy(
    //     provider.sender(),
    //     GAS_STORAGE + GAS_EXCESS,
    // );
    //
    // await provider.waitForDeploy(tonVaultFactory.address);
    // console.log('TON VaultFactory deployed at:', tonVaultFactory.address.toString());
}
