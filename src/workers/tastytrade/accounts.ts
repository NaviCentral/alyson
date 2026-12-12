import type { Account } from '../../shared/broker'
import type { TastytradeClient } from './client'

// GET /customers/me/accounts (openapi/accounts-and-customers.yaml, checked 2026-12-11).
export interface AccountItem {
  account: {
    'account-number': string
    nickname?: string | null
    'account-type-name'?: string | null
    'margin-or-cash'?: string | null
    'is-closed'?: boolean | null
  }
  'authority-level'?: string
}

// Closed accounts are left out.
export function toAccounts(items: readonly AccountItem[]): Account[] {
  return items
    .filter((item) => item.account && !item.account['is-closed'])
    .map(({ account }) => {
      const number = account['account-number']
      const type = account['account-type-name']?.trim() || 'Account'
      return {
        number,
        name: account.nickname?.trim() || type,
        suffix: number.slice(-4),
        type,
        margin: account['margin-or-cash'] === 'Margin'
      }
    })
}

export async function readAccounts(client: TastytradeClient): Promise<Account[]> {
  const data = await client.get<{ items: AccountItem[] }>('/customers/me/accounts')
  const items = data.items ?? []
  for (const item of items) client.hide(item.account?.['account-number'] ?? '')
  return toAccounts(items)
}
