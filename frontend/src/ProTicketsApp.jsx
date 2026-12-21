import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserQRCodeReader } from '@zxing/browser';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Camera,
  CameraOff,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  CreditCard,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Menu,
  Phone,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Ticket,
  Trash2,
  Upload,
  UserPlus,
  UserRound,
  X
} from 'lucide-react';
import { API_URL, api, getToken, setToken, setUser } from './api.js';
import { JoseAndreaSalesViewer, TransferDetails, TransfersAdmin, PaymentSettings, TicketSalesReport } from './TicketingPayments.jsx';
import ProTicketsPromotions from './ProTicketsPromotions.jsx';
const TicketDistribution = lazy(() => import('./TicketDistribution.jsx'));
import { loadTicketingTracking, ticketingAttribution, trackPaidOrder, trackTicketingEvent } from './ticketing-tracking.js';
import './protickets.css';
import './protickets-public.css';
import './protickets-home.css';

const CUSTOMER_TOKEN_KEY = 'protickets_customer_token';
const CUSTOMER_KEY = 'protickets_customer';

const emptyEvent = {
  title: '',
  slug: '',
  subtitle: '',
  description: '',
  venue: '',
  city: '',
  address: '',
  event_date: '',
  doors_time: '',
  hero_image_url: '',
  card_image_url: '',
  hero_display_mode: 'cover',
  organizer: '',
  terms: '',
  bendo_payment_url: '',
  status: 'draft',
  featured: false,
  sales_enabled: false,
  payment_enabled: false,
  presale_active: false,
  is_past: false
};

const emptyTicketType = {
  name: '',
  description: '',
  price: 0,
  service_fee: 0,
  stock: 0,
  max_per_order: 6,
  status: 'active',
  sort_order: 0
};

const emptyBanner = {
  image_url: '',
  mobile_image_url: '',
  title: '',
  subtitle: '',
  cta_label: 'Ver evento',
  cta_url: '',
  status: 'active',
  show_overlay: true,
  sort_order: 0
};

function readCustomer() {
  try {
    return JSON.parse(localStorage.getItem(CUSTOMER_KEY) || 'null');
  } catch {
    return null;
  }
}

function saveCustomerSession(payload) {
  localStorage.setItem(CUSTOMER_TOKEN_KEY, payload.token);
  localStorage.setItem(CUSTOMER_KEY, JSON.stringify(payload.customer));
}

function clearCustomerSession() {
  localStorage.removeItem(CUSTOMER_TOKEN_KEY);
  localStorage.removeItem(CUSTOMER_KEY);
}

export async function ticketingApi(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = options.admin ? getToken() : localStorage.getItem(CUSTOMER_TOKEN_KEY);
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}/ticketing${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'No se pudo completar la accion');
    error.data = data;
    throw error;
  }
  return data;
}

export function ProTicketsSalesViewerAccess({ user, onAuthenticated, onLogout }) {
  const [status, setStatus] = useState(user?.role === 'ticket_sales_viewer' ? 'ready' : 'loading');
  const [message, setMessage] = useState('Abriendo tu reporte privado...');

  useEffect(() => {
    const pathMatch = window.location.pathname.match(/^\/reporte-jose-andrea\/([^/]+)\/?$/);
    const access = pathMatch ? decodeURIComponent(pathMatch[1]) : new URLSearchParams(window.location.search).get('access');
    if (!access) {
      if (user?.role === 'ticket_sales_viewer') setStatus('ready');
      else { setStatus('error'); setMessage('Abre el enlace privado que te enviaron para ingresar al reporte.'); }
      return;
    }
    let active = true;
    fetch(`${API_URL}/ticketing/viewer/magic-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: access })
    }).then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || 'No se pudo abrir el reporte');
      setToken(payload.token);
      setUser(payload.user);
      if (!active) return;
      onAuthenticated(payload.token, payload.user);
      setStatus('ready');
    }).catch((error) => {
      if (!active) return;
      setMessage(error.message);
      setStatus('error');
    });
    return () => { active = false; };
  }, []);

  if (status === 'ready' && user?.role === 'ticket_sales_viewer') {
    return <JoseAndreaSalesViewer api={ticketingApi} user={user} onLogout={onLogout} />;
  }
  return <main className="ptsv-access"><div><span>PROTICKETS</span>{status === 'loading' ? <RefreshCw className="spin" /> : <ShieldCheck />}<h1>{status === 'loading' ? 'Ingresando al reporte' : 'Enlace privado'}</h1><p>{message}</p></div></main>;
}

function money(value) {
  return new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(Number(value || 0));
}

function formatDate(value, withTime = false) {
  if (!value) return 'Fecha por confirmar';
  const raw = String(value);
  const normalized = /[zZ]|[+-]\d\d:\d\d$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'long',
    ...(withTime ? { timeStyle: 'short' } : {})
  }).format(date);
}

function statusLabel(status) {
  return ({
    draft: 'Borrador',
    published: 'Publicado',
    sold_out: 'Agotado',
    archived: 'Archivado',
    pending: 'Pendiente',
    paid: 'Pagado',
    rejected: 'Rechazado',
    expired: 'Expirado',
    refunded: 'Reembolsado',
    valid: 'Vigente',
    used: 'Utilizada',
    void: 'Anulada'
  })[status] || status;
}

function fileToDataUrl(file, callback) {
  if (!file) return;
  if (!file.type.startsWith('image/')) throw new Error('Selecciona una imagen valida');
  if (file.size > 7 * 1024 * 1024) throw new Error('La imagen no puede superar 7 MB');
  const reader = new FileReader();
  reader.onload = () => callback(String(reader.result || ''));
  reader.readAsDataURL(file);
}

function Logo({ compact = false }) {
  return (
    <a className={`pt-logo ${compact ? 'compact' : ''}`} href="/tickets" aria-label="ProTickets inicio">
      <img src="/protickets/protickets-logo.png" alt="ProTickets" />
    </a>
  );
}

function PublicHeader({ customer, onAccount }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="pt-header">
      <Logo />
      <a className="pt-mobile-tickets" href="/tickets/mi-cuenta"><Ticket size={17} /> Mis entradas</a>
      <button className="pt-menu" type="button" aria-label={open ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={open} aria-controls="pt-public-nav" onClick={() => setOpen((value) => !value)}>
        {open ? <X /> : <Menu />}
      </button>
      <nav id="pt-public-nav" className={open ? 'open' : ''}>
        <a href="/tickets#eventos" onClick={() => setOpen(false)}>Eventos</a>
        <a href="/tickets/mi-cuenta" onClick={() => setOpen(false)}><Ticket size={17} /> Mis entradas</a>
        <button className="pt-account-button" type="button" onClick={() => { setOpen(false); onAccount(); }}>
          <UserRound size={18} />
          {customer ? customer.name.split(' ')[0] : 'Ingresar'}
        </button>
      </nav>
    </header>
  );
}

function PublicFooter() {
  return (
    <footer className="pt-footer">
      <Logo compact />
      <div>
        <strong>ProTickets · Entradas para tus eventos</strong>
        <span>Consulta tus compras y entradas desde tu cuenta.</span>
      </div>
      <a href="/tickets/mi-cuenta">Ver mis entradas <ArrowRight size={16} /></a>
    </footer>
  );
}

function GoogleButton({ clientId, onSuccess, onError }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!clientId) return undefined;
    let cancelled = false;
    function render() {
      if (cancelled || !ref.current || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({ client_id: clientId, callback: onSuccess });
      window.google.accounts.id.renderButton(ref.current, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' });
    }
    if (window.google?.accounts?.id) render();
    else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = render;
      script.onerror = () => onError?.('No se pudo cargar Google');
      document.head.appendChild(script);
    }
    return () => { cancelled = true; };
  }, [clientId, onSuccess, onError]);
  if (!clientId) return null;
  return <div className="pt-google-button" ref={ref} />;
}

function AccountDialog({ open, googleClientId, onClose, onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', cedula: '', phone: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'forgot-password') {
        const payload = await ticketingApi('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: form.email }) });
        setMessage(payload.message);
        return;
      }

      if (mode === 'login') {
        const identifier = form.email.trim();
        if (identifier.includes('@')) {
          try {
            const payload = await ticketingApi('/auth/login', {
              method: 'POST',
              body: JSON.stringify({ email: identifier, password: form.password })
            });
            saveCustomerSession(payload);
            onAuthenticated(payload.customer);
            onClose();
            return;
          } catch {
            // An email-shaped staff username should still reach unified access.
          }
        }

        const credentials = { username: identifier, password: form.password };
        for (const path of ['/auth/login', '/ticketing/validator/login']) {
          try {
            const payload = await api(path, { method: 'POST', body: JSON.stringify(credentials) });
            setToken(payload.token);
            setUser(payload.user);
            window.location.assign('/');
            return;
          } catch {
            // Try the next ProTickets staff access type.
          }
        }

        throw new Error('Correo, usuario o contrasena incorrectos');
      }

      const payload = await ticketingApi(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(form) });
      saveCustomerSession(payload);
      onAuthenticated(payload.customer);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function googleSuccess(response) {
    setBusy(true);
    setError('');
    try {
      const payload = await ticketingApi('/auth/google', { method: 'POST', body: JSON.stringify({ credential: response.credential }) });
      saveCustomerSession(payload);
      onAuthenticated(payload.customer);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pt-auth-modal" role="dialog" aria-modal="true" aria-label="Cuenta ProTickets">
        <button className="pt-icon-button close" type="button" aria-label="Cerrar" onClick={onClose}><X /></button>
        <Logo compact />
        <p className="pt-eyebrow">TU CUENTA</p>
        <h2>{mode === 'login' ? 'Bienvenido de vuelta' : mode === 'register' ? 'Crea tu cuenta' : 'Recupera tu acceso'}</h2>
        <p>{mode === 'login' ? 'Ingresa con tu correo o usuario. ProTickets abrira automaticamente el espacio que corresponde a tu cuenta.' : mode === 'register' ? 'Tus entradas quedaran vinculadas a este correo.' : 'Te enviaremos un enlace seguro para crear una contrasena nueva.'}</p>
        {mode !== 'forgot-password' && <GoogleButton clientId={googleClientId} onSuccess={googleSuccess} onError={setError} />}
        {mode !== 'forgot-password' && googleClientId && <div className="pt-divider"><span>o continua con tus datos</span></div>}
        <form onSubmit={submit}>
          {mode === 'register' && (
            <>
              <label>Nombres completos<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <div className="pt-form-row">
                <label>Cedula<input value={form.cedula} onChange={(e) => setForm({ ...form, cedula: e.target.value })} /></label>
                <label>Celular<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
              </div>
            </>
          )}
          <label>{mode === 'login' ? 'Correo o usuario' : 'Correo electronico'}<input required type={mode === 'login' ? 'text' : 'email'} autoComplete={mode === 'login' ? 'username' : 'email'} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          {mode !== 'forgot-password' && <label>Contrasena<span className="pt-password-field"><input required type={showPassword ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 8 : undefined} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ocultar contrasena' : 'Mostrar contrasena'} title={showPassword ? 'Ocultar contrasena' : 'Mostrar contrasena'}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></span></label>}
          {mode === 'login' && <button className="pt-forgot-link" type="button" onClick={() => { setMode('forgot-password'); setForm({ ...form, email: '' }); setShowPassword(false); setError(''); setMessage(''); }}>Olvide mi contrasena</button>}
          {error && <div className="pt-alert error">{error}</div>}
          {message && <div className="pt-alert success">{message}</div>}
          <button className="pt-primary wide" disabled={busy} type="submit">
            {busy ? 'Procesando...' : mode === 'login' ? 'Ingresar' : mode === 'register' ? 'Crear cuenta' : 'Enviar enlace'}
            <ArrowRight size={18} />
          </button>
        </form>
        <button className="pt-text-button" type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setMessage(''); }}>
          {mode === 'login' ? 'No tengo cuenta. Registrarme' : 'Volver al ingreso'}
        </button>
      </section>
    </div>
  );
}

function ResetPasswordPage() {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (password.length < 8) return setError('La contrasena debe tener al menos 8 caracteres');
    if (password !== confirmation) return setError('Las contrasenas no coinciden');
    setBusy(true);
    try {
      const payload = await ticketingApi('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password })
      });
      setMessage(payload.message);
      setPassword('');
      setConfirmation('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="pt-reset-page">
      <section className="pt-reset-card">
        <div className="pt-reset-icon"><KeyRound /></div>
        <p className="pt-eyebrow">SEGURIDAD DE CUENTA</p>
        <h1>Nueva contrasena</h1>
        <p>Crea una clave de al menos 8 caracteres para volver a ingresar a ProTickets.</p>
        {!token ? <div className="pt-alert error">Este enlace de recuperacion no es valido.</div> : !message && (
          <form onSubmit={submit}>
            <label>Nueva contrasena<input required type="password" minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <label>Confirmar contrasena<input required type="password" minLength={8} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
            {error && <div className="pt-alert error">{error}</div>}
            <button className="pt-primary wide" disabled={busy} type="submit">{busy ? 'Actualizando...' : 'Guardar nueva contrasena'}<ArrowRight size={18} /></button>
          </form>
        )}
        {message && <div className="pt-alert success">{message}</div>}
        <a className="pt-text-button" href="/tickets">Volver a ProTickets</a>
      </section>
    </main>
  );
}

function EventCard({ event }) {
  const salesEnabled = Boolean(Number(event.sales_enabled));
  const isPast = Boolean(Number(event.is_past));
  const presale = Boolean(Number(event.presale_active)) && !isPast;
  const eventState = isPast ? 'Finalizado' : event.status === 'sold_out' ? 'Agotado' : presale ? 'Preventa activa' : salesEnabled ? 'A la venta' : 'Próximamente';
  const href = `/tickets/evento/${event.slug}`;
  return (
    <article className={`pt-event-card ${isPast ? 'pt-card-past' : ''}`}>
      <a className="pt-event-image" href={href}>
        <img loading="lazy" src={event.card_image_url || event.hero_image_url || '/protickets/kris-r-hero.png'} alt={`Afiche de ${event.title}`} />
        <span className={`pt-status ${isPast ? 'past' : presale ? 'presale' : salesEnabled ? event.status : 'upcoming'}`}>{eventState}</span>
      </a>
      <div className="pt-event-card-body">
        <span className="pt-card-city"><MapPin size={14} /> {event.city || 'Ecuador'}</span>
        <h3><a href={href}>{event.title}</a></h3>
        <p><CalendarDays size={17} /> {formatDate(event.event_date)}</p>
        <p><MapPin size={17} /> {event.venue || 'Lugar por confirmar'}</p>
        {!isPast && <div className="pt-card-price"><span>{presale ? 'Preventa desde' : 'Entradas desde'}<strong>{Number(event.min_price || 0) > 0 ? money(event.min_price) : 'Por confirmar'}</strong><small>{Number(event.min_price || 0) > 0 ? '+ cargos de servicio' : 'Pronto más información'}</small></span></div>}
        <a className={isPast ? 'pt-card-past-link' : 'pt-primary pt-card-cta'} href={href}>{isPast ? 'Ver evento' : salesEnabled && event.status !== 'sold_out' ? 'Elegir mis entradas' : 'Ver detalles'}<ArrowRight size={18} /></a>
      </div>
    </article>
  );
}

function HomePage({ data }) {
  const events = useMemo(() => (data.events || []).filter((event) => !Number(event.is_past)).sort((a, b) => {
    const rank = (event) => data.banners?.findIndex((banner) => Number(banner.event_id) === Number(event.id)) ?? -1;
    return (rank(a) < 0 ? 999 : rank(a)) - (rank(b) < 0 ? 999 : rank(b));
  }), [data.events, data.banners]);
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const touchStart = useRef(null);
  const index = events.length ? slide % events.length : 0;
  const running = events.length > 1 && !paused && !hovered && !focused && !hidden && !reducedMotion;
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(media.matches);
    const updateVisibility = () => setHidden(document.hidden);
    media.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      media.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => setSlide((value) => (value + 1) % events.length), 6500);
    return () => window.clearTimeout(timer);
  }, [slide, running, events.length]);
  const move = (direction) => setSlide((value) => (value + direction + events.length) % events.length);
  return (
    <main className="pt-home pt-showcase-home">
      <h1 className="pt-visually-hidden">Conciertos y entradas ProTickets</h1>
      {events.length > 0 && <section className="pt-showcase" aria-label="Conciertos destacados" aria-roledescription="carrusel"
        onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovered(true); }} onPointerLeave={() => setHovered(false)}
        onFocusCapture={(event) => { if (event.target.matches(':focus-visible')) setFocused(true); }} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
        onTouchStart={(event) => { touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
        onTouchEnd={(event) => {
          if (!touchStart.current) return;
          const dx = event.changedTouches[0].clientX - touchStart.current.x;
          const dy = event.changedTouches[0].clientY - touchStart.current.y;
          if (events.length > 1 && Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
          touchStart.current = null;
        }}>
        <div className="pt-showcase-stage">
          {events.map((event, position) => {
            const banner = data.banners?.find((item) => Number(item.event_id) === Number(event.id));
            const art = banner?.image_url || event.hero_image_url || event.card_image_url;
            const presale = Boolean(Number(event.presale_active));
            const active = position === index;
            const artist = event.title.replace(/\s+EN\s+.+$/i, '');
            return <article key={event.id} className={`pt-showcase-slide ${active ? 'is-active' : ''}`}
              aria-roledescription="diapositiva" aria-label={`${position + 1} de ${events.length}: ${event.title}`}
              aria-hidden={!active} inert={active ? undefined : ''}>
              <img className="pt-showcase-atmosphere" src={art} alt="" aria-hidden="true" />
              <div className="pt-showcase-content">
                <div className="pt-showcase-copy">
                  <span className="pt-showcase-badge"><span />{presale ? 'PREVENTA ACTIVA' : 'ENTRADAS DISPONIBLES'}</span>
                  <span className="pt-showcase-city"><MapPin size={17} />{event.city} · Ecuador</span>
                  <h2>{artist}</h2>
                  <div className="pt-showcase-facts"><span><CalendarDays size={19} />{formatDate(event.event_date, true)}</span><span>{event.venue}</span></div>
                  <div className="pt-showcase-offer"><div><span>{presale ? '¡Aprovecha la preventa!' : 'Vívelo en concierto'}</span><div className="pt-showcase-price"><small>Desde</small><strong>{money(event.min_price)}</strong></div><small>+ cargos de servicio</small></div><Ticket size={42} strokeWidth={1.3} aria-hidden="true" /></div>
                  <a className="pt-showcase-buy" href={`/tickets/evento/${event.slug}`}>Comprar entradas<ArrowRight size={22} /></a>
                </div>
                <div className="pt-showcase-art"><img src={art} alt={`Afiche de ${event.title}`} fetchpriority={position === 0 ? 'high' : 'auto'} /><span className="pt-showcase-art-label">EN VIVO / {event.city}</span></div>
              </div>
            </article>;
          })}
        </div>
        {events.length > 1 && <div className="pt-showcase-controls">
          <div className="pt-showcase-dots" aria-label="Cambiar concierto">{events.map((event, position) => <button key={event.id} aria-label={`Ver ${event.title}`} aria-pressed={index === position} onClick={() => setSlide(position)}><span className="pt-showcase-dot-track">{index === position && <i key={`${index}-${running}`} className={running ? 'is-running' : ''} />}</span><span>{event.city}</span></button>)}</div>
          <div className="pt-showcase-navigation"><span className="pt-showcase-counter">0{index + 1}<small> / 0{events.length}</small></span><button aria-label={paused ? 'Reanudar cambio automático' : 'Pausar cambio automático'} aria-pressed={paused} onClick={() => { setPaused(!paused); if (paused) setFocused(false); }}>{paused ? <Play size={17} /> : <Pause size={17} />}</button><button aria-label="Concierto anterior" onClick={() => move(-1)}><ArrowLeft size={20} /></button><button aria-label="Siguiente concierto" onClick={() => move(1)}><ArrowRight size={20} /></button></div>
        </div>}
      </section>}
      <div className="pt-showcase-strip"><span><Ticket size={18} />Tu lugar está aquí</span><span>Compra online</span><span>Vívelo en directo</span></div>
      <section className="pt-section pt-live-events" id="eventos" aria-labelledby="pt-agenda-title">
        <div className="pt-section-heading"><div><span className="pt-eyebrow">ELIGE TU CONCIERTO</span><h2 id="pt-agenda-title">Nos vemos frente al escenario.</h2></div><span className="pt-live-stamp">EN VIVO <span /></span></div>
        <div className="pt-event-grid">{events.map((event) => <EventCard key={event.id} event={event} />)}</div>
      </section>
      <section className="pt-buyer-help" id="ayuda" aria-label="Información para tu compra">
        <div><Ticket /><h3>Tus QR, siempre contigo</h3><p>Disponibles en tu cuenta cuando se confirme el pago.</p><a href="/tickets/mi-cuenta">Consultar mis entradas</a></div>
        <div><CreditCard /><h3>Paga a tu manera</h3><p>Tarjeta o transferencia en los eventos habilitados.</p></div>
        <div><ShieldCheck /><h3>El total, siempre claro</h3><p>Revisa el precio y los cargos antes de confirmar.</p></div>
      </section>
    </main>
  );
}

function EventPage({ slug, customer, onRequireAccount }) {
  const [event, setEvent] = useState(null);
  const [selected, setSelected] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [order, setOrder] = useState(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [waitingForAccount, setWaitingForAccount] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ticketingApi(`/public/events/${encodeURIComponent(slug)}`)
      .then((result) => {
        setEvent(result);
        trackTicketingEvent('ViewContent', { content_type: 'product', content_ids: [String(result.id)], content_name: result.title });
        const availableTypes = result.ticket_types?.filter((type) => type.status === 'active' && (!Number(result.payment_enabled) || type.available > 0)) || [];
        const requestedLocality = new URLSearchParams(window.location.search).get('localidad')?.toUpperCase();
        setSelected(Number(result.sales_enabled) && !Number(result.is_past)
          ? availableTypes.find((type) => type.name.toUpperCase() === requestedLocality) || availableTypes[0] || null
          : null);
      })
      .catch((err) => setError(err.message));
  }, [slug]);

  useEffect(() => {
    if (customer && waitingForAccount) {
      setWaitingForAccount(false);
      setCheckoutOpen(true);
    }
  }, [customer, waitingForAccount]);

  function continueToCheckout() {
    if (!customer) {
      setWaitingForAccount(true);
      onRequireAccount();
      return;
    }
    if (!selected) return setError('Selecciona una localidad disponible');
    setCheckoutOpen(true);
  }

  async function reserve(customerData, paymentMethod) {
    if (!customer) return onRequireAccount();
    if (!selected) return setError('Selecciona una localidad disponible');
    setBusy(true);
    setError('');
    try {
      const nextOrder = await ticketingApi('/orders', { method: 'POST', body: JSON.stringify({ ticket_type_id: selected.id, quantity, customer: customerData, payment_method: paymentMethod, tracking: ticketingAttribution() }) });
      trackTicketingEvent('InitiateCheckout', { currency: 'USD', value: Number(nextOrder.total),
        content_type: 'product', contents: [{ content_id: String(selected.id), quantity, price: Number(selected.price) }] });
      setCheckoutOpen(false);
      setOrder(nextOrder);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeReservedOrder() {
    if (!order || !window.confirm('Quitar esta reserva pendiente?')) return;
    setBusy(true);
    setError('');
    try {
      await ticketingApi(`/me/orders/${order.id}`, { method: 'DELETE' });
      setOrder(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !event) return <div className="pt-page-state"><Ticket /><h2>{error}</h2><a href="/tickets">Volver al inicio</a></div>;
  if (!event) return <div className="pt-page-state">Cargando evento...</div>;

  const salesEnabled = Boolean(Number(event.sales_enabled));
  const paymentEnabled = Boolean(Number(event.payment_enabled));
  const isPast = Boolean(Number(event.is_past));
  const subtotal = selected ? Number(selected.price) * quantity : 0;
  const serviceFee = subtotal * Number(event.service_fee_rate ?? 0.1);
  return (
    <>
      <section className={`pt-event-hero ${event.hero_display_mode === 'contain' ? 'contained' : 'covered'}`}>
        <img src={event.hero_image_url || '/protickets/kris-r-hero.png'} alt={event.title} />
        <div className="pt-event-hero-shade" />
        <a className="pt-back-link" href="/tickets"><ArrowLeft /> Todos los eventos</a>
        <div className="pt-event-hero-copy">
          <span>{event.organizer || 'ProTickets presenta'}</span>
          <h1>{event.title}</h1>
          <p>{event.subtitle}</p>
          <div className="pt-detail-quick"><span><CalendarDays size={17} />{formatDate(event.event_date, true)}</span><span><MapPin size={17} />{event.venue} · {event.city}</span></div>
          {!isPast && <a className="pt-primary" href="#localidades"><Ticket size={19} /> Ver localidades</a>}
        </div>
      </section>
      <main className="pt-event-layout">
        <section className="pt-event-info">
          <div className="pt-event-facts">
            <div><CalendarDays /><span>Fecha<strong>{formatDate(event.event_date, true)}</strong></span></div>
            <div><MapPin /><span>Lugar<strong>{event.venue || 'Por confirmar'}, {event.city}</strong></span></div>
          </div>
          <div className="pt-copy-block"><p className="pt-eyebrow">EL EVENTO</p><h2>Todo lo que debes saber</h2><p>{event.description || 'Muy pronto publicaremos todos los detalles.'}</p></div>
          {event.address && <div className="pt-copy-block"><p className="pt-eyebrow">UBICACION</p><h2>{event.venue}</h2><p>{event.address}</p></div>}
          {event.terms && <details className="pt-terms"><summary>Terminos de la entrada</summary><p>{event.terms}</p></details>}
        </section>
        <aside className="pt-checkout" id="localidades">
          {Boolean(Number(event.presale_active)) && !isPast && (
            <div className="pt-presale-banner"><span>¡APROVECHA LA PREVENTA!</span><strong>Elige tu localidad al precio especial de preventa.</strong></div>
          )}
          <p className="pt-eyebrow">{!salesEnabled && !event.ticket_types.length && !isPast ? 'ENTRADAS PRÓXIMAMENTE' : 'SELECCIONA TU ENTRADA'}</p>
          <h2>{!salesEnabled && !event.ticket_types.length && !isPast ? 'Muy pronto' : 'Localidades'}</h2>
          <div className="pt-ticket-options">
            {event.ticket_types.map((type) => {
              const available = salesEnabled && !isPast && type.status === 'active' && (!paymentEnabled || Number(type.available) > 0);
              return (
                <button key={type.id} aria-pressed={selected?.id === type.id} disabled={!available} className={selected?.id === type.id ? 'selected' : ''} type="button" onClick={() => { setSelected(type); setQuantity(1); }}>
                  <span><strong>{type.name}</strong>{type.description && <small>{type.description}</small>}<small className="pt-ticket-state">{isPast ? 'Evento finalizado' : !salesEnabled ? 'No disponible' : !paymentEnabled ? 'Preventa' : available ? 'Disponible' : 'Agotado'}</small></span>
                  <span className="pt-option-price"><strong>{money(type.price)}</strong><small>por entrada</small>{selected?.id === type.id && <CheckCircle2 size={18} />}</span>
                </button>
              );
            })}
          </div>
          {selected && (
            <div className="pt-selection-controls">
              <label className="pt-quantity">Cantidad
                <select value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
                  {Array.from({ length: Math.min(Number(selected.max_per_order || 6), Number(selected.available || 0)) }, (_, index) => index + 1).map((value) => <option key={value}>{value}</option>)}
                </select>
              </label>
              <button className="pt-remove-selection" type="button" onClick={() => { setSelected(null); setQuantity(1); setError(''); }}><Trash2 size={16} /> Quitar seleccion</button>
            </div>
          )}
          {isPast && <div className="pt-alert info">Este evento ya finalizo y se conserva en el historial de ProTickets.</div>}
          {!isPast && salesEnabled && !paymentEnabled && <div className="pt-alert info">Puedes escoger tus entradas y completar el checkout. El boton final de pago se habilitara proximamente.</div>}
          {!isPast && !salesEnabled && <div className="pt-alert info">{event.ticket_types.length ? 'La seleccion de entradas todavia no esta habilitada.' : 'Las localidades y los precios se anunciarán próximamente. La venta aún no está habilitada.'}</div>}
          {(salesEnabled || event.ticket_types.length > 0 || isPast) && <div className="pt-order-total"><span>Entradas</span><strong>{money(subtotal)}</strong></div>}
          {salesEnabled && !isPast && <p className="pt-price-note">Precios por entrada. Los cargos de servicio y el total se muestran antes de pagar.</p>}
          {error && <div className="pt-alert error">{error}</div>}
          <button className="pt-primary wide" type="button" disabled={!selected || busy || isPast || !salesEnabled} onClick={continueToCheckout}>
            <ShoppingBag size={19} /> {isPast ? 'Evento finalizado' : !salesEnabled ? 'Entradas próximamente' : customer ? 'Continuar al checkout' : 'Ingresar para continuar'}
          </button>
        </aside>
      </main>
      {checkoutOpen && <CheckoutDialog customer={customer} selected={selected} quantity={quantity} subtotal={subtotal} serviceFee={serviceFee} transferEnabled={event.transfer_enabled} transferMinutes={event.transfer_minutes} paymentEnabled={paymentEnabled} busy={busy} error={error} onConfirm={reserve} onClose={() => setCheckoutOpen(false)} />}
      {order && <OrderDialog order={order} busy={busy} error={error} onDelete={removeReservedOrder} onClose={() => setOrder(null)} />}
    </>
  );
}

function CheckoutDialog({ customer, selected, quantity, subtotal, serviceFee, transferEnabled, transferMinutes, paymentEnabled, busy, error, onConfirm, onClose }) {
  const [form, setForm] = useState({ name: '', email: customer?.email || '', cedula: '', phone: '' });
  const [paymentMethod, setPaymentMethod] = useState('payphone');
  const fee = Math.round((paymentMethod === 'transfer' ? subtotal * 0.05 : serviceFee) * 100) / 100;
  const total = Math.round((subtotal + fee) * 100) / 100;

  function fillFromAccount() {
    setForm({
      name: customer?.name || '',
      email: customer?.email || '',
      cedula: customer?.cedula || '',
      phone: customer?.phone || ''
    });
  }

  function submit(event) {
    event.preventDefault();
    if (paymentEnabled) onConfirm(form, paymentMethod);
  }

  return (
    <div className="pt-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pt-checkout-modal" role="dialog" aria-modal="true" aria-label="Checkout de entradas">
        <button className="pt-icon-button close" type="button" aria-label="Cerrar" onClick={onClose}><X /></button>
        <p className="pt-eyebrow">CHECKOUT</p>
        <h2>Datos del comprador</h2>
        <p>La entrada quedara vinculada a tu cuenta de ProTickets.</p>
        <button className="pt-account-fill" type="button" onClick={fillFromAccount}><UserRound size={18} /> Completar con los datos de mi cuenta</button>
        <form onSubmit={submit}>
          <label>Nombres completos<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>Correo electronico<input required readOnly type="email" value={form.email} /></label>
          <div className="pt-form-row">
            <label>Cedula<input required value={form.cedula} onChange={(event) => setForm({ ...form, cedula: event.target.value })} /></label>
            <label>Celular<input required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
          </div>
          <fieldset className="pt-payment-methods"><legend>Metodo de pago</legend>
            <label><input type="radio" name="payment-method" value="payphone" checked={paymentMethod === 'payphone'} onChange={() => setPaymentMethod('payphone')} /> Tarjeta de credito o debito</label>
            <label><input type="radio" name="payment-method" value="transfer" disabled={!transferEnabled} checked={paymentMethod === 'transfer'} onChange={() => setPaymentMethod('transfer')} /> Transferencia / Deuna</label>
          </fieldset>
          <p className="pt-checkout-note"><Clock3 size={15} /> Reserva por {paymentMethod === 'transfer' ? transferMinutes : 10} minutos.</p>
          <div className="pt-checkout-summary">
            <div className="pt-checkout-item"><span><Ticket size={18} /> {selected?.name} x{quantity}</span><strong>{money(subtotal)}</strong></div>
            <div className="pt-checkout-fee"><span>Tarifa de servicio</span><strong>{money(fee)}</strong></div>
            <div className="pt-checkout-final"><span>Total</span><strong>{money(total)}</strong></div>
          </div>
          {!paymentEnabled && <div className="pt-alert info">Tu seleccion esta lista. El pago en linea se habilitara proximamente.</div>}
          {error && <div className="pt-alert error">{error}</div>}
          <button className="pt-primary wide" disabled={!paymentEnabled || busy} type="submit"><CreditCard size={19} /> {busy ? 'Procesando...' : paymentEnabled ? 'Confirmar e ir a pagar' : 'Pago proximamente'}</button>
        </form>
      </section>
    </div>
  );
}

function OrderDialog({ order, busy, error, onDelete, onClose }) {
  return (
    <div className="pt-modal-backdrop">
      <section className="pt-order-modal">
        <button className="pt-icon-button close" type="button" onClick={onClose}><X /></button>
        <div className="pt-success-icon"><Check /></div>
        <p className="pt-eyebrow">RESERVA CREADA</p>
        <h2>{order.order_number}</h2>
        <p>Tu entrada queda pendiente hasta confirmar el pago.</p>
        <div className="pt-receipt">
          <span>{order.event_title}</span>
          {order.items?.map((item) => <strong key={item.id}>{item.ticket_name} x{item.quantity}</strong>)}
          <div><span>Total</span><strong>{money(order.total)}</strong></div>
        </div>
        {order.payment_method === 'transfer' ? <TransferDetails order={order} /> : order.payment_url ? (
          <a className="pt-primary wide" href={order.payment_url}><CreditCard /> Pagar ahora con PayPhone</a>
        ) : (
          <div className="pt-alert info">El administrador asignara el enlace de pago a este pedido.</div>
        )}
        {error && <div className="pt-alert error">{error}</div>}
        <button className="pt-danger-outline wide" type="button" disabled={busy} onClick={onDelete}><Trash2 size={17} /> Quitar reserva</button>
        <a className="pt-secondary wide" href="/tickets/mi-cuenta">Ver mis pedidos</a>
      </section>
    </div>
  );
}

function AccountPage({ customer, onRequireAccount, onLogout }) {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const [removingId, setRemovingId] = useState(null);
  const [transferOrder, setTransferOrder] = useState(null);
  const paymentResult = new URLSearchParams(window.location.search).get('payment');
  const emailResult = new URLSearchParams(window.location.search).get('email');
  const [paymentNoticeOpen, setPaymentNoticeOpen] = useState(paymentResult === 'success');
  useEffect(() => {
    if (!customer) return;
    ticketingApi('/me/orders').then((result) => {
      setOrders(result);
      result.forEach(trackPaidOrder);
    }).catch((err) => setError(err.message));
  }, [customer]);

  async function removePendingOrder(order) {
    if (!window.confirm(`Quitar la reserva ${order.order_number}?`)) return;
    setRemovingId(order.id);
    setError('');
    try {
      await ticketingApi(`/me/orders/${order.id}`, { method: 'DELETE' });
      setOrders((current) => current.filter((item) => item.id !== order.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setRemovingId(null);
    }
  }

  function acknowledgePayment() {
    setPaymentNoticeOpen(false);
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('payment');
    cleanUrl.searchParams.delete('email');
    cleanUrl.searchParams.delete('order');
    window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
  }

  if (!customer) return <div className="pt-page-state"><UserRound /><h2>Consulta tus entradas</h2><p>Ingresa con la cuenta que utilizaste para comprar.</p><button className="pt-primary" onClick={onRequireAccount}>Ingresar</button></div>;
  return (
    <main className="pt-account-page">
      {transferOrder && <OrderDialog order={transferOrder} busy={removingId === transferOrder.id} error={error} onClose={() => setTransferOrder(null)} onDelete={async () => { await removePendingOrder(transferOrder); setTransferOrder(null); }} />}
      {paymentNoticeOpen && (
        <div className="pt-modal-backdrop">
          <section className="pt-order-modal pt-payment-success-modal" role="alertdialog" aria-modal="true" aria-labelledby="pt-payment-success-title">
            <div className="pt-success-icon"><CheckCircle2 /></div>
            <p className="pt-eyebrow">PAGO CONFIRMADO</p>
            <h2 id="pt-payment-success-title">Tu compra fue realizada con exito</h2>
            {emailResult === 'pending' ? (
              <p>Tus entradas ya estan disponibles en esta pagina. El envio por correo no pudo completarse, pero puedes abrirlas directamente desde tus pedidos.</p>
            ) : (
              <p>Enviamos tus entradas al correo electronico registrado. Revisa tu bandeja de entrada y, si no las encuentras, verifica tambien las carpetas de Spam o Correo no deseado.</p>
            )}
            <button className="pt-primary wide" type="button" autoFocus onClick={acknowledgePayment}><Check size={18} /> OK</button>
          </section>
        </div>
      )}
      <header><div><p className="pt-eyebrow">MI CUENTA</p><h1>Hola, {customer.name.split(' ')[0]}</h1><p>{customer.email}</p></div><button className="pt-secondary" type="button" onClick={onLogout}><LogOut /> Cerrar sesion</button></header>
      <section>
        <div className="pt-section-heading"><div><h2>Pedidos y entradas</h2><p>Todo lo que has comprado con ProTickets.</p></div></div>
        {paymentResult === 'failed' && <div className="pt-alert error">No pudimos confirmar el pago. No se emitieron entradas ni se desconto inventario.</div>}
        {paymentResult === 'cancelled' && <div className="pt-alert info">El pago fue cancelado. Tu pedido sigue pendiente mientras la reserva este vigente.</div>}
        {error && <div className="pt-alert error">{error}</div>}
        {!orders.length ? <div className="pt-empty"><Ticket /><h3>Aun no tienes pedidos</h3><a className="pt-primary" href="/tickets#eventos">Explorar eventos</a></div> : (
          <div className="pt-orders-list">{orders.map((order) => (
            <article key={order.id}>
              <img src={order.card_image_url || '/protickets/kris-r-hero.png'} alt="" />
              <div className="pt-order-main"><span className={`pt-order-status ${order.payment_status}`}>{statusLabel(order.payment_status)}</span><h3>{order.event_title}</h3><p>{order.order_number} · {formatDate(order.created_at, true)}</p><strong>{order.items?.map((item) => `${item.ticket_name} x${item.quantity}`).join(', ')}</strong></div>
              <div className="pt-order-actions"><strong>{money(order.total)}</strong>{order.payment_status === 'pending' && order.payment_method === 'transfer' && <button className="pt-primary" onClick={() => setTransferOrder(order)}>Ver transferencia</button>}{order.payment_status === 'pending' && order.payment_url && <a className="pt-primary" href={order.payment_url}>Pagar <ExternalLink /></a>}{order.payment_status === 'pending' && <button className="pt-remove-order" type="button" disabled={removingId === order.id} onClick={() => removePendingOrder(order)}><Trash2 /> {removingId === order.id ? 'Quitando...' : 'Quitar'}</button>}</div>
              {order.payment_status === 'paid' && order.tickets?.length > 0 && <div className="pt-ticket-links">{order.tickets.map((ticket, index) => <a href={`/tickets/entrada/${ticket.code}`} key={ticket.id}><QrCode /> Ver QR · Entrada {index + 1}: {ticket.ticket_name}</a>)}</div>}
            </article>
          ))}</div>
        )}
      </section>
    </main>
  );
}

function ProtectedTicketQr({ code }) {
  const [qrUrl, setQrUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    const token = localStorage.getItem(CUSTOMER_TOKEN_KEY);
    fetch(`${API_URL}/ticketing/public/tickets/${encodeURIComponent(code)}/qr`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    }).then(async (response) => {
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'No se pudo cargar el código QR');
      }
      return response.blob();
    }).then((blob) => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setQrUrl(objectUrl);
    }).catch((reason) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [code]);

  if (error) return <div className="pt-alert error">{error}</div>;
  if (!qrUrl) return <div className="pt-ticket-qr-loading">Preparando QR seguro...</div>;
  return <a href={qrUrl} target="_blank" rel="noreferrer" aria-label="Abrir código QR en tamaño completo"><img src={qrUrl} alt={`Código QR de la entrada ${code}`} /></a>;
}

function TicketPage({ code, customer, onRequireAccount }) {
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setTicket(null);
    setError('');
    if (!customer) return;
    ticketingApi(`/public/tickets/${encodeURIComponent(code)}`).then(setTicket).catch((err) => setError(err.message));
  }, [code, customer?.id]);
  if (!customer) return <div className="pt-page-state"><ShieldCheck /><h2>Entrada protegida</h2><p>Inicia sesión con la misma cuenta que realizó la compra para ver este QR.</p><button className="pt-primary" onClick={onRequireAccount}>Ingresar y ver mi entrada</button></div>;
  if (error) return <div className="pt-page-state"><X /><h2>{error}</h2><p>Solo la cuenta propietaria de esta entrada puede verla.</p><button className="pt-primary" onClick={onRequireAccount}>Ingresar con otra cuenta</button></div>;
  if (!ticket) return <div className="pt-page-state">Consultando entrada...</div>;
  return (
    <main className="pt-digital-ticket-page">
      <section className={`pt-digital-ticket ${ticket.status}`}>
        <a className="pt-ticket-back" href="/tickets/mi-cuenta"><ArrowLeft /> Volver a mis entradas</a>
        <Logo compact />
        <span className="pt-eyebrow">ENTRADA DIGITAL</span>
        <h1>{ticket.event_title}</h1>
        <div className="pt-ticket-owner"><span>Asistente</span><strong>{ticket.customer_name}</strong></div>
        <div className="pt-ticket-meta"><span><CalendarDays />{formatDate(ticket.event_date)}</span><span><MapPin />{ticket.venue}, {ticket.city}</span></div>
        <div className="pt-ticket-qr">
          <ProtectedTicketQr code={ticket.code} />
          <strong>{ticket.ticket_name}</strong>
          <code>{ticket.code}</code>
          <span>Presenta este QR en el ingreso. Tócalo para abrirlo en tamaño completo.</span>
        </div>
        <div className={`pt-validity ${ticket.status}`}><ShieldCheck />{ticket.status === 'valid' ? 'Entrada valida' : ticket.status === 'used' ? 'Entrada ya utilizada' : 'Entrada anulada'}</div>
      </section>
    </main>
  );
}

export function ProTicketsPublicSite() {
  const [data, setData] = useState({ brand: {}, events: [], banners: [], google_client_id: '' });
  const [homeLoading, setHomeLoading] = useState(true);
  const [customer, setCustomer] = useState(readCustomer());
  const [accountOpen, setAccountOpen] = useState(false);
  const [error, setError] = useState('');
  const path = window.location.pathname;
  useEffect(() => {
    if (path === '/tickets' || path === '/tickets/' || path.startsWith('/tickets/evento/') || path === '/tickets/mi-cuenta') {
      void loadTicketingTracking();
    }
  }, [path]);

  useEffect(() => { ticketingApi('/public/home').then(setData).catch((err) => setError(err.message)).finally(() => setHomeLoading(false)); }, []);

  const route = useMemo(() => {
    if (path === '/tickets/restablecer-contrasena') return { type: 'reset-password' };
    if (path.startsWith('/tickets/evento/')) return { type: 'event', value: decodeURIComponent(path.split('/').pop()) };
    if (path.startsWith('/tickets/entrada/')) return { type: 'ticket', value: decodeURIComponent(path.split('/').pop()) };
    if (path === '/tickets/mi-cuenta') return { type: 'account' };
    return { type: 'home' };
  }, [path]);

  useEffect(() => {
    const currentEvent = route.type === 'event' ? data.events.find((event) => event.slug === route.value) : null;
    document.title = currentEvent ? `${currentEvent.title} | ProTickets` : route.type === 'account' ? 'Mis entradas | ProTickets' : 'ProTickets | Eventos y entradas en Ecuador';
  }, [data.events, route]);

  function logout() {
    clearCustomerSession();
    setCustomer(null);
  }

  return (
    <div className="pt-public-site">
      <PublicHeader customer={customer} onAccount={() => customer ? (window.location.href = '/tickets/mi-cuenta') : setAccountOpen(true)} />
      {error && route.type !== 'reset-password' ? <div className="pt-page-state"><X /><h2>{error}</h2></div> : (
        <>
          {route.type === 'home' && (homeLoading ? <main className="pt-page-state" role="status"><Ticket /><h1>ProTickets</h1><p>Cargando eventos…</p></main> : <HomePage data={data} />)}
          {route.type === 'event' && <EventPage slug={route.value} customer={customer} onRequireAccount={() => setAccountOpen(true)} />}
          {route.type === 'account' && <AccountPage customer={customer} onRequireAccount={() => setAccountOpen(true)} onLogout={logout} />}
          {route.type === 'ticket' && <TicketPage code={route.value} customer={customer} onRequireAccount={() => setAccountOpen(true)} />}
          {route.type === 'reset-password' && <ResetPasswordPage />}
        </>
      )}
      <PublicFooter />
      <AccountDialog open={accountOpen} googleClientId={data.google_client_id} onClose={() => setAccountOpen(false)} onAuthenticated={setCustomer} />
    </div>
  );
}

function AdminImageField({ label, hint, value, onChange }) {
  const [error, setError] = useState('');
  return (
    <label className="pta-image-field">
      {label}
      {hint && <small className="pta-field-hint">{hint}</small>}
      <input value={value || ''} placeholder="URL o imagen seleccionada" onChange={(e) => onChange(e.target.value)} />
      <span className="pta-upload"><Upload size={17} /> Elegir desde el dispositivo<input type="file" accept="image/*" onChange={(e) => { try { fileToDataUrl(e.target.files?.[0], onChange); setError(''); } catch (err) { setError(err.message); } }} /></span>
      {value && <img src={value} alt="Vista previa" />}
      {error && <small className="pta-error">{error}</small>}
    </label>
  );
}

function EventEditor({ eventId, onSaved, onCancel }) {
  const [form, setForm] = useState(emptyEvent);
  const [types, setTypes] = useState([]);
  const [newType, setNewType] = useState(emptyTicketType);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!eventId) { setForm(emptyEvent); setTypes([]); return; }
    ticketingApi(`/admin/events/${eventId}`, { admin: true }).then((data) => {
      setForm({
        ...emptyEvent,
        ...data,
        featured: Boolean(data.featured),
        sales_enabled: Boolean(data.sales_enabled),
        payment_enabled: Boolean(data.payment_enabled),
        presale_active: Boolean(data.presale_active),
        is_past: Boolean(data.is_past)
      });
      setTypes(data.ticket_types || []);
    }).catch((err) => setError(err.message));
  }, [eventId]);

  async function save(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await ticketingApi(eventId ? `/admin/events/${eventId}` : '/admin/events', { admin: true, method: eventId ? 'PUT' : 'POST', body: JSON.stringify(form) });
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function saveType(type) {
    try {
      await ticketingApi(`/admin/ticket-types/${type.id}`, { admin: true, method: 'PUT', body: JSON.stringify(type) });
      onSaved(false);
    } catch (err) { setError(err.message); }
  }

  async function addType(event) {
    event.preventDefault();
    try {
      const created = await ticketingApi(`/admin/events/${eventId}/ticket-types`, { admin: true, method: 'POST', body: JSON.stringify(newType) });
      setTypes([...types, created]); setNewType(emptyTicketType);
    } catch (err) { setError(err.message); }
  }

  async function removeType(type) {
    if (!window.confirm(`Eliminar la localidad ${type.name}?`)) return;
    try { await ticketingApi(`/admin/ticket-types/${type.id}`, { admin: true, method: 'DELETE' }); setTypes(types.filter((item) => item.id !== type.id)); } catch (err) { setError(err.message); }
  }

  return (
    <section className="pta-editor">
      <header><div><p>GESTION DE EVENTO</p><h2>{eventId ? 'Editar evento' : 'Nuevo evento'}</h2></div><button className="pta-icon" type="button" onClick={onCancel}><X /></button></header>
      <form className="pta-form" onSubmit={save}>
        <div className="pta-grid two"><label>Nombre del evento<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label><label>Enlace corto<input value={form.slug} placeholder="se-genera-automaticamente" onChange={(e) => setForm({ ...form, slug: e.target.value })} /></label></div>
        <label>Frase destacada<input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} /></label>
        <label>Descripcion<textarea rows="5" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <div className="pta-grid three"><label>Fecha y hora<input type="datetime-local" value={form.event_date ? String(form.event_date).slice(0, 16) : ''} onChange={(e) => setForm({ ...form, event_date: e.target.value })} /></label><label>Ciudad<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label><label>Lugar<input value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} /></label></div>
        <label>Direccion<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
        <div className="pta-grid two"><label>Organizador<input value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} /></label><label>Enlace de pago alternativo (opcional)<input type="url" placeholder="https://..." value={form.bendo_payment_url} onChange={(e) => setForm({ ...form, bendo_payment_url: e.target.value })} /></label></div>
        <div className="pta-grid two"><AdminImageField label="Portada dentro del evento" hint="Recomendado: cuadrada 1:1, por ejemplo 1200 x 1200 px" value={form.hero_image_url} onChange={(hero_image_url) => setForm({ ...form, hero_image_url, card_image_url: form.card_image_url || hero_image_url })} /><AdminImageField label="Portada en la pagina principal" hint="Recomendado: horizontal 16:9, por ejemplo 1600 x 900 px" value={form.card_image_url} onChange={(card_image_url) => setForm({ ...form, card_image_url })} /></div>
        <label>Ajuste de la portada interna<select value={form.hero_display_mode} onChange={(e) => setForm({ ...form, hero_display_mode: e.target.value })}><option value="cover">Llenar el espacio</option><option value="contain">Mostrar imagen completa</option></select></label>
        <label>Terminos y condiciones<textarea rows="4" value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} /></label>
        <div className="pta-grid three"><label>Estado<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="draft">Borrador</option><option value="published">Publicado</option><option value="sold_out">Agotado</option><option value="archived">Archivado</option></select></label><label className="pta-check"><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} /> Mostrar como evento destacado</label><label className="pta-check"><input type="checkbox" checked={form.is_past} onChange={(e) => setForm({ ...form, is_past: e.target.checked, featured: e.target.checked ? false : form.featured, sales_enabled: e.target.checked ? false : form.sales_enabled, payment_enabled: e.target.checked ? false : form.payment_enabled })} /> Marcar como evento pasado</label></div>
        <div className="pta-grid three"><label className="pta-check sales"><input type="checkbox" checked={form.sales_enabled} disabled={form.is_past} onChange={(e) => setForm({ ...form, sales_enabled: e.target.checked })} /> Habilitar seleccion de entradas</label><label className="pta-check sales"><input type="checkbox" checked={form.payment_enabled} disabled={form.is_past} onChange={(e) => setForm({ ...form, payment_enabled: e.target.checked })} /> Habilitar boton final de pago</label><label className="pta-check sales presale"><input type="checkbox" checked={form.presale_active} disabled={form.is_past} onChange={(e) => setForm({ ...form, presale_active: e.target.checked })} /> Mostrar aviso grande de preventa</label></div>
        {form.presale_active && !form.is_past && <div className="pta-alert presale">La pagina de compra mostrara “PREVENTA ACTIVA”. Desmarca esta opcion cuando termine la preventa y el aviso desaparecera inmediatamente.</div>}
        {form.is_past && <div className="pta-alert info">Este evento aparecera en Eventos pasados y no permitira seleccionar entradas.</div>}
        {!form.is_past && form.sales_enabled && !form.payment_enabled && <div className="pta-alert info">Los clientes podran elegir entradas, ingresar a su cuenta y completar el checkout, pero el boton final de pago quedara bloqueado.</div>}
        {!form.is_past && !form.sales_enabled && <div className="pta-alert info">El evento sera visible con sus precios, pero no permitira seleccionar entradas.</div>}
        {error && <div className="pta-alert error">{error}</div>}
        <div className="pta-actions"><button className="pta-secondary" type="button" onClick={onCancel}>Cancelar</button><button className="pta-primary" disabled={busy}><Save />{busy ? 'Guardando...' : 'Guardar evento'}</button></div>
      </form>
      {eventId && (
        <section className="pta-types">
          <div className="pta-section-title"><div><p>INVENTARIO</p><h3>Localidades y precios</h3></div></div>
          <div className="pta-type-list">{types.map((type, index) => (
            <article key={type.id}>
              <div className="pta-grid type"><label>Localidad<input value={type.name} onChange={(e) => setTypes(types.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} /></label><label>Precio<input type="number" min="0" step="0.01" value={type.price} onChange={(e) => setTypes(types.map((item, i) => i === index ? { ...item, price: e.target.value } : item))} /></label><label>Servicio<input readOnly value={money(Number(type.price || 0) * 0.1)} title="Se calcula automaticamente" /></label><label>Stock<input type="number" min={type.sold || 0} value={type.stock} onChange={(e) => setTypes(types.map((item, i) => i === index ? { ...item, stock: e.target.value } : item))} /></label><label>Maximo<input type="number" min="1" value={type.max_per_order} onChange={(e) => setTypes(types.map((item, i) => i === index ? { ...item, max_per_order: e.target.value } : item))} /></label><label>Estado<select value={type.status} onChange={(e) => setTypes(types.map((item, i) => i === index ? { ...item, status: e.target.value } : item))}><option value="active">Activa</option><option value="inactive">Inactiva</option><option value="sold_out">Agotada</option></select></label></div>
              <div className="pta-row-actions"><span>{type.sold || 0} vendidas</span><button type="button" onClick={() => saveType(type)}><Save /> Guardar</button><button className="danger" type="button" onClick={() => removeType(type)}><Trash2 /></button></div>
            </article>
          ))}</div>
          <form className="pta-new-type" onSubmit={addType}><input required placeholder="Nueva localidad" value={newType.name} onChange={(e) => setNewType({ ...newType, name: e.target.value })} /><input type="number" min="0" step="0.01" placeholder="Precio" value={newType.price} onChange={(e) => setNewType({ ...newType, price: e.target.value })} /><input type="number" min="0" placeholder="Stock" value={newType.stock} onChange={(e) => setNewType({ ...newType, stock: e.target.value })} /><button className="pta-secondary"><Plus /> Agregar localidad</button></form>
        </section>
      )}
    </section>
  );
}

function OrdersAdmin({ orders, onRefresh, onTransfers }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [expandedId, setExpandedId] = useState(null);
  const [details, setDetails] = useState({});
  const [detailError, setDetailError] = useState('');
  const [pdfLinks,setPdfLinks]=useState({});
  const [pdfBusy,setPdfBusy]=useState(null);
  const [pdfNotice,setPdfNotice]=useState('');
  const filtered = orders.filter((order) => (filter === 'all' || order.payment_status === filter) && `${order.order_number} ${order.customer_name} ${order.customer_email} ${order.customer_phone || ''} ${order.customer_cedula || ''}`.toLowerCase().includes(query.toLowerCase()));

  async function toggleDetails(order) {
    if (expandedId === order.id) return setExpandedId(null);
    setExpandedId(order.id);
    setDetailError('');
    if (details[order.id]) return;
    try {
      const result = await ticketingApi(`/admin/orders/${order.id}/details`, { admin: true });
      setDetails((current) => ({ ...current, [order.id]: result }));
    } catch (error) {
      setDetailError(error.message);
    }
  }

  async function preparePdf(order){
    setPdfBusy(order.id);setDetailError('');setPdfNotice('');
    try{const link=await ticketingApi(`/admin/orders/${order.id}/download-link`,{admin:true,method:'POST',body:'{}'});setPdfLinks(current=>({...current,[order.id]:link}));}
    catch(error){setDetailError(error.message);}finally{setPdfBusy(null);}
  }
  async function copyPdf(link){
    try{await navigator.clipboard.writeText(link.url);setPdfNotice('Enlace copiado. Puedes enviarlo por WhatsApp.');}catch{setPdfNotice('Abre Descargar PDF y copia el enlace desde el navegador.');}
  }
  function openWhatsApp(detail) {
    if (!detail?.whatsapp_number) return;
    const validTickets = detail.tickets?.filter((ticket) => ticket.status === 'valid') || [];
    const ticketLines = validTickets.length
      ? validTickets.map((ticket, index) => `Entrada ${index + 1} · ${ticket.ticket_name}: ${ticket.ticket_url}`).join('\n')
      : 'Las entradas todavía no han sido emitidas.';
    const message = `Hola ${detail.customer_name}, te enviamos la información de tu compra en ProTickets.\n\nEvento: ${detail.event_title}\nPedido: ${detail.order_number}\n${ticketLines}\n\nPresenta cada QR desde tu celular. Cada entrada puede utilizarse una sola vez.`;
    window.open(`https://wa.me/${detail.whatsapp_number}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  }

  async function updateLink(order) {
    const paymentUrl = window.prompt('Enlace de pago', order.payment_url || '');
    if (paymentUrl === null) return;
    await ticketingApi(`/admin/orders/${order.id}/payment-link`, { admin: true, method: 'PUT', body: JSON.stringify({ payment_url: paymentUrl }) });
    onRefresh('Enlace actualizado');
  }

  async function process(order, action) {
    const message = action === 'confirm' ? 'Confirmar este pago y emitir las entradas?' : 'Rechazar este pedido?';
    if (!window.confirm(message)) return;
    try {
      const result = await ticketingApi(`/admin/orders/${order.id}/${action}`, { admin: true, method: 'POST' });
      onRefresh(action === 'confirm' ? (result.email?.sent ? 'Pago confirmado y entradas enviadas' : 'Pago confirmado; revisa la configuracion de correo') : 'Pedido rechazado');
    } catch (error) { window.alert(error.message); }
  }

  async function cancelTickets(order) {
    const reason = window.prompt('Motivo que recibira el cliente', 'Falta de pago');
    if (reason === null) return;
    const scanMessage = window.prompt('Aviso rojo que mostrara el escaner', 'BOLETO CANCELADO, FALTA DE PAGO');
    if (scanMessage === null) return;
    if (!window.confirm(`Cancelar definitivamente todos los QR del pedido ${order.order_number} y enviar el correo?`)) return;
    try {
      const result = await ticketingApi(`/admin/orders/${order.id}/cancel-tickets`, {
        admin: true,
        method: 'POST',
        body: JSON.stringify({ reason, scan_message: scanMessage })
      });
      onRefresh(result.email?.sent
        ? 'Entradas canceladas y correo enviado al cliente'
        : `Entradas canceladas; no se pudo enviar el correo: ${result.email?.reason || 'revisa la configuracion'}`);
    } catch (error) { window.alert(error.message); }
  }

  return (
    <section className="pta-section">
      <div className="pta-section-title"><div><p>VENTAS</p><h2>Pedidos</h2></div><div className="pta-filters"><label><Search /><input placeholder="Buscar cliente o pedido" value={query} onChange={(e) => setQuery(e.target.value)} /></label><select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">Todos</option><option value="pending">Pendientes</option><option value="paid">Pagados</option><option value="rejected">Rechazados</option><option value="expired">Expirados</option></select></div></div>
      <div className="pta-order-list">{filtered.map((order) => (
        <article key={order.id}>
          <div><span className={`pta-pill ${order.payment_status}`}>{statusLabel(order.payment_status)}</span><h3>{order.customer_name}</h3><p>{order.customer_email}</p><span>{order.customer_phone || 'Sin telefono'}{order.customer_cedula ? ` · CI ${order.customer_cedula}` : ' · Sin cedula'}</span></div>
          <div><small>Pedido</small><strong>{order.order_number}</strong><span>{order.detail}</span></div>
          <div><small>Total</small><strong>{money(order.total)}</strong><span>{formatDate(order.created_at, true)}</span></div>
          <div className="pta-order-buttons"><button type="button" onClick={() => toggleDetails(order)}><Eye /> {expandedId === order.id ? 'Cerrar datos' : 'Ver datos y entradas'}</button>{order.payment_method === 'transfer' ? <button onClick={onTransfers}><Check /> Ver transferencia</button> : <><button type="button" onClick={() => updateLink(order)}><CreditCard /> Editar enlace</button>{order.payment_status === 'pending' && <><button className="confirm" type="button" onClick={() => process(order, 'confirm')}><Check /> Confirmar pago</button><button className="danger" type="button" onClick={() => process(order, 'reject')}><X /></button></>}</>}{order.payment_status === 'paid' && <button className="danger cancel-tickets" type="button" onClick={() => cancelTickets(order)}><X /> Cancelar entradas</button>}</div>
          {expandedId === order.id && <div className="pta-customer-details">
            {!details[order.id] && !detailError && <span>Cargando datos del cliente...</span>}
            {detailError && <div className="pta-alert error">{detailError}</div>}
            {details[order.id] && <>
              <div className="pta-customer-fields"><div><small>Cliente</small><strong>{details[order.id].customer_name}</strong></div><div><small>WhatsApp</small><strong>{details[order.id].customer_phone || 'No registrado'}</strong></div><div><small>Cedula</small><strong>{details[order.id].customer_cedula || 'No registrada'}</strong></div><div><small>Correo</small><strong>{details[order.id].customer_email}</strong></div></div>
              <div className="pta-customer-actions"><button className="pta-whatsapp-button" type="button" disabled={!details[order.id].whatsapp_number || !details[order.id].tickets?.some((ticket) => ticket.status === 'valid')} onClick={() => openWhatsApp(details[order.id])}><MessageCircle /> {!details[order.id].whatsapp_number ? 'WhatsApp no valido' : details[order.id].tickets?.some((ticket) => ticket.status === 'valid') ? 'Enviar entradas por WhatsApp' : 'Sin entradas vigentes'}</button>{details[order.id].customer_phone && <a href={`tel:${details[order.id].customer_phone}`}><Phone /> Llamar</a>}</div>
              {order.payment_status==='paid'&&details[order.id].tickets?.some(ticket=>ticket.status==='valid')&&<div className="pta-customer-actions">{!pdfLinks[order.id]?<button type="button" className="pta-secondary" disabled={pdfBusy===order.id} onClick={()=>preparePdf(order)}>{pdfBusy===order.id?'Preparando PDF…':'Preparar PDF para compartir'}</button>:<><a className="pta-secondary" href={pdfLinks[order.id].url} target="_blank" rel="noreferrer"><ExternalLink/> Descargar PDF</a><button className="pta-secondary" type="button" onClick={()=>copyPdf(pdfLinks[order.id])}><Copy/> Copiar enlace PDF</button><small>Enlace privado por 7 días. El cliente descarga sin iniciar sesión.</small>{pdfNotice&&<span role="status">{pdfNotice}</span>}</>}</div>}
              <div className="pta-customer-tickets"><small>Entradas emitidas</small>{details[order.id].tickets?.length ? details[order.id].tickets.map((ticket, index) => <a key={ticket.id} href={ticket.ticket_url} target="_blank" rel="noreferrer"><QrCode /> Entrada {index + 1} · {ticket.ticket_name}<span>{ticket.code} · {ticket.status === 'valid' ? 'Vigente' : ticket.status === 'used' ? 'Utilizada' : 'Anulada'}</span></a>) : <p>Las entradas se mostrarán cuando el pago esté confirmado.</p>}</div>
            </>}
          </div>}
        </article>
      ))}{!filtered.length && <div className="pta-empty">No hay pedidos con estos filtros.</div>}</div>
    </section>
  );
}

function BannersAdmin({ banners, onRefresh }) {
  const [editing, setEditing] = useState(null);
  const form = editing || emptyBanner;
  function setForm(next) { setEditing(next); }
  async function submit(event) {
    event.preventDefault();
    const isEdit = Boolean(form.id);
    try { await ticketingApi(isEdit ? `/admin/banners/${form.id}` : '/admin/banners', { admin: true, method: isEdit ? 'PUT' : 'POST', body: JSON.stringify(form) }); setEditing(null); onRefresh('Banner guardado'); } catch (error) { window.alert(error.message); }
  }
  async function remove(id) { if (!window.confirm('Eliminar este banner?')) return; await ticketingApi(`/admin/banners/${id}`, { admin: true, method: 'DELETE' }); onRefresh('Banner eliminado'); }
  return (
    <div className="pta-split">
      <section className="pta-section"><div className="pta-section-title"><div><p>PORTADA</p><h2>Banners publicos</h2></div></div><div className="pta-banner-list">{banners.map((banner) => <article key={banner.id}><img src={banner.image_url} alt="" /><div><span className={`pta-pill ${banner.status}`}>{banner.status === 'active' ? 'Activo' : 'Inactivo'}</span><h3>{banner.title || 'Sin titulo'}</h3><p>{banner.subtitle}</p></div><div><button type="button" onClick={() => setEditing({ ...banner })}><Edit3 /></button><button className="danger" type="button" onClick={() => remove(banner.id)}><Trash2 /></button></div></article>)}</div></section>
      <section className="pta-section"><div className="pta-section-title"><div><p>PUBLICIDAD</p><h2>{form.id ? 'Editar banner' : 'Nuevo banner'}</h2></div></div><form className="pta-form" onSubmit={submit}><AdminImageField label="Banner para computadora" hint="Recomendado: horizontal 16:9, por ejemplo 1920 x 1080 px" value={form.image_url} onChange={(image_url) => setForm({ ...form, image_url })} /><AdminImageField label="Banner para celular" hint="Recomendado: vertical 2:3, por ejemplo 1080 x 1620 px" value={form.mobile_image_url} onChange={(mobile_image_url) => setForm({ ...form, mobile_image_url })} /><label>Titulo<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label><label>Texto corto<input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} /></label><div className="pta-grid two"><label>Texto del boton<input value={form.cta_label} onChange={(e) => setForm({ ...form, cta_label: e.target.value })} /></label><label>Enlace<input value={form.cta_url} onChange={(e) => setForm({ ...form, cta_url: e.target.value })} /></label></div><label className="pta-check"><input type="checkbox" checked={form.show_overlay !== false && form.show_overlay !== 0} onChange={(e) => setForm({ ...form, show_overlay: e.target.checked })} /> Mostrar titulo y texto encima del banner</label><div className="pta-grid two"><label>Estado<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">Activo</option><option value="inactive">Inactivo</option></select></label><label>Orden<input type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} /></label></div><div className="pta-actions">{editing && <button className="pta-secondary" type="button" onClick={() => setEditing(null)}>Cancelar</button>}<button className="pta-primary"><Save /> Guardar banner</button></div></form></section>
    </div>
  );
}

function ticketCodeFromScan(value) {
  const input = String(value || '').trim();
  const directCode = input.match(/PT-[A-Z0-9-]+/i);
  if (directCode) return directCode[0].toUpperCase();
  try {
    const url = new URL(input);
    const match = url.pathname.match(/\/tickets\/entrada\/([^/?#]+)/i);
    if (match) return decodeURIComponent(match[1]).toUpperCase();
  } catch {
    // The manual field also accepts the ticket code by itself.
  }
  return input.toUpperCase();
}

function validationLocality(ticketName) {
  const name = String(ticketName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (name.includes('golden')) return { key: 'golden', label: 'GOLDEN' };
  if (name.includes('preferencia')) return { key: 'preference', label: 'PREFERENCIA' };
  if (name.includes('general')) return { key: 'general', label: 'GENERAL' };
  return null;
}

function ValidatorAdmin({ restricted = false }) {
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [history, setHistory] = useState([]);
  const [historySearch, setHistorySearch] = useState('');
  const [validators, setValidators] = useState([]);
  const [validatorForm, setValidatorForm] = useState({ id: null, name: '', username: '', password: '', status: 'active' });
  const [accountNotice, setAccountNotice] = useState('');
  const videoRef = useRef(null);
  const controlsRef = useRef(null);
  const busyRef = useRef(false);
  const lastScanRef = useRef({ code: '', at: 0 });

  async function loadHistory() {
    try { setHistory(await ticketingApi('/validation/history', { admin: true })); } catch (error) { setCameraError(error.message); }
  }

  async function loadValidators() {
    if (restricted) return;
    try { setValidators((await ticketingApi('/admin/validators', { admin: true })).filter((user) => user.access_scope === 'qr')); } catch (error) { setAccountNotice(error.message); }
  }

  useEffect(() => {
    loadHistory();
    loadValidators();
    return () => controlsRef.current?.stop();
  }, [restricted]);

  async function validateCode(rawCode) {
    const normalized = ticketCodeFromScan(rawCode);
    if (!normalized || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setResult(null);
    stopCamera();
    try {
      const response = await ticketingApi('/admin/tickets/validate', {
        admin: true,
        method: 'POST',
        body: JSON.stringify({ code: normalized })
      });
      setResult(response);
      setCode('');
      navigator.vibrate?.(120);
    } catch (error) {
      setResult({ ...(error.data || {}), valid: false, message: error.message });
      navigator.vibrate?.([80, 60, 80]);
    } finally {
      await loadHistory();
      window.setTimeout(() => {
        busyRef.current = false;
        setBusy(false);
      }, 700);
    }
  }

  async function validate(event) {
    event.preventDefault();
    await validateCode(code);
  }

  function stopCamera() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    const stream = videoRef.current?.srcObject;
    stream?.getTracks?.().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }

  function scanNext() {
    setResult(null);
    setCode('');
    setCameraError('');
    lastScanRef.current = { code: '', at: 0 };
    startCamera();
  }

  async function startCamera() {
    stopCamera();
    setCameraError('');
    setResult(null);
    setScanning(true);
    try {
      const reader = new BrowserQRCodeReader(undefined, {
        delayBetweenScanAttempts: 80,
        delayBetweenScanSuccess: 1200
      });
      controlsRef.current = await reader.decodeFromConstraints(
        {
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          }
        },
        videoRef.current,
        (scanResult) => {
          if (!scanResult) return;
          const scannedCode = ticketCodeFromScan(scanResult.getText());
          const now = Date.now();
          if (lastScanRef.current.code === scannedCode && now - lastScanRef.current.at < 3000) return;
          lastScanRef.current = { code: scannedCode, at: now };
          setCode(scannedCode);
          validateCode(scannedCode);
        }
      );
    } catch (error) {
      setScanning(false);
      setCameraError(error?.name === 'NotAllowedError'
        ? 'Permite el acceso a la camara desde Chrome para escanear entradas.'
        : 'No se pudo abrir la camara. Puedes ingresar el codigo manualmente.');
    }
  }

  async function saveValidator(event) {
    event.preventDefault();
    setAccountNotice('');
    try {
      const updating = Boolean(validatorForm.id);
      await ticketingApi(updating ? `/admin/validators/${validatorForm.id}` : '/admin/validators', {
        admin: true,
        method: updating ? 'PUT' : 'POST',
        body: JSON.stringify(validatorForm)
      });
      setValidatorForm({ id: null, name: '', username: '', password: '', status: 'active' });
      setAccountNotice(updating ? 'Usuario actualizado' : 'Usuario de validacion creado');
      await loadValidators();
    } catch (error) { setAccountNotice(error.message); }
  }

  async function toggleValidator(validator) {
    setAccountNotice('');
    try {
      await ticketingApi(`/admin/validators/${validator.id}`, {
        admin: true,
        method: 'PUT',
        body: JSON.stringify({ ...validator, status: validator.status === 'active' ? 'inactive' : 'active' })
      });
      await loadValidators();
    } catch (error) { setAccountNotice(error.message); }
  }

  async function removeValidator(validator) {
    if (!window.confirm(`Eliminar el acceso de ${validator.name}?`)) return;
    try {
      await ticketingApi(`/admin/validators/${validator.id}`, { admin: true, method: 'DELETE' });
      await loadValidators();
    } catch (error) { setAccountNotice(error.message); }
  }

  const visibleHistory = history.filter((item) => {
    const search = historySearch.trim().toLowerCase();
    return !search || [item.code, item.customer_name, item.ticket_name, item.checked_by]
      .some((value) => String(value || '').toLowerCase().includes(search));
  });
  const resultLocality = validationLocality(result?.ticket?.ticket_name);

  return <div className="pta-validation-page">
    <section className="pta-validator">
      <QrCode />
      <p>CONTROL DE ACCESO</p>
      <h2>Validar entrada</h2>
      <span>Abre la camara y apunta al QR. La lectura se registra automaticamente.</span>
      {!result && <>
        <div className={`pta-camera ${scanning ? 'active' : ''}`}>
          <video ref={videoRef} muted playsInline />
          {!scanning && <div><Camera /><strong>Camara lista para escanear</strong></div>}
          {scanning && <span className="pta-scan-line" />}
        </div>
        <div className="pta-camera-actions">
          {!scanning
            ? <button type="button" className="pta-primary" onClick={startCamera}><Camera /> Abrir camara</button>
            : <button type="button" className="pta-secondary" onClick={stopCamera}><CameraOff /> Cerrar camara</button>}
        </div>
        {cameraError && <div className="pta-camera-error">{cameraError}</div>}
        <form onSubmit={validate}>
          <input required placeholder="PT-XXXXXXXX" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button className="pta-primary" disabled={busy}><ShieldCheck /> {busy ? 'Validando...' : 'Validar acceso'}</button>
        </form>
      </>}
      {result && <div className={`pta-validation-result ${result.valid ? 'valid' : 'invalid'} ${resultLocality ? `locality-${resultLocality.key}` : ''}`}>
        {result.valid && resultLocality && <div className="pta-locality-banner"><span>LOCALIDAD</span><strong>{resultLocality.label}</strong></div>}
        {result.valid ? <CheckCircle2 /> : <X />}
        <strong>{result.message}</strong>
        {result.ticket && <div className="pta-validation-details">
          <div><span>Cliente</span><strong>{result.ticket.customer_name || 'Sin nombre'}</strong></div>
          <div><span>Localidad</span><strong>{result.ticket.ticket_name || '-'}</strong></div>
          <div><span>Este QR permite</span><strong>1 entrada</strong></div>
          <div><span>Compradas en esta localidad</span><strong>{result.ticket.purchase_quantity || 1}</strong></div>
          {Number(result.ticket.order_quantity || 0) > Number(result.ticket.purchase_quantity || 1) && <div><span>Total de la compra</span><strong>{result.ticket.order_quantity}</strong></div>}
        </div>}
        <button type="button" className="pta-primary pta-scan-next" onClick={scanNext}><Camera /> Escanear nuevo codigo</button>
      </div>}
    </section>

    <section className="pta-section pta-validation-history">
      <div className="pta-section-title"><div><p>REGISTRO</p><h2>Historial de validaciones</h2></div><label className="pta-history-search"><Search /><input placeholder="Buscar codigo, cliente o usuario" value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} /></label></div>
      <div className="pta-history-list">
        {visibleHistory.map((item) => <article key={item.id}>
          <span className={`pta-history-status ${item.result}`}>{item.result === 'valid' ? <CheckCircle2 /> : <X />}</span>
          <div><strong>{item.code}</strong><span>{item.customer_name || item.message}{item.ticket_name ? ` · ${item.ticket_name}` : ''}</span></div>
          <div><strong>{item.checked_by}</strong><span>{formatDate(item.created_at, true)}</span></div>
          <span className={`pta-pill ${item.result === 'valid' ? 'active' : 'inactive'}`}>{item.result === 'valid' ? 'Ingreso valido' : item.message}</span>
        </article>)}
        {!visibleHistory.length && <div className="pta-empty">Todavia no hay validaciones registradas.</div>}
      </div>
    </section>

    {!restricted && <section className="pta-section pta-validator-users">
      <div className="pta-section-title"><div><p>USUARIOS</p><h2>Accesos para validadores</h2></div>{accountNotice && <span className="pta-notice">{accountNotice}</span>}</div>
      <form className="pta-validator-form" onSubmit={saveValidator}>
        <label>Nombre<input required value={validatorForm.name} onChange={(event) => setValidatorForm({ ...validatorForm, name: event.target.value })} placeholder="Persona encargada" /></label>
        <label>Usuario<input required value={validatorForm.username} onChange={(event) => setValidatorForm({ ...validatorForm, username: event.target.value.toLowerCase().replace(/\s/g, '') })} placeholder="control.evento" /></label>
        <label>Contrasena<input required={!validatorForm.id} minLength="8" type="password" value={validatorForm.password} onChange={(event) => setValidatorForm({ ...validatorForm, password: event.target.value })} placeholder={validatorForm.id ? 'Dejar vacio para conservar' : 'Minimo 8 caracteres'} /></label>
        <button className="pta-primary"><UserPlus /> {validatorForm.id ? 'Guardar cambios' : 'Crear usuario'}</button>
        {validatorForm.id && <button type="button" className="pta-secondary" onClick={() => setValidatorForm({ id: null, name: '', username: '', password: '', status: 'active' })}>Cancelar</button>}
      </form>
      <div className="pta-validator-user-list">
        {validators.map((validator) => <article key={validator.id}>
          <div><strong>{validator.name}</strong><span>{validator.username}</span></div>
          <span className={`pta-pill ${validator.status === 'active' ? 'active' : 'inactive'}`}>{validator.status === 'active' ? 'Activo' : 'Inactivo'}</span>
          <div className="pta-row-actions">
            <button type="button" onClick={() => setValidatorForm({ ...validator, password: '' })}><Edit3 /> Editar</button>
            <button type="button" onClick={() => toggleValidator(validator)}>{validator.status === 'active' ? 'Desactivar' : 'Activar'}</button>
            <button type="button" className="danger" onClick={() => removeValidator(validator)}><Trash2 /></button>
          </div>
        </article>)}
        {!validators.length && <div className="pta-empty">Crea el primer usuario para el personal de ingreso.</div>}
      </div>
    </section>}
  </div>;
}

function DashboardAdmin({ data, setView, editEvent }) {
  return (
    <>
      <section className="pta-stats"><article><span>Ingresos confirmados</span><strong>{money(data.stats?.revenue)}</strong><CreditCard /></article><article><span>Pedidos pendientes</span><strong>{data.stats?.pending_orders || 0}</strong><Clock3 /></article><article><span>Entradas vigentes</span><strong>{data.stats?.valid_tickets || 0}</strong><Ticket /></article><article><span>Eventos</span><strong>{data.stats?.events || 0}</strong><CalendarDays /></article></section>
      <div className="pta-split dashboard"><section className="pta-section"><div className="pta-section-title"><div><p>EVENTOS</p><h2>Actividad publicada</h2></div><button className="pta-secondary" onClick={() => setView('events')}>Administrar</button></div><div className="pta-event-list">{data.events?.map((event) => <article key={event.id}><img src={event.card_image_url || event.hero_image_url} alt="" /><div><span className={`pta-pill ${event.status}`}>{statusLabel(event.status)}</span><h3>{event.title}</h3><p>{formatDate(event.event_date)} · {event.city}</p><span>{event.available_tickets || 0} entradas disponibles</span></div><button className="pta-icon" onClick={() => editEvent(event.id)}><Edit3 /></button></article>)}</div></section><section className="pta-section"><div className="pta-section-title"><div><p>POR CONFIRMAR</p><h2>Pagos recientes</h2></div><button className="pta-secondary" onClick={() => setView('orders')}>Ver pedidos</button></div><div className="pta-mini-orders">{data.orders?.filter((order) => order.payment_status === 'pending').slice(0, 6).map((order) => <article key={order.id}><div><strong>{order.customer_name}</strong><span>{order.detail}</span></div><strong>{money(order.total)}</strong></article>)}{!data.orders?.some((order) => order.payment_status === 'pending') && <div className="pta-empty">No hay pagos pendientes.</div>}</div></section></div>
    </>
  );
}

export default function ProTicketsApp({ embedded = false, onLogout, user }) {
  const restrictedValidator = user?.role === 'ticket_validator';
  const restrictedTransfers = user?.role === 'ticket_transfer_reviewer';
  const [view, setView] = useState(restrictedTransfers ? 'transfers' : restrictedValidator ? 'validate' : 'dashboard');
  const [data, setData] = useState({ events: [], banners: [], orders: [], stats: {} });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [editingEventId, setEditingEventId] = useState(null);
  const [showEventEditor, setShowEventEditor] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  async function load(message = '') {
    setLoading(true);
    try { setData(await ticketingApi('/admin/overview', { admin: true })); if (message) { setNotice(message); window.setTimeout(() => setNotice(''), 3000); } } catch (error) { setNotice(error.message); }
    setLoading(false);
  }
  useEffect(() => {
    if (restrictedValidator || restrictedTransfers) {
      setLoading(false);
      setView(restrictedTransfers ? 'transfers' : 'validate');
      return;
    }
    load();
  }, [restrictedValidator, restrictedTransfers]);

  function editEvent(id) { setEditingEventId(id); setShowEventEditor(true); setView('events'); }
  function newEvent() { setEditingEventId(null); setShowEventEditor(true); setView('events'); }
  async function savedEvent(close = true) { await load('Evento actualizado'); if (close) setShowEventEditor(false); }

  const nav = restrictedTransfers ? [['transfers', 'Transferencias', CreditCard]] : restrictedValidator
    ? [['validate', 'Validar QR', QrCode]]
    : [['dashboard', 'Resumen', LayoutDashboard], ['events', 'Eventos', CalendarDays], ['orders', 'Pedidos', ShoppingBag], ['distribution', 'Puntos de venta', MapPin], ['promotions', 'Promociones', Mail], ['transfers', 'Transferencias', CreditCard], ['salesReport', 'Reporte de ventas', BarChart3], ['paymentSettings', 'Configuracion de pagos', Settings], ['banners', 'Banners', ImageIcon], ['validate', 'Validar QR', QrCode]];
  const content = (
    <div className="pta-workspace">
      <header className="pta-topbar"><div><p>PROTICKETS</p><h1>{nav.find(([key]) => key === view)?.[1]}</h1></div><div>{notice && <span className="pta-notice">{notice}</span>}<a className="pta-secondary" href="/tickets" target="_blank" rel="noreferrer"><Eye /> Ver pagina publica</a>{view === 'events' && !showEventEditor && <button className="pta-primary" onClick={newEvent}><Plus /> Nuevo evento</button>}<button className="pta-mobile-menu" onClick={() => setMenuOpen((value) => !value)}><Menu /></button></div></header>
      {loading ? <div className="pta-empty large">Cargando ProTickets...</div> : <>
        {view === 'dashboard' && <DashboardAdmin data={data} setView={setView} editEvent={editEvent} />}
        {view === 'events' && (showEventEditor ? <EventEditor eventId={editingEventId} onSaved={savedEvent} onCancel={() => setShowEventEditor(false)} /> : <section className="pta-section"><div className="pta-section-title"><div><p>CATALOGO</p><h2>Todos los eventos</h2></div></div><div className="pta-event-table">{data.events.map((event) => <article key={event.id}><img src={event.card_image_url || event.hero_image_url} alt="" /><div><span className={`pta-pill ${event.status}`}>{statusLabel(event.status)}</span><h3>{event.title}</h3><p>{formatDate(event.event_date)} · {event.venue}, {event.city}</p></div><div><strong>{event.available_tickets || 0}</strong><span>disponibles</span></div><button className="pta-secondary" onClick={() => editEvent(event.id)}><Edit3 /> Editar</button></article>)}</div></section>)}
        {view === 'orders' && <OrdersAdmin orders={data.orders} onRefresh={load} onTransfers={() => setView('transfers')} />}
        {view === 'promotions' && <ProTicketsPromotions api={ticketingApi} events={data.events} />}
        {view === 'transfers' && <TransfersAdmin api={ticketingApi} restricted={restrictedTransfers} />}
        {view === 'salesReport' && <TicketSalesReport api={ticketingApi} />}
        {view === 'distribution' && <Suspense fallback={<p>Cargando puntos de venta…</p>}><TicketDistribution user={user} embedded /></Suspense>}
        {view === 'paymentSettings' && <PaymentSettings api={ticketingApi} />}
        {view === 'banners' && <BannersAdmin banners={data.banners} onRefresh={load} />}
        {view === 'validate' && <ValidatorAdmin restricted={restrictedValidator} />}
      </>}
    </div>
  );

  if (embedded) return <div className="pta-embedded"><nav className="pta-embedded-nav" aria-label="Secciones de ProTickets">{nav.map(([key, label]) =>
    <button type="button" className={view === key ? 'active' : ''} key={key} onClick={() => { setView(key); setShowEventEditor(false); }}>{label}</button>
  )}</nav>{content}</div>;
  return (
    <main className="pta-app">
      <aside className={menuOpen ? 'open' : ''}><Logo /> <nav>{nav.map(([key, label, Icon]) => <button className={view === key ? 'active' : ''} key={key} onClick={() => { setView(key); setMenuOpen(false); setShowEventEditor(false); }}><Icon />{label}</button>)}</nav><button className="pta-logout" onClick={onLogout}><LogOut /> Cerrar sesion</button></aside>
      {content}
    </main>
  );
}
