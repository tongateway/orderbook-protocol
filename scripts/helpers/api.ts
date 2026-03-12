/**
 * API client for api.open4dev.xyz
 *
 * Fetches orders and vaults from the Open4Dev REST API.
 */

const API_BASE_URL = 'https://api.open4dev.xyz/api/v1';

// ─── API response types ────────────────────────────────────────────────

export interface ApiOrder {
    id: number;
    title: string;
    raw_address: string;
    wallet_id: number;
    created_at: string;
    vault_id: number;
    status: string;
    amount: number;
    initial_amount: number;
    price_rate: number;
    slippage: number;
    from_coin_id: number;
    to_coin_id: number;
    provider_raw_address: string;
    fee_num: number;
    fee_denom: number;
    matcher_fee_num: number;
    matcher_fee_denom: number;
    opposite_vault_id: number;
    pending_match_at: string | null;
}

export interface ApiVault {
    ID: number;
    FactoryID: number;
    RawAddress: string;
    CreatedAt: string;
    JettonMinterAddress: string | null;
    Type: string; // "ton" | "jetton"
    JettonWalletCode: string | null;
    Factory: unknown;
}

// ─── Fetch helpers ──────────────────────────────────────────────────────

/**
 * Fetch deployed orders for a given owner.
 *
 * @param ownerRawAddress — wallet address in raw format ("0:hex…")
 * @param status — order status filter (default: "deployed")
 */
export async function fetchOrders(
    ownerRawAddress: string,
    status: string = 'deployed',
): Promise<ApiOrder[]> {
    const allOrders: ApiOrder[] = [];
    const limit = 100;
    let offset = 0;

    while (true) {
        const url = new URL(`${API_BASE_URL}/orders`);
        url.searchParams.set('owner_raw_address', ownerRawAddress);
        url.searchParams.set('status', status);
        url.searchParams.set('limit', String(limit));
        url.searchParams.set('offset', String(offset));

        const response = await fetch(url.toString());
        if (!response.ok) {
            throw new Error(`API error ${response.status}: ${await response.text()}`);
        }

        const data = (await response.json()) as { orders: ApiOrder[] };
        const orders = data.orders ?? [];
        allOrders.push(...orders);

        if (orders.length < limit) break; // last page
        offset += limit;
    }

    return allOrders;
}

/**
 * Fetch all vaults from the API.
 */
export async function fetchVaults(): Promise<ApiVault[]> {
    const allVaults: ApiVault[] = [];
    const limit = 100;
    let offset = 0;

    while (true) {
        const url = new URL(`${API_BASE_URL}/vaults`);
        url.searchParams.set('limit', String(limit));
        url.searchParams.set('offset', String(offset));

        const response = await fetch(url.toString());
        if (!response.ok) {
            throw new Error(`API error ${response.status}: ${await response.text()}`);
        }

        const data = (await response.json()) as { vaults: ApiVault[] };
        const vaults = data.vaults ?? [];
        allVaults.push(...vaults);

        if (vaults.length < limit) break; // last page
        offset += limit;
    }

    return allVaults;
}
