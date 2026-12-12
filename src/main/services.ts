import { app } from 'electron'
import servicesPath from '../workers/services?modulePath'
import type { ServiceAsks, ServiceEvent, ServiceMethods } from '../shared/services'
import { workerHandle } from './worker'

const services = workerHandle<ServiceMethods, ServiceEvent, ServiceAsks>(
  servicesPath,
  'Alyson services',
  () => [app.getPath('userData')]
)

export const call = services.call
export const onServiceEvent = services.onEvent
export const onServicesStarted = services.onStarted
export const answerServices = services.answer
export const stopServices = services.stop
