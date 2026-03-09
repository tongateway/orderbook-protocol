import { Address, toNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Order } from '../wrappers/Order';
import { GAS_ORDER_FULL_MATCH, GAS_EXCESS } from '../tests/Helper';

/**
 * Match two orders.
 *
 * The matcher sends MatchOrder to order1, which triggers:
 * 1. order1 sends InternalMatchOrder to order2
 * 2. order2 validates slippage, calculates amounts, sends SuccessMatch back
 * 3. Both orders send VaultTransferJetton to their vaults
 *
 * Parameters:
 * - ORDER_ADDRESS: the order that initiates the match (order1)
 * - ANOTHER_ORDER_OWNER: owner of the opposite order (order2)
 * - ANOTHER_ORDER_CREATED_AT: creation timestamp of order2 (from order2.getData().createdAt)
 * - MATCH_AMOUNT: amount to match (in order1's asset units)
 */
export async function run(provider: NetworkProvider) {
    // TODO: Replace with your actual addresses and values
    // const ORDER_ADDRESS = Address.parse("TODO_ORDER_ADDRESS");
    // const ANOTHER_ORDER_OWNER = Address.parse("TODO_ANOTHER_ORDER_OWNER_ADDRESS");
    // const ANOTHER_ORDER_CREATED_AT = 0; // TODO: get from order2.getData().createdAt
    // const MATCH_AMOUNT = toNano("10");  // Amount in order1's asset units
    //
    // const order = provider.open(Order.createFromAddress(ORDER_ADDRESS));
    //
    // await order.sendMatchOrder(
    //     provider.sender(),
    //     GAS_ORDER_FULL_MATCH + GAS_EXCESS,
    //     {
    //         anotherOrderOwner: ANOTHER_ORDER_OWNER,
    //         createdAt: ANOTHER_ORDER_CREATED_AT,
    //         amount: MATCH_AMOUNT,
    //     }
    // );
    //
    // console.log('Match order sent');
}
