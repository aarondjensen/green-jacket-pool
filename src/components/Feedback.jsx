/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle, Info, X } from 'lucide-react'

// In-app replacements for window.alert / window.confirm:
//   const { toast, confirm } = useFeedback()
//   toast('Saved', 'success')                      // 'success' | 'error' | 'info'
//   if (!(await confirm({ title, message, danger, requireText }))) return

const FeedbackContext = createContext({
  toast: () => {},
  confirm: async () => false,
})

const TOAST_STYLES = {
  success: { cls: 'bg-masters-green text-white', Icon: CheckCircle },
  error: { cls: 'bg-red-700 text-white', Icon: AlertTriangle },
  info: { cls: 'bg-masters-dark text-white border border-white/20', Icon: Info },
}

function ConfirmDialog({ dialog, onClose }) {
  const [typed, setTyped] = useState('')
  const cancelRef = useRef(null)
  const needsText = !!dialog.requireText
  const canConfirm = !needsText || typed.trim().toUpperCase() === dialog.requireText.toUpperCase()

  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') onClose(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4"
      onClick={() => onClose(false)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-msg"
        className="w-full max-w-sm bg-white rounded-2xl shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className="p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${dialog.danger ? 'bg-red-100' : 'bg-masters-light'}`}>
              <AlertTriangle size={18} className={dialog.danger ? 'text-red-500' : 'text-masters-green'} />
            </div>
            <h3 id="dlg-title" className="font-bold text-gray-900 text-base">{dialog.title}</h3>
          </div>
          <p id="dlg-msg" className="text-sm text-gray-600 whitespace-pre-line">{dialog.message}</p>
          {needsText && (
            <div className="mt-4">
              <label className="text-xs font-semibold text-gray-600 block mb-1">
                Type <span className="font-mono font-bold">{dialog.requireText}</span> to confirm
              </label>
              <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off"
                className="w-full px-3 py-2 rounded-xl border border-gray-300 focus:outline-none focus:ring-2 focus:ring-red-400 text-sm" />
            </div>
          )}
        </div>
        <div className="flex border-t border-gray-100">
          <button ref={cancelRef} onClick={() => onClose(false)}
            className="flex-1 py-3.5 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors border-r border-gray-100">
            {dialog.cancelText || 'Cancel'}
          </button>
          <button onClick={() => canConfirm && onClose(true)} disabled={!canConfirm}
            className={`flex-1 py-3.5 text-sm font-semibold transition-colors disabled:opacity-40 ${dialog.danger ? 'text-red-600 hover:bg-red-50' : 'text-masters-green hover:bg-masters-light'}`}>
            {dialog.confirmText || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const [dialog, setDialog] = useState(null)
  const resolver = useRef(null)
  const nextId = useRef(1)

  const toast = useCallback((message, type = 'info') => {
    const id = nextId.current++
    setToasts(t => [...t, { id, message, type }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), type === 'error' ? 6000 : 3500)
  }, [])

  const confirm = useCallback((opts) => new Promise(resolve => {
    resolver.current = resolve
    setDialog(typeof opts === 'string' ? { title: 'Are you sure?', message: opts } : opts)
  }), [])

  const closeDialog = useCallback((result) => {
    resolver.current?.(result)
    resolver.current = null
    setDialog(null)
  }, [])

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm])

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div aria-live="polite" role="status"
        className="fixed top-4 left-0 right-0 z-[110] flex flex-col items-center gap-2 px-4 pointer-events-none"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        {toasts.map(t => {
          const { cls, Icon } = TOAST_STYLES[t.type] || TOAST_STYLES.info
          return (
            <div key={t.id} className={`${cls} pointer-events-auto flex items-start gap-2 px-4 py-2.5 rounded-xl shadow-xl text-sm font-medium max-w-sm`}>
              <Icon size={16} className="mt-0.5 flex-shrink-0" />
              <span className="flex-1">{t.message}</span>
              <button aria-label="Dismiss" onClick={() => setToasts(list => list.filter(x => x.id !== t.id))}
                className="opacity-70 hover:opacity-100"><X size={14} /></button>
            </div>
          )
        })}
      </div>
      {dialog && <ConfirmDialog dialog={dialog} onClose={closeDialog} />}
    </FeedbackContext.Provider>
  )
}

export const useFeedback = () => useContext(FeedbackContext)
