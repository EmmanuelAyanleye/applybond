import { createFakeApi } from './fake'
import { createHttpApi } from './http'
import type { ApiClient } from './types'

export const apiMode: 'fake' | 'http' = import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'fake'

export const api: ApiClient = apiMode === 'http' ? createHttpApi() : createFakeApi()
