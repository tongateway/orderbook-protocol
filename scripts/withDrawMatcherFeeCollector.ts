import { Address } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { FeeCollector } from '../wrappers/MatcherFeeCollector';
import { GAS_FEE_COLLECTOR_WITHDRAW } from '../tests/Helper';

/**
 * Withdraw accumulated fees from FeeCollector.
 *
 * Only the owner (matcher) can withdraw.
 * FeeCollector is a per-vault per-matcher contract that accumulates matcher fees.
 */
export async function run(provider: NetworkProvider) {
    // TODO: Replace with your actual FeeCollector address
    // const FEE_COLLECTOR_ADDRESS = Address.parse("TODO_FEE_COLLECTOR_ADDRESS");
    //
    // const feeCollector = provider.open(FeeCollector.createFromAddress(FEE_COLLECTOR_ADDRESS));
    //
    // await feeCollector.sendWithDraw(
    //     provider.sender(),
    //     GAS_FEE_COLLECTOR_WITHDRAW,
    // );
    //
    // console.log('Withdraw fees sent');
}
