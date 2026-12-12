import type { Balance, Position } from '../../shared/broker'
import { TastytradeError, type TastytradeClient } from './client'

// Balances and positions. Stream P builds them.

export async function readBalances(client: TastytradeClient, account: string): Promise<Balance> {
  void client
  void account
  throw new TastytradeError('Balances are not built yet', 'failed')
}

export async function readPositions(
  client: TastytradeClient,
  account: string
): Promise<Position[]> {
  void client
  void account
  throw new TastytradeError('Positions are not built yet', 'failed')
}
