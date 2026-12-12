import { app } from 'electron'
import servicesPath from '../workers/services?modulePath'
import type { ServiceEvent, ServiceMethods } from '../shared/services'
import { workerHandle } from './worker'

const services = workerHandle<ServiceMethods, ServiceEvent>(servicesPath, 'Alyson services', () => [
  app.getPath('userData')
])

export const call = services.call
export const onServiceEvent = services.onEvent
export const onServicesStarted = services.onStarted
export const stopServices = services.stop
