import { Address, beginCell, Cell, Contract, contractAddress, ContractProvider, Sender, SendMode } from '@ton/core';


export type CodesInfo = {
    orderCode: Cell;
    feeCollectorCode: Cell;
}

export type JettonInfo = {
    jettonMinter: Address;
}

export type VaultJettonConfig = {
    vaultFactory: Address;
    codesInfo: CodesInfo;
    fromJetton: JettonInfo;
    randomHash: bigint;
    amount: bigint;
};

export function vaultJettonConfigToCell(config: VaultJettonConfig): Cell {
    return beginCell()
        .storeAddress(null) // jettonWalletAddress = null (address?)
        .storeAddress(config.vaultFactory)
        .storeRef(
            beginCell()
                .storeRef(config.codesInfo.orderCode)
                .storeRef(config.codesInfo.feeCollectorCode)
            .endCell()
            )
        .storeMaybeRef(beginCell().storeAddress(config.fromJetton.jettonMinter).endCell())
        .storeUint(config.randomHash, 256)
        .storeCoins(config.amount)
        .endCell();
}

export class VaultJetton implements Contract {
    constructor(readonly address: Address, readonly init?: { code: Cell; data: Cell }) {}

    static createFromAddress(address: Address) {
        return new VaultJetton(address);
    }

    static createFromConfig(config: VaultJettonConfig, code: Cell, workchain = 0) {
        const data = vaultJettonConfigToCell(config);
        const init = { code, data };
        return new VaultJetton(contractAddress(workchain, init), init);
    }

    async sendDeploy(provider: ContractProvider, via: Sender, value: bigint) {
        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body: beginCell()
            .storeUint(0x2717c4a2, 32)
            .endCell(),
        });
    }

    async sendInitVault(provider: ContractProvider, via: Sender, value: bigint, params: {
        creator: Address | null,
        jettonWalletAddress: Address,
    }) {
        var creatorAddress: Address | null = params.creator;
        if (params.creator === null) {
            creatorAddress = via.address!;
        }
        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body: beginCell()
            .storeUint(0x2717c4a2, 32)
            .storeAddress(creatorAddress)
            .storeAddress(params.jettonWalletAddress)
            .endCell(),
        });
    }

    // Only for testing
    async sendVaultJettonTransfer(provider: ContractProvider, via: Sender, value: bigint, params: {
        feeInfo: {
            provider: Address,
            feeNum: number,
            feeDenom: number,
            matcherFeeNum: number,
            matcherFeeDenom: number,
        },
        orderOwner: Address,
        oppositeVault: Address,
        matcher: Address,
        anotherOwnerOrder: Address,
        toJettonMinter: Address | null,
        amountTransfer: bigint,
        createdAtOrder: number,
    }) {
        const feeInfoCell = beginCell()
            .storeAddress(params.feeInfo.provider)
            .storeUint(params.feeInfo.feeNum, 14)
            .storeUint(params.feeInfo.feeDenom, 14)
            .storeUint(params.feeInfo.matcherFeeNum, 14)
            .storeUint(params.feeInfo.matcherFeeDenom, 14)
        .endCell();
        const addressesCell = beginCell()
            .storeAddress(params.orderOwner)
            .storeAddress(params.matcher)
            .storeAddress(params.anotherOwnerOrder)
        .endCell();
        let toJettonCell: Cell | null = null;
        if (params.toJettonMinter) {
            toJettonCell = beginCell()
                .storeAddress(params.toJettonMinter)
            .endCell();
        }

        const bodyVaultJettonTransfer = beginCell()
            .storeUint(0x12966c79, 32)
            .storeRef(addressesCell)
            .storeAddress(params.oppositeVault)
            .storeMaybeRef(toJettonCell)
            .storeCoins(params.amountTransfer)
            .storeUint(params.createdAtOrder, 32)
            .storeRef(feeInfoCell)
        .endCell();
        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body: bodyVaultJettonTransfer,
        });
    }

    // Only for testing
    async sendCloseOrder(provider: ContractProvider, via: Sender, value: bigint, params: {
        orderOwner: Address,
        oppositeVault: Address,
        toJetton: {
            jettonMinter: Address | null,
        },
        amountTransfer: bigint,
        createdAtOrder: number,
    }) {
        let toJettonCell: Cell | null = null;
        if (params.toJetton.jettonMinter) {
            toJettonCell = beginCell()
                .storeAddress(params.toJetton.jettonMinter)
            .endCell();
        }

        const bodyCloseOrder = beginCell()
            .storeUint(0xa597947e, 32)
            .storeAddress(params.orderOwner)
            .storeAddress(params.oppositeVault)
            .storeMaybeRef(toJettonCell)
            .storeCoins(params.amountTransfer)
            .storeUint(params.createdAtOrder, 32)
        .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body: bodyCloseOrder,
        });
    }

    // Only for testing
    async sendWithDraw(provider: ContractProvider, via: Sender, value: bigint, params: {
        feeAddress: Address,
        amount: bigint,
    }) {
        const bodyWithDraw = beginCell()
            .storeUint(0xee83652a, 32)
            .storeAddress(params.feeAddress)
            .storeCoins(params.amount)
        .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body: bodyWithDraw,
        });
    }

    async getData(provider: ContractProvider) {
        const { stack } = await provider.get('getData', []);
        return {
            jettonWalletAddress: stack.readAddressOpt(),
            jettonMaster: stack.readCellOpt(),
            randomHash_hex: stack.readBigNumber().toString(16),
            vaultFactory: stack.readAddress(),
            amount: stack.readBigNumber(),
        };
    }

    async getCodes(provider: ContractProvider) {
        const { stack } = await provider.get('getCodes', []);
        return {
            orderCode: stack.readCell(),
            feeCollectorCode: stack.readCell(),
        };
    }
}
