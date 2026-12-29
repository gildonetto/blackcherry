import { useRef, useState } from 'react'
import type { PhotoFiles } from '@shared/domain'
import { MAX_PHOTOS } from '@shared/photoRules'
import { Button } from './Button'
import { Icon } from './Icon'
import { api, photoUrl } from '../lib/api'

interface Props {
  photos: PhotoFiles[]
  /** Recebe a mudança como função: um envio que termina depois não desfaz o que mudou nesse tempo. */
  onChange: (change: (photos: PhotoFiles[]) => PhotoFiles[]) => void
  /** Avisa quando há fotos sendo enviadas (salvar agora deixaria elas de fora). */
  onBusy?: (busy: boolean) => void
  error?: string | null
}

/**
 * Fotos da peça: botão "Escolher fotos" (no celular, abre a galeria ou a câmera)
 * ou arrastar da pasta para cá. A primeira foto é a principal.
 */
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.heic,.heif'

export function PhotoPicker({ photos, onChange, onBusy, error }: Props): React.JSX.Element {
  const [loading, setLoading] = useState(0)
  const [errors, setErrors] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function add(files: File[]): Promise<void> {
    if (files.length === 0) return
    if (loading > 0) {
      setErrors(['Espere as fotos atuais terminarem de enviar e escolha as outras.'])
      return
    }
    // Só envia o que cabe: não gasta internet com fotos que seriam descartadas.
    const room = MAX_PHOTOS - photos.length
    const extra =
      files.length > room
        ? [`Só cabem ${MAX_PHOTOS} fotos por peça; ${files.length - room} ficaram de fora.`]
        : []
    const sending = files.slice(0, room)
    setErrors([])
    if (sending.length === 0) {
      setErrors(extra)
      return
    }
    setLoading(sending.length)
    onBusy?.(true)
    try {
      const result = await api.photos.upload(sending)
      if (result.photos.length) onChange((now) => [...now, ...result.photos])
      setErrors([...result.errors, ...extra])
    } catch (err) {
      setErrors([(err as Error).message, ...extra])
    } finally {
      setLoading(0)
      onBusy?.(false)
    }
  }

  const pick = (): void => input.current?.click()

  function onDrop(e: React.DragEvent): void {
    e.preventDefault()
    setDragging(false)
    void add([...e.dataTransfer.files])
  }

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      if (!dragging) setDragging(true)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
    },
    onDrop
  }

  const full = photos.length >= MAX_PHOTOS

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = '' // permite escolher a mesma foto de novo
          void add(files)
        }}
      />
      {photos.length === 0 && loading === 0 ? (
        <div className={`dropzone${dragging ? ' drop-active' : ''}`} {...dropProps}>
          <span className="dropzone__title">Arraste as fotos da pasta para cá</span>
          <span className="field__hint">ou</span>
          <Button variant="primary" icon="folder" onClick={pick}>
            Escolher fotos
          </Button>
          <span className="field__hint">
            JPG, PNG ou HEIC (iPhone), até {MAX_PHOTOS} fotos. A primeira será a foto principal.
          </span>
        </div>
      ) : (
        <div className={`photos${dragging ? ' drop-active' : ''}`} {...dropProps}>
          {photos.map((p, i) => (
            <div key={p.file} className="photo-tile">
              <div className="photo-tile__img">
                <img src={photoUrl(p.thumb)} alt={`Foto ${i + 1}`} />
                {i === 0 && <span className="photo-tile__primary">PRINCIPAL</span>}
              </div>
              <div className="photo-tile__actions">
                {i > 0 ? (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onChange((now) => [p, ...now.filter((x) => x.file !== p.file)])}
                  >
                    Tornar principal
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  className="link-btn link-btn--danger"
                  onClick={() => onChange((now) => now.filter((x) => x.file !== p.file))}
                  aria-label={`Remover foto ${i + 1}`}
                >
                  Remover
                </button>
              </div>
            </div>
          ))}
          {Array.from({ length: loading }, (_, i) => (
            <div key={`loading-${i}`} className="photo-loading" aria-live="polite">
              <span className="btn__spinner" />
              Enviando foto…
            </div>
          ))}
          {!full && loading === 0 && (
            <button type="button" className="photo-add" onClick={pick}>
              <Icon name="add" size={22} />
              Adicionar fotos
              <span style={{ fontWeight: 400, fontSize: 12 }}>ou arraste para cá</span>
            </button>
          )}
        </div>
      )}

      {(errors.length > 0 || error) && (
        <ul className="error-list" role="alert">
          {[...(error ? [error] : []), ...errors].map((msg) => (
            <li key={msg} className="field__error">
              <Icon name="alert" size={15} />
              {msg}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
