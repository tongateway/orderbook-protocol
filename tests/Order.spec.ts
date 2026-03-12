import { Blockchain, loadConfig, printTransactionFees, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { Cell, toNano, contractAddress, beginCell } from '@ton/core';
import { Order } from '../wrappers/Order';
import '@ton/test-utils';
import { compile } from '@ton/blueprint';
import { VaultJetton } from '../wrappers/VaultJetton';
import { JettonMinter, jettonMinterCodeCell } from '../wrappers/JettonMinter';
import { JettonWallet, jettonWalletCodeCell } from '../wrappers/JettonWallet';
import { GAS_CREATE_ORDER_JETTON, GAS_CREATE_ORDER_TON, GAS_EXCESS, GAS_ORDER_CLOSE_ORDER, GAS_ORDER_FULL_MATCH, GAS_ORDER_INIT, GAS_STORAGE, getJettonWalletWrapper, getOrderWrapper, mapOpcode, printGasUsage } from './Helper';
import { time } from 'console';
import { VaultTon } from '../wrappers/VaultTon';


const PRICE_PRECISION = 10n ** 18n; // 1e18 - for priceRate calculations
const SLIPPAGE_PRECISION = 10n ** 9n; // 1e9 = 100% - for slippage

const anotherJettonWalletCode = Cell.fromHex("b5ee9c7201010101002300084202ba2918c8947e9b25af9ac1b883357754173e5812f807a3d6e642a14709595395")
const anotherMinterCode = Cell.fromHex("b5ee9c720101030100610002149058de03ab50a0cfce300102084202ba2918c8947e9b25af9ac1b883357754173e5812f807a3d6e642a14709595395005c68747470733a2f2f63646e2e6a6f696e636f6d6d756e6974792e78797a2f636c69636b65722f6e6f742e6a736f6e")

describe('Order', () => {
    let code: Cell;
    let vaultCode: Cell;
    let vaultTonCode: Cell;
    let feeCollectorCode: Cell;

    beforeAll(async () => {
        code = await compile('Order');
        vaultCode = await compile('VaultJetton');
        vaultTonCode = await compile('VaultTon');
        feeCollectorCode = await compile('FeeCollector');
    });

    let blockchain: Blockchain;
    let deployer: SandboxContract<TreasuryContract>;
    let fakeVault: SandboxContract<TreasuryContract>;
    let order: SandboxContract<Order>;
    let mockVaultFactory: SandboxContract<TreasuryContract>;
    let vaultTon: SandboxContract<VaultTon>;
    let vaultJetton1: SandboxContract<VaultJetton>;
    let vaultJetton2: SandboxContract<VaultJetton>;
    let jettonMinter1: SandboxContract<JettonMinter>;
    let jettonMinter2: SandboxContract<JettonMinter>;
    let anotherJettonMinter: SandboxContract<JettonMinter>;
    let anotherJettonWallet: SandboxContract<JettonWallet>;
    let user1: SandboxContract<TreasuryContract>;


    beforeEach(async () => {
        blockchain = await Blockchain.create()
        deployer = await blockchain.treasury('deployer');
        fakeVault = await blockchain.treasury('fakeVault');
        mockVaultFactory = await blockchain.treasury('mockVaultFactory');
        jettonMinter1 = blockchain.openContract(JettonMinter.createFromConfig({
            admin: deployer.address,
            wallet_code: jettonWalletCodeCell,
            jetton_content: {
                uri: 'jetton1'
            }
        }, jettonMinterCodeCell));

        jettonMinter2 = blockchain.openContract(JettonMinter.createFromConfig({
            admin: deployer.address,
            wallet_code: jettonWalletCodeCell,
            jetton_content: {
                uri: 'jetton2'
            }
        }, jettonMinterCodeCell));

        anotherJettonMinter = blockchain.openContract(JettonMinter.createFromConfig({
            admin: deployer.address,
            wallet_code: anotherJettonWalletCode,
            jetton_content: {
                uri: 'anotherJetton'
            }
        }, anotherMinterCode));

        vaultTon = blockchain.openContract(VaultTon.createFromConfig({
            vaultFactory: mockVaultFactory.address,
            codesInfo: {
                orderCode: code,
                feeCollectorCode: feeCollectorCode,
            },
            randomHash: BigInt(0),
            amount: BigInt(0),
        }, vaultTonCode));

        vaultJetton1 = blockchain.openContract(VaultJetton.createFromConfig({
            vaultFactory: mockVaultFactory.address,
            codesInfo: {
                orderCode: code,
                feeCollectorCode: feeCollectorCode,
            },
            fromJetton: {
                jettonMinter: jettonMinter1.address,
            },
            randomHash: BigInt(0),
            amount: BigInt(0),
        }, vaultCode));

        vaultJetton2 = blockchain.openContract(VaultJetton.createFromConfig({
            vaultFactory: mockVaultFactory.address,
            codesInfo: {
                orderCode: code,
                feeCollectorCode: feeCollectorCode,
            },
            fromJetton: {
                jettonMinter: jettonMinter2.address,
            },
            randomHash: BigInt(0),
            amount: BigInt(0),
        }, vaultCode));

        order = blockchain.openContract(Order.createFromConfig({
            owner: deployer.address,
            vault: fakeVault.address,
            oppositeVault: fakeVault.address,
            feeInfo: null,
            exchangeInfo: {
                from: null,
                to: null,
                amount: toNano(0),
                priceRate: toNano(0),
                slippage: toNano(0),
            },
            createdAt: BigInt(0),
        }, code));


        const deployResult = await order.sendInit(fakeVault.getSender(), GAS_STORAGE + GAS_ORDER_INIT + GAS_EXCESS, {
            amount: toNano(0),
            priceRate: toNano(0),
            slippage: toNano(0),
            feeInfo: {
                provider: deployer.address,
                feeNum: BigInt(0),
                feeDenom: BigInt(0),
                matcherFeeNum: BigInt(0),
                matcherFeeDenom: BigInt(0),
            },
        });

        expect(deployResult.transactions).toHaveTransaction({
            from: fakeVault.address,
            to: order.address,
            deploy: true,
            success: true,
        });
    });

    it('Init Order -> Failed from not vault', async () => {
        // the check is done inside beforeEach
        // blockchain and order are ready to use
        const initResult = await order.sendInit(deployer.getSender(), GAS_STORAGE + GAS_ORDER_INIT + GAS_EXCESS, {
            amount: toNano(0),
            priceRate: toNano(0),
            slippage: toNano(0),
            feeInfo: {
                provider: deployer.address,
                feeNum: BigInt(0),
                feeDenom: BigInt(0),
                matcherFeeNum: BigInt(0),
                matcherFeeDenom: BigInt(0),
            },
        });

        expect(initResult.transactions).toHaveTransaction({
            from: deployer.address,
            to: order.address,
            success: false,
            exitCode: 403,
        });
    });

    it('Init Order -> Failed with not enough value', async () => {
        const initResult = await order.sendInit(fakeVault.getSender(), toNano(0.0001), {
            amount: toNano(0),
            priceRate: toNano(0),
            slippage: toNano(0),
            feeInfo: {
                provider: deployer.address,
                feeNum: BigInt(0),
                feeDenom: BigInt(0),
                matcherFeeNum: BigInt(0),
                matcherFeeDenom: BigInt(0),
            },
        });

        expect(initResult.transactions).toHaveTransaction({
            from: fakeVault.address,
            to: order.address,
            success: false,
        });
    });

    it('Init Order -> Failed with already initialized', async () => {
        const initResult = await order.sendInit(fakeVault.getSender(), GAS_STORAGE + GAS_ORDER_INIT + GAS_EXCESS, {
            amount: toNano(1),
            priceRate: toNano(0),
            slippage: toNano(0),
            feeInfo: {
                provider: deployer.address,
                feeNum: BigInt(0),
                feeDenom: BigInt(0),
                matcherFeeNum: BigInt(0),
                matcherFeeDenom: BigInt(0),
            },
        });

        const failedInitResult = await order.sendInit(fakeVault.getSender(), GAS_STORAGE + GAS_ORDER_INIT + GAS_EXCESS, {
            amount: toNano(1),
            priceRate: toNano(0),
            slippage: toNano(0),
            feeInfo: {
                provider: deployer.address,
                feeNum: BigInt(0),
                feeDenom: BigInt(0),
                matcherFeeNum: BigInt(0),
                matcherFeeDenom: BigInt(0),
            },
        });

        expect(failedInitResult.transactions).toHaveTransaction({
            from: order.address,
            to: fakeVault.address,
            success: true,
            op: 0xa597947e,
        });

    });

    it("Match Orders -> Bounce", async() => {
        const resInitVault1 = await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resInitVault2 = await vaultJetton2.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton2.address)
                    .storeAddress(jettonMinter2.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resMint2 = await jettonMinter2.sendMint(deployer.getSender(), deployer.address, toNano(100), null, null, null, undefined, undefined);
        const jettonWallet2 = getJettonWalletWrapper(blockchain, resMint2, jettonMinter2.address);

        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(1),
            vault: vaultJetton1.address,
            oppositeVault: vaultJetton2.address,
            owner: deployer.address,
            priceRate: 2n * PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter2.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        // printTransactionFees(resCreateOrder1.transactions, mapOpcode);
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);
        const resCreateOrder2 = await jettonWallet2.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(1),    
            vault: vaultJetton2.address,
            oppositeVault: vaultJetton1.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter1.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton2.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(1), // 1 jetton
        });
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: order2.address,
            exitCode: 430,
        })

        expect(res.transactions).toHaveTransaction({
            from: order2.address,
            to: order1.address,
            success: true,
            inMessageBounced: true
        })

        expect((await order1.getData()).exchangeInfo.amount).toBe(toNano(1));
    })

    it("Test Close Order", async () => {
        const resInitVault1 = await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });

        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(1),
            vault: vaultJetton1.address,
            oppositeVault: vaultJetton2.address,
            owner: deployer.address,
            priceRate: 2n * PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter2.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);
        expect((await order1.getData()).exchangeInfo.amount).toEqual(toNano(1));
        const res = await order1.sendCloseOrder(deployer.getSender(), GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);
        // printTransactionFees(res.transactions, mapOpcode);
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultJetton1.address,
            success: true,
        })
        expect((await order1.getData()).exchangeInfo.amount).toEqual(0n)
    })

    it("Test match and close order", async () => {
        // console.log("blockchain.config", loadConfig(blockchain.config))
        const resInitVault1 = await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resInitVault2 = await vaultJetton2.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton2.address)
                    .storeAddress(jettonMinter2.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resMint2 = await jettonMinter2.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet2 = getJettonWalletWrapper(blockchain, resMint2, jettonMinter2.address);
        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultJetton2.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter2.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        // printTransactionFees(resCreateOrder1.transactions, mapOpcode);
        
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);
        const resCreateOrder2 = await jettonWallet2.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(10),
            vault: vaultJetton2.address,
            oppositeVault: vaultJetton1.address,
            owner: deployer.address,
            priceRate: 10n * PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton2.address);
        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultJetton1.address,
            success: true,
        })
        expect(res.transactions).toHaveTransaction({
            from: order2.address,
            to: vaultJetton2.address,
            success: true,
        })
        const vaultTonBalanceBeforeCloseOrder1 = (await blockchain.getContract(vaultJetton1.address)).balance;
        const orderTonBalanceBeforeCloseOrder1 = (await blockchain.getContract(order1.address)).balance;
        const resCloseOrder1 = await order1.sendCloseOrder(deployer.getSender(), GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);
        const vaultTonBalanceAfterCloseOrder1 = (await blockchain.getContract(vaultJetton1.address)).balance;
        const orderTonBalanceAfterCloseOrder1 = (await blockchain.getContract(order1.address)).balance;
        // console.log("vaultTonBalanceBeforeCloseOrder1", vaultTonBalanceBeforeCloseOrder1);
        // console.log("vaultTonBalanceAfterCloseOrder1", vaultTonBalanceAfterCloseOrder1);
        // console.log("orderTonBalanceBeforeCloseOrder1", orderTonBalanceBeforeCloseOrder1);
        // console.log("orderTonBalanceAfterCloseOrder1", orderTonBalanceAfterCloseOrder1);
        // printTransactionFees(resCloseOrder1.transactions, mapOpcode);
        expect(resCloseOrder1.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultJetton1.address,
            success: true,
        })
        expect((await order1.getData()).exchangeInfo.amount).toEqual(0n)

        const vaultTonBalanceBeforeCloseOrder2 = (await blockchain.getContract(vaultJetton2.address)).balance;
        const resCloseOrder2 = await order2.sendCloseOrder(deployer.getSender(), GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);
        const vaultTonBalanceAfterCloseOrder2 = (await blockchain.getContract(vaultJetton2.address)).balance;
        // console.log("vaultTonBalanceBeforeCloseOrder2", vaultTonBalanceBeforeCloseOrder2);
        // console.log("vaultTonBalanceAfterCloseOrder2", vaultTonBalanceAfterCloseOrder2);
        // printTransactionFees(resCloseOrder2.transactions, mapOpcode);
        expect(resCloseOrder2.transactions).toHaveTransaction({
            from: order2.address,
            to: vaultJetton2.address,
            success: true,
        })
        expect((await order2.getData()).exchangeInfo.amount).toEqual(0n)
    })

    it("Match Orders jetton -> jetton", async () => {
        const resInitVault1 = await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resInitVault2 = await vaultJetton2.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton2.address)
                    .storeAddress(jettonMinter2.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resMint2 = await jettonMinter2.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet2 = getJettonWalletWrapper(blockchain, resMint2, jettonMinter2.address);

        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultJetton2.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter2.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })

        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);
        const resCreateOrder2 = await jettonWallet2.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(10),
            vault: vaultJetton2.address,
            oppositeVault: vaultJetton1.address,
            owner: deployer.address,
            priceRate: 10n * PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton2.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(100),
        });
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultJetton1.address,
            success: true,
        })

        expect(res.transactions).toHaveTransaction({
            from: order2.address,
            to: vaultJetton2.address,
            success: true,
        })
    })

    it("Match Orders jetton -> ton", async () => {
        const resInitVault1 = await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resInitVault2 = await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);

        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })

        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);
        const resCreateOrder2 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 5,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultTon.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(100),
        });
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultJetton1.address,
            success: true,
        })

        expect(res.transactions).toHaveTransaction({
            from: order2.address,
            to: vaultTon.address,
            success: true,
        })
    })

    it("Match Orders ton -> jetton", async () => {
        const resInitVault1 = await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        const resInitVault2 = await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);

        // First order: TON -> jetton
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        // printTransactionFees(resCreateOrder1.transactions, mapOpcode);
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        // Second order: jetton -> TON (reverse)
        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        // printTransactionFees(resCreateOrder2.transactions, mapOpcode);
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });
        // printTransactionFees(res.transactions, mapOpcode);
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultTon.address,
            success: true,
        })

        expect(res.transactions).toHaveTransaction({
            from: order2.address,
            to: vaultJetton1.address,
            success: true,
        })

        const order1Data = await order1.getData();
        const order2Data = await order2.getData();
        // console.log("order1Data", order1Data);
        // console.log("order2Data", order2Data);
    })

    it('MatchOrder -> Failed with not enough gas', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH - toNano(0.001), {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        expect(res.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: false,
            exitCode: 422,
        })
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: deployer.address,
            success: true,
            inMessageBounced: true
        })
    });

    it('MatchOrder -> Success with enough gas', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultTon.address,
            success: true,
            op: 0x12966c79
        })
        expect(res.transactions).toHaveTransaction({
            from: vaultTon.address,
            to: deployer.address,
            success: true,
        })
        expect(res.transactions).toHaveTransaction({
            from: order2.address,
            to: vaultJetton1.address,
            success: true,
            op: 0x12966c79
        })
        expect(res.transactions).toHaveTransaction({
            to: jettonWallet1.address,
            success: true,
            op: 0x178d4519
        })
    });

    it('MatchOrder -> Failed with amount not available (amount == 0)', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        const match2 = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });
        expect(match2.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: false,
            exitCode: 406,
        })

        expect(match2.transactions).toHaveTransaction({
            from: order1.address,
            to: deployer.address,
            success: true,
            inMessageBounced: true
        })
    });

    // Already tested
    // it('MatchOrder -> Success with amount available', async () => {
    // });

    it('MatchOrder -> Failed with invalid amount (msg.amount > exchangeInfo.amount)', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(11),
        });
        expect(res.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: false,
            exitCode: 407,
        })

        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: deployer.address,
            success: true,
            inMessageBounced: true
        })
    });

    // Already tested
    // it('MatchOrder -> Success with valid amount', async () => {
    // });

    it('InternalMatchOrder -> Failed with invalid sender', async () => {
        // TODO: Add test logic for assert(in.senderAddress == generatedAnotherOrderAddress) throw ERR_INVALID_SENDER;
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON + GAS_EXCESS, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendInternalMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            matcher: deployer.address,
            feeInfo: {
                provider: deployer.address,
                feeNum: 1,
                feeDenom: 1000,
                matcherFeeNum: 1,
                matcherFeeDenom: 1000,
            },
            matchExchangeInfo: {
                amount: toNano(10),
                priceRate: 10n * PRICE_PRECISION,
                slippage: SLIPPAGE_PRECISION * 2n / 100n,
            },
            createdAt: (await order2.getData()).createdAt,
        });
        expect(res.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: false,
            exitCode: 403,
        })
    });

    it('InternalMatchOrder -> Success with valid sender', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: order2.address,
            success: true,
            op: 0xdfe29f63
        })
    });

    it('InternalMatchOrder -> Failed with invalid slippage', async () => {
        // TODO: Add test logic for assert ((exchangeInfo.amount > 0) && (compareSlippage == 0) && (anotherCompareSlippage == 0)) throw ERR_INVALID_SLIPPAGE;
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION / 10000n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: order2.address,
            success: false,
            op: 0xdfe29f63,
            exitCode: 430,
        })
    });

    it('InternalMatchOrder -> Success with valid slippage', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON + GAS_EXCESS, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        // Match orders - this will trigger InternalMatchOrder with valid slippage
        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: order2.address,
            success: true,
            op: 0xdfe29f63, // OP_CODE_INTERNAL_MATCH_ORDER
        });
    });

    
    it('SuccessMatch -> Failed with invalid sender', async () => {
        // TODO: Add test logic for assert(in.senderAddress == generatedAnotherOrderAddress) throw ERR_INVALID_SENDER;
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION / 10000n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendSuccessMatch(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            anotherOrderCreatedAt: (await order2.getData()).createdAt,
            matcher: deployer.address,
            feeInfo: {
                provider: deployer.address,
                feeNum: 1,
                feeDenom: 1000,
                matcherFeeNum: 1,
                matcherFeeDenom: 1000,
            },
            matchExchangeInfo: {
                startAmount: toNano(10),
                amount: toNano(10),
            },
        });

        expect(res.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: false,
            exitCode: 403,
        })

    });

    it('SuccessMatch -> Success with valid sender', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        const res = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        expect(res.transactions).toHaveTransaction({
            from: order2.address,
            to: order1.address,
            success: true,
            op: 0x55feb42a
        })
    });

    it('CloseOrder -> Failed with not enough gas', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON + GAS_EXCESS, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        // Send with gas less than GAS_ORDER_CLOSE_ORDER
        const res = await order1.sendCloseOrder(deployer.getSender(), GAS_ORDER_CLOSE_ORDER - toNano(0.01));
        expect(res.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: false,
            exitCode: 422, // ERR_INSUFFICIENT_GAS
        });
    });

    it('CloseOrder -> Success with enough gas', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON + GAS_EXCESS, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        })
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        // Send with gas >= GAS_ORDER_CLOSE_ORDER
        const res = await order1.sendCloseOrder(deployer.getSender(), GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);
        expect(res.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: true,
        });
        expect(res.transactions).toHaveTransaction({
            from: order1.address,
            to: vaultTon.address,
            success: true,
            op: 0xa597947e, // OP_CODE_CLOSE_ORDER_VAULT
        });
        expect(res.transactions).toHaveTransaction({
            from: vaultTon.address,
            to: deployer.address,
            success: true,
            op: 0x15082c35, // OP_CODE_SWAP_TON
        });
    });

    it('CloseOrder -> closeFlag prevents MatchOrder', async () => {
        const orderOwner = await blockchain.treasury('orderOwner');
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });

        const resMint = await jettonMinter1.sendMint(deployer.getSender(), orderOwner.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint, jettonMinter1.address);

        const resCreateOrder = await jettonWallet1.sendCreateOrder(orderOwner.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: orderOwner.address,
            priceRate: 10n * PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order1 = getOrderWrapper(blockchain, resCreateOrder, vaultJetton1.address);

        // Close order
        const closeRes = await order1.sendCloseOrder(orderOwner.getSender(), GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);
        expect(closeRes.transactions).toHaveTransaction({
            from: orderOwner.address,
            to: order1.address,
            success: true,
            op: 0x52e80bac,
        });

        // Try to match after close - should fail with ERR_CLOSE_FLAG (433)
        const matchRes = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: deployer.address,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
            amount: toNano(10),
        });
        expect(matchRes.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: false,
            exitCode: 433, // ERR_CLOSE_FLAG
        });
    });

    it('CloseOrder -> closeFlag prevents InternalMatchOrder (bounce with penalty)', async () => {
        const orderOwner2 = await blockchain.treasury('orderOwner2');
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        await vaultJetton2.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton2.address)
                    .storeAddress(jettonMinter2.address)
                .endCell()
            }),
        });

        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resMint2 = await jettonMinter2.sendMint(deployer.getSender(), orderOwner2.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet2 = getJettonWalletWrapper(blockchain, resMint2, jettonMinter2.address);

        // Create order1 (jetton1 -> jetton2)
        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultJetton2.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter2.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);

        // Create order2 (jetton2 -> jetton1)
        const resCreateOrder2 = await jettonWallet2.sendCreateOrder(orderOwner2.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(10),
            vault: vaultJetton2.address,
            oppositeVault: vaultJetton1.address,
            owner: orderOwner2.address,
            priceRate: 10n * PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter1.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton2.address);

        // Close order2 BEFORE matching
        await order2.sendCloseOrder(orderOwner2.getSender(), GAS_ORDER_CLOSE_ORDER + GAS_EXCESS);

        // Try to match order1 with closed order2
        const matchRes = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: orderOwner2.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(10),
        });

        // InternalMatchOrder should fail on order2 with closeFlag error
        expect(matchRes.transactions).toHaveTransaction({
            from: order1.address,
            to: order2.address,
            success: false,
            exitCode: 433, // ERR_CLOSE_FLAG
        });

        // The bounce should be handled by order1 with penalty
        // (order1 amount should be restored)
        const order1Data = await order1.getData();
        expect(order1Data.exchangeInfo.amount).toEqual(toNano(100));
    });

    it('MatchOrder -> Penalty when targeting non-existent order address (computePhase == null)', async () => {
        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });

        const resMint = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint, jettonMinter1.address);

        // Create order1 (jetton1 -> TON)
        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 2n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);

        const order1DataBefore = await order1.getData();
        expect(order1DataBefore.exchangeInfo.amount).toEqual(toNano(100));

        // Try to match with a non-existent order (random owner + random createdAt)
        const fakeOwner = await blockchain.treasury('fakeOwner');
        const matchRes = await order1.sendMatchOrder(deployer.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: fakeOwner.address,
            createdAt: 12345678,
            amount: toNano(50),
        });

        // MatchOrder on order1 succeeds — reduces amount and sends InternalMatchOrder
        expect(matchRes.transactions).toHaveTransaction({
            from: deployer.address,
            to: order1.address,
            success: true,
            op: 0x47FF7E25, // MatchOrder
        });

        // InternalMatchOrder goes to non-existent address → bounces
        expect(matchRes.transactions).toHaveTransaction({
            from: order1.address,
            success: false, // bounced from uninit contract
            op: 0xDFE29F63, // InternalMatchOrder
        });

        // Bounce handler succeeds — detects computePhase == null → applies penalty
        expect(matchRes.transactions).toHaveTransaction({
            to: order1.address,
            inMessageBounced: true,
            success: true,
            exitCode: 0,
        });

        // Penalty: remaining TON burned to zero address
        expect(matchRes.transactions).toHaveTransaction({
            from: order1.address,
            op: 0,
            success: false, // zero address is uninitialized
        });

        // Amount is restored after bounce
        const order1DataAfter = await order1.getData();
        expect(order1DataAfter.exchangeInfo.amount).toEqual(toNano(100));
    });

    it('MatchOrder -> Non-penalty bounce: return TON to matcher when order depleted (ERR_AMOUNT_NOT_AVAILABLE)', async () => {
        const matcher = await blockchain.treasury('matcher');
        const orderOwner2 = await blockchain.treasury('orderOwner2');

        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });
        await vaultJetton2.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton2.address)
                    .storeAddress(jettonMinter2.address)
                .endCell()
            }),
        });

        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), deployer.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);
        const resMint2 = await jettonMinter2.sendMint(deployer.getSender(), orderOwner2.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet2 = getJettonWalletWrapper(blockchain, resMint2, jettonMinter2.address);

        // Create order1 (jetton1 -> jetton2, amount=200, rate=0.1)
        const resCreateOrder1 = await jettonWallet1.sendCreateOrder(deployer.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(200),
            vault: vaultJetton1.address,
            oppositeVault: vaultJetton2.address,
            owner: deployer.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter2.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultJetton1.address);

        // Create order2 (jetton2 -> jetton1, amount=10, rate=10)
        const resCreateOrder2 = await jettonWallet2.sendCreateOrder(orderOwner2.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(10),
            vault: vaultJetton2.address,
            oppositeVault: vaultJetton1.address,
            owner: orderOwner2.address,
            priceRate: 10n * PRICE_PRECISION,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter1.address,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton2.address);

        // First match: fully deplete order2 (match 100 jetton1 → gets 10 jetton2 from order2)
        const firstMatch = await order1.sendMatchOrder(matcher.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: orderOwner2.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(100),
        });

        // Verify first match succeeded
        expect(firstMatch.transactions).toHaveTransaction({
            from: order2.address,
            to: order1.address,
            success: true,
            op: 0x55feb42a, // SuccessMatch
        });

        // Verify order2 is now depleted
        const order2DataAfterFirstMatch = await order2.getData();
        expect(order2DataAfterFirstMatch.exchangeInfo.amount).toEqual(0n);

        // order1 should have 100 remaining (200 - 100 matched)
        const order1DataAfterFirstMatch = await order1.getData();
        expect(order1DataAfterFirstMatch.exchangeInfo.amount).toEqual(toNano(100));

        // Second match: try to match order1 with depleted order2
        const secondMatch = await order1.sendMatchOrder(matcher.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: orderOwner2.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(50),
        });

        // MatchOrder on order1 succeeds (order1 still has amount)
        expect(secondMatch.transactions).toHaveTransaction({
            from: matcher.address,
            to: order1.address,
            success: true,
            op: 0x47ff7e25, // MatchOrder
        });

        // InternalMatchOrder to order2 fails with ERR_AMOUNT_NOT_AVAILABLE (406)
        expect(secondMatch.transactions).toHaveTransaction({
            from: order1.address,
            to: order2.address,
            success: false,
            exitCode: 406, // ERR_AMOUNT_NOT_AVAILABLE
            op: 0xdfe29f63, // InternalMatchOrder
        });

        // Bounce handler succeeds — exitCode=406 is NOT penalty → return to matcher
        expect(secondMatch.transactions).toHaveTransaction({
            to: order1.address,
            inMessageBounced: true,
            success: true,
            exitCode: 0,
        });

        // TON returned to matcher via OP_CODE_RETURN_MATCHER_FAILED (not penalty)
        expect(secondMatch.transactions).toHaveTransaction({
            from: order1.address,
            to: matcher.address,
            success: true,
            op: 0xecd3ad8e, // OP_CODE_RETURN_MATCHER_FAILED
        });

        // No penalty: should NOT have transaction to zero address
        expect(secondMatch.transactions).not.toHaveTransaction({
            from: order1.address,
            op: 0,
            success: false,
        });

        // Amount is restored after bounce
        const order1DataAfter = await order1.getData();
        expect(order1DataAfter.exchangeInfo.amount).toEqual(toNano(100));
    });

    it('Partial matches with rate != 1:1 — verify exact exchange amounts (PRICE_PRECISION math)', async () => {
        // rate = 10: 1 TON = 10 jettons
        // order1: 10 TON  → wants jetton1, priceRate = 10 * PRICE_PRECISION
        // order2: 100 jetton1 → wants TON, priceRate = PRICE_PRECISION / 10
        // Contract math:
        //   anotherGetAmount = mulDivFloor(matchAmount, priceRate, PRICE_PRECISION) = matchAmount * 10
        //   getAmount = mulDivFloor(anotherGetAmount, PRICE_PRECISION, priceRate) = anotherGetAmount / 10
        //   order2.amount -= anotherGetAmount (InternalMatchOrder)
        //   order1.amount -= matchAmount (MatchOrder), then += (startAmount - getAmount) in SuccessMatch

        const matcher = await blockchain.treasury('matcher');
        const orderOwner2 = await blockchain.treasury('orderOwner2');

        await vaultTon.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
        });
        await vaultJetton1.sendInitVault(mockVaultFactory.getSender(), GAS_STORAGE + GAS_EXCESS, {
            creator: null,
            jettonWalletAddress: contractAddress(0, {
                code: jettonWalletCodeCell,
                data: beginCell()
                    .storeUint(0, 4)
                    .storeCoins(0)
                    .storeAddress(vaultJetton1.address)
                    .storeAddress(jettonMinter1.address)
                .endCell()
            }),
        });

        const resMint1 = await jettonMinter1.sendMint(deployer.getSender(), orderOwner2.address, toNano(1000), null, null, null, undefined, undefined);
        const jettonWallet1 = getJettonWalletWrapper(blockchain, resMint1, jettonMinter1.address);

        // Create order1 (TON → jetton1, amount=10 TON, rate=10)
        const resCreateOrder1 = await vaultTon.sendCreateOrder(deployer.getSender(), toNano(10) + GAS_CREATE_ORDER_TON + GAS_EXCESS, {
            amount: toNano(10),
            priceRate: 10n * PRICE_PRECISION,
            oppositeVault: vaultJetton1.address,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: jettonMinter1.address,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order1 = getOrderWrapper(blockchain, resCreateOrder1, vaultTon.address);

        // Create order2 (jetton1 → TON, amount=100 jettons, rate=0.1)
        const resCreateOrder2 = await jettonWallet1.sendCreateOrder(orderOwner2.getSender(), toNano(0.05) + GAS_CREATE_ORDER_JETTON + GAS_EXCESS, {
            jettonAmount: toNano(100),
            vault: vaultJetton1.address,
            oppositeVault: vaultTon.address,
            owner: orderOwner2.address,
            priceRate: PRICE_PRECISION / 10n,
            slippage: SLIPPAGE_PRECISION * 5n / 100n,
            toJettonMinter: null,
            forwardTonAmount: GAS_CREATE_ORDER_JETTON,
            providerFee: deployer.address,
            feeNum: 1,
            feeDenom: 1000,
            matcherFeeNum: 1,
            matcherFeeDenom: 1000,
            createdAt: Math.round(Number(new Date().getTime() / 1000)),
        });
        const order2 = getOrderWrapper(blockchain, resCreateOrder2, vaultJetton1.address);

        // Verify initial amounts
        expect((await order1.getData()).exchangeInfo.amount).toEqual(toNano(10));
        expect((await order2.getData()).exchangeInfo.amount).toEqual(toNano(100));

        // ========== MATCH 1: 5 TON ==========
        // anotherGetAmount = 5 * 10 = 50 jettons (order2 gives)
        // getAmount = 50 / 10 = 5 TON (order1 gives)
        // order1: 10 - 5 = 5 TON
        // order2: 100 - 50 = 50 jettons
        const match1 = await order1.sendMatchOrder(matcher.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: orderOwner2.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(5),
        });

        expect(match1.transactions).toHaveTransaction({
            from: order1.address,
            to: order2.address,
            success: true,
            op: 0xdfe29f63, // InternalMatchOrder
        });
        expect(match1.transactions).toHaveTransaction({
            from: order2.address,
            to: order1.address,
            success: true,
            op: 0x55feb42a, // SuccessMatch
        });

        const order1AfterMatch1 = await order1.getData();
        const order2AfterMatch1 = await order2.getData();
        expect(order1AfterMatch1.exchangeInfo.amount).toEqual(toNano(5));   // 10 - 5 = 5 TON
        expect(order2AfterMatch1.exchangeInfo.amount).toEqual(toNano(50));  // 100 - 50 = 50 jettons

        // ========== MATCH 2: 3 TON ==========
        // anotherGetAmount = 3 * 10 = 30 jettons
        // getAmount = 30 / 10 = 3 TON
        // order1: 5 - 3 = 2 TON
        // order2: 50 - 30 = 20 jettons
        const match2 = await order1.sendMatchOrder(matcher.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: orderOwner2.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(3),
        });

        expect(match2.transactions).toHaveTransaction({
            from: order2.address,
            to: order1.address,
            success: true,
            op: 0x55feb42a, // SuccessMatch
        });

        const order1AfterMatch2 = await order1.getData();
        const order2AfterMatch2 = await order2.getData();
        expect(order1AfterMatch2.exchangeInfo.amount).toEqual(toNano(2));   // 5 - 3 = 2 TON
        expect(order2AfterMatch2.exchangeInfo.amount).toEqual(toNano(20));  // 50 - 30 = 20 jettons

        // ========== MATCH 3: 2 TON (full — both orders depleted) ==========
        // anotherGetAmount = 2 * 10 = 20 jettons (== order2.amount → full match)
        // getAmount = 20 / 10 = 2 TON
        // order1: 2 - 2 = 0 TON
        // order2: 20 - 20 = 0 jettons
        const match3 = await order1.sendMatchOrder(matcher.getSender(), GAS_ORDER_FULL_MATCH + GAS_EXCESS, {
            anotherOrderOwner: orderOwner2.address,
            createdAt: (await order2.getData()).createdAt,
            amount: toNano(2),
        });

        expect(match3.transactions).toHaveTransaction({
            from: order2.address,
            to: order1.address,
            success: true,
            op: 0x55feb42a, // SuccessMatch
        });

        const order1AfterMatch3 = await order1.getData();
        const order2AfterMatch3 = await order2.getData();
        expect(order1AfterMatch3.exchangeInfo.amount).toEqual(toNano(0));   // fully matched
        expect(order2AfterMatch3.exchangeInfo.amount).toEqual(toNano(0));   // fully matched
    });
});
