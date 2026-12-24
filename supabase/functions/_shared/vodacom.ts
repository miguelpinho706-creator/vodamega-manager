export type VodacomTransferRequest = {
  userId: string
  from: string
  to: string
  amountMb: number
}

export type VodacomTransferResult = {
  providerReference: string
  status: 'pending' | 'completed'
}

export type VodacomBalanceResult = {
  availableMb: number
  asOf: string
}

export interface AuthorizedVodacomAdapter {
  transfer(request: VodacomTransferRequest): Promise<VodacomTransferResult>
  getBalance(userId: string, phoneNumber: string): Promise<VodacomBalanceResult>
}

export function getVodacomAdapter(): AuthorizedVodacomAdapter {
  throw new Error(
    'DEMO MODE: no authorized Vodacom Mozambique transfer adapter is configured. No transfer was sent.',
  )
}
