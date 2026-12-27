import { IconAlert } from './Icons'

/** Écran plein page quand l'app ne peut pas s'ouvrir (déjà ouverte, base illisible…). */
export default function EcranDemarrage({ titre, children, action, onAction }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center text-white"
      style={{ background: 'linear-gradient(160deg, #102d20 0%, #1e5038 45%, #276749 100%)' }}>
      <IconAlert size={48} className="mb-3" />
      <h1 className="font-bold text-lg">{titre}</h1>
      <p className="text-sm text-green-200/80 mt-2 max-w-xs">{children}</p>
      <button onClick={onAction} className="btn-primary mt-5 px-6">{action}</button>
    </div>
  )
}
