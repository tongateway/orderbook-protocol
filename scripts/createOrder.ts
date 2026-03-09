import { Address, toNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { JettonWallet } from '../wrappers/JettonWallet';
import { VaultTon } from '../wrappers/VaultTon';
import { GAS_CREATE_ORDER_JETTON, GAS_CREATE_ORDER_TON, GAS_EXCESS } from '../tests/Helper';

const PRICE_PRECISION = 10n ** 18n;   // 1e18 — base unit for priceRate
const SLIPPAGE_PRECISION = 10n ** 9n; // 1e9 = 100% — base unit for slippage

export async function run(provider: NetworkProvider) {
    // ============================================
    // EXAMPLE 1: Create Order from Jetton Vault
    // ============================================
    // Sells jettons, wants to receive TON or another jetton in return.
    //
    // TODO: Replace with your actual addresses
    // const JETTON_WALLET_ADDRESS = Address.parse("TODO_YOUR_JETTON_WALLET_ADDRESS");
    // const VAULT_ADDRESS = Address.parse("TODO_YOUR_JETTON_VAULT_ADDRESS");
    // const OPPOSITE_VAULT_ADDRESS = Address.parse("TODO_OPPOSITE_VAULT_ADDRESS");
    //
    // // toJettonMinter: set to target jetton minter for jetton→jetton, or null for jetton→TON
    // const TO_JETTON_MINTER = null; // null = wants TON; Address.parse("...") = wants another jetton
    //
    // const JETTON_AMOUNT = toNano("100");                   // Amount of jettons to sell
    // const PRICE_RATE = PRICE_PRECISION / 10n;              // Rate: 1 jetton = 0.1 TON (10 jettons per 1 TON)
    // const SLIPPAGE = SLIPPAGE_PRECISION * 2n / 100n;       // 2% slippage tolerance
    //
    // const jettonWallet = provider.open(JettonWallet.createFromAddress(JETTON_WALLET_ADDRESS));
    //
    // await jettonWallet.sendCreateOrder(
    //     provider.sender(),
    //     toNano("0.15") + GAS_CREATE_ORDER_JETTON + GAS_EXCESS,
    //     {
    //         jettonAmount: JETTON_AMOUNT,
    //         vault: VAULT_ADDRESS,
    //         oppositeVault: OPPOSITE_VAULT_ADDRESS,
    //         owner: provider.sender().address!,
    //         priceRate: PRICE_RATE,
    //         slippage: SLIPPAGE,
    //         toJettonMinter: TO_JETTON_MINTER,
    //         forwardTonAmount: GAS_CREATE_ORDER_JETTON,
    //         providerFee: provider.sender().address!, // TODO: fee provider address
    //         feeNum: 1,          // 0.1% provider fee
    //         feeDenom: 1000,
    //         matcherFeeNum: 1,   // 0.1% matcher fee
    //         matcherFeeDenom: 1000,
    //         createdAt: Math.round(Date.now() / 1000),
    //     }
    // );
    //
    // console.log('Jetton order creation initiated');

    // ============================================
    // EXAMPLE 2: Create Order from TON Vault
    // ============================================
    // Sells TON, wants to receive a jetton in return.
    //
    // TODO: Replace with your actual addresses
    // const VAULT_TON_ADDRESS = Address.parse("TODO_YOUR_VAULT_TON_ADDRESS");
    // const OPPOSITE_VAULT_ADDRESS = Address.parse("TODO_OPPOSITE_JETTON_VAULT_ADDRESS");
    // const TO_JETTON_MINTER_ADDRESS = Address.parse("TODO_TARGET_JETTON_MINTER_ADDRESS");
    //
    // const TON_AMOUNT = toNano("10");                       // Amount of TON to sell
    // const PRICE_RATE = 10n * PRICE_PRECISION;              // Rate: 1 TON = 10 jettons
    // const SLIPPAGE = SLIPPAGE_PRECISION * 2n / 100n;       // 2% slippage tolerance
    //
    // const vaultTon = provider.open(VaultTon.createFromAddress(VAULT_TON_ADDRESS));
    //
    // await vaultTon.sendCreateOrder(
    //     provider.sender(),
    //     TON_AMOUNT + GAS_CREATE_ORDER_TON + GAS_EXCESS,
    //     {
    //         amount: TON_AMOUNT,
    //         priceRate: PRICE_RATE,
    //         oppositeVault: OPPOSITE_VAULT_ADDRESS,
    //         slippage: SLIPPAGE,
    //         toJettonMinter: TO_JETTON_MINTER_ADDRESS,
    //         providerFee: provider.sender().address!, // TODO: fee provider address
    //         feeNum: 1,          // 0.1% provider fee
    //         feeDenom: 1000,
    //         matcherFeeNum: 1,   // 0.1% matcher fee
    //         matcherFeeDenom: 1000,
    //         createdAt: Math.round(Date.now() / 1000),
    //     }
    // );
    //
    // console.log('TON order creation initiated');
}
