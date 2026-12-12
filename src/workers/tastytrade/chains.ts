import type { OptionChain } from '../../shared/broker'
import { TastytradeError, type TastytradeClient } from './client'

// Option chains. Stream O builds them.
export async function readChain(client: TastytradeClient, symbol: string): Promise<OptionChain> {
  void client
  void symbol
  throw new TastytradeError('Option chains are not built yet', 'failed')
}
