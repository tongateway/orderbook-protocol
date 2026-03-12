import { Address } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Order } from '../wrappers/Order';
import { GAS_ORDER_CLOSE_ORDER, GAS_EXCESS } from '../tests/Helper';

/**
 * Close an order.
 *
 * Only the order owner can close it.
 * Remaining amount is returned to the owner via the vault.
 * After closing, the order's closeFlag is set to true.
 */
export async function run(provider: NetworkProvider) {
    // TODO: Replace with your actual order address
    // const ORDER_ADDRESS = Address.parse("TODO_ORDER_ADDRESS");
    //
    // const order = provider.open(Order.createFromAddress(ORDER_ADDRESS));
    //
    // await order.sendCloseOrder(
    //     provider.sender(),
    //     GAS_ORDER_CLOSE_ORDER + GAS_EXCESS,
    // );
    //
    // console.log('Close order sent');
}
