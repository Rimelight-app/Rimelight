import { httpClientOrThrow } from '@/api/httpClient'
import { ScanResponse } from '@/types/responses/library'

async function getScanStatus() {
  const data = await httpClientOrThrow<ScanResponse>('/getScanStatus', {
    method: 'GET',
  })

  return data.scanStatus
}

async function startScan() {
  const data = await httpClientOrThrow<ScanResponse>('/startScan', {
    method: 'GET',
    timeLimit: 'long',
  })

  return data.scanStatus
}

export const library = {
  getScanStatus,
  startScan,
}
