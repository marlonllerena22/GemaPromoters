import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, LoaderCircle, X } from 'lucide-react';
import { API_URL, getToken } from './api.js';

export default function RenjiReceiptPreview({ path, filename, onClose }) {
  const dialog = useRef(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    dialog.current.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl;
    setFile(null);
    setError('');
    async function load() {
      try {
        const token = getToken();
        const response = await fetch(`${API_URL}${path}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
          cache: 'no-store'
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.message || 'No pudimos abrir el comprobante. Intenta nuevamente.');
        }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setFile({ url: objectUrl, type: blob.type.split(';')[0] });
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      }
    }
    load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, attempt]);

  return createPortal(
    <dialog ref={dialog} className="renji-proof-dialog" aria-labelledby="renji-proof-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="renji-proof-shell">
        <header className="renji-proof-header">
          <div><h2 id="renji-proof-title">Comprobante</h2><p>{filename}</p></div>
          <button type="button" onClick={onClose} aria-label="Cerrar comprobante" autoFocus><X size={22} /></button>
        </header>
        <div className="renji-proof-content" aria-busy={!file && !error}>
          {error ? <div className="renji-proof-message" role="alert"><p>{error}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></div>
            : !file ? <div className="renji-proof-message" role="status"><LoaderCircle size={28} /><p>Cargando comprobante…</p></div>
            : ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? <img src={file.url} alt="Comprobante de pago adjunto" onError={() => setError('No pudimos mostrar esta imagen. Puedes descargar el archivo para revisarlo.')} />
            : file.type === 'application/pdf' ? <object data={file.url} type="application/pdf" aria-label="Comprobante de pago en PDF"><p>Tu navegador no permite ver este PDF aquí. Usa Descargar para abrirlo.</p></object>
            : <p>Este formato no tiene vista previa. Puedes descargar el comprobante.</p>}
        </div>
        <footer className="renji-proof-footer">
          <button type="button" onClick={onClose}>Cerrar</button>
          {file ? <a href={file.url} download={filename}><Download size={18} />Descargar</a> : <button type="button" disabled><Download size={18} />Descargar</button>}
        </footer>
      </div>
    </dialog>, document.body
  );
}
