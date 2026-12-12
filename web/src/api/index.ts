import { createFakeApi } from './fake'
import { createHttpApi } from './http'
import type { ApiClient } from './types'

const asked = import.meta.env.VITE_API_MODE

// Production builds use the real API unless the demo is asked for by name. The dev server defaults to the demo.
export const apiMode: 'fake' | 'http' = asked === 'fake' || asked === 'http' ? asked : import.meta.env.DEV ? 'fake' : 'http'

export const api: ApiClient = apiMode === 'http' ? createHttpApi() : createFakeApi()
