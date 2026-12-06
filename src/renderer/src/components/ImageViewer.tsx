import { useEffect } from 'react'

type Props = { src: string; onClose: () => void }

export function ImageViewer({ src, onClose }: Props): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <button type="button" className="image-viewer" aria-label="Закрити перегляд" onClick={onClose}>
      <img src={src} alt="" />
    </button>
  )
}
