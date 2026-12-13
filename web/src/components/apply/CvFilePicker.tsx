import { useId, useRef, useState } from 'react'
import type { CvUpload } from '../../api/types'
import { Button } from '../ui/Button'

const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
const MAX_BYTES = 5 * 1024 * 1024
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

// Picks a CV from the device: a PDF or Word file up to 5 MB, read here and sent with the application.
export function CvFilePicker({ value, onChange }: { value: (CvUpload & { size: number }) | null; onChange: (file: (CvUpload & { size: number }) | null) => void }) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)

  function pick(file: File | undefined) {
    setError(null)
    if (!file) return
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    const type = TYPES[ext]
    if (!type) return setError('Upload a PDF or Word (.docx) file.')
    if (file.size > MAX_BYTES) return setError('Keep your CV under 5 MB.')
    const reader = new FileReader()
    reader.onload = () => {
      const data = String(reader.result).split(',')[1] ?? ''
      onChange({ name: file.name, type, data, size: file.size })
    }
    reader.onerror = () => setError('That file could not be read. Try choosing it again.')
    reader.readAsDataURL(file)
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-small font-semibold text-ink">
        Or upload your CV <span className="font-normal text-muted">(PDF or Word, up to 5 MB)</span>
      </label>
      <input
        ref={input}
        id={id}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="sr-only"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {value ? (
        <div className="flex items-center justify-between gap-3 rounded-md border border-line-brand/40 bg-brand-subtle/30 p-3">
          <span className="min-w-0 truncate text-small text-ink" title={value.name}>
            {value.name} <span className="text-muted">· {kb(value.size)}</span>
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              onChange(null)
              if (input.current) input.current.value = ''
            }}
          >
            Remove
          </Button>
        </div>
      ) : (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => input.current?.click()}>
          Choose a file
        </Button>
      )}
      {error && <p className="text-caption font-medium text-spam-ink">{error}</p>}
    </div>
  )
}
