interface ImportMetaEnv {
  readonly VITE_API_MODE?: 'fake' | 'http'
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
